import { Prisma } from "@prisma/client";

import { CATEGORY_ACCENTS, CATEGORY_SEEDS, DEFAULT_LOCALE, DEFAULT_REPORTING_CURRENCY, DEFAULT_TIMEZONE, SETTINGS_ID } from "./constants";
import { db } from "./db";
import { env, isDatabaseConfigured } from "./env";
import { ensureBaselineData } from "./bootstrap";
import { refreshReminderEventsForSubscription } from "./reminder-sync";
import type {
  AppContext,
  AppSettingsRecord,
  CategoryMutationInput,
  CategoryRecord,
  ExchangeRateRecord,
  ReminderEventRecord,
  SettingsMutationInput,
  SubscriptionMutationInput,
  SubscriptionRecord
} from "./types";
import { slugify, toDateOnly } from "./utils";

const fallbackSettings: AppSettingsRecord = {
  id: SETTINGS_ID,
  reportingCurrency: DEFAULT_REPORTING_CURRENCY,
  locale: DEFAULT_LOCALE,
  timezone: DEFAULT_TIMEZONE,
  createdAt: new Date(0),
  updatedAt: new Date(0)
};

const fallbackCategories: CategoryRecord[] = CATEGORY_SEEDS.map((seed, index) => ({
  id: seed.slug,
  slug: seed.slug,
  name: seed.name,
  color: seed.color,
  icon: seed.icon,
  order: index,
  createdAt: new Date(0),
  updatedAt: new Date(0)
}));

function getFallbackContext(error: string | null = null): AppContext {
  return {
    databaseReady: false,
    databaseError: error,
    settings: fallbackSettings,
    categories: fallbackCategories,
    subscriptions: [],
    exchangeRates: [],
    reminders: []
  };
}

function mapCategory(category: {
  id: string;
  slug: string;
  name: string;
  color: string;
  icon: string;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}): CategoryRecord {
  return {
    id: category.id,
    slug: category.slug,
    name: category.name,
    color: category.color,
    icon: category.icon,
    order: category.order,
    createdAt: category.createdAt,
    updatedAt: category.updatedAt
  };
}

function mapSubscription(subscription: {
  id: string;
  serviceName: string;
  planName: string | null;
  amount: Prisma.Decimal;
  currencyCode: string;
  billingCycle: SubscriptionRecord["billingCycle"];
  firstBilledOn: Date;
  categoryId: string;
  reminderLeadTime: SubscriptionRecord["reminderLeadTime"];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  category: {
    id: string;
    slug: string;
    name: string;
    color: string;
    icon: string;
    order: number;
    createdAt: Date;
    updatedAt: Date;
  };
}): SubscriptionRecord {
  return {
    id: subscription.id,
    serviceName: subscription.serviceName,
    planName: subscription.planName,
    amount: subscription.amount.toNumber(),
    currencyCode: subscription.currencyCode,
    billingCycle: subscription.billingCycle,
    firstBilledOn: subscription.firstBilledOn,
    categoryId: subscription.categoryId,
    category: mapCategory(subscription.category),
    reminderLeadTime: subscription.reminderLeadTime,
    isActive: subscription.isActive,
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt
  };
}

function mapRate(rate: {
  id: string;
  effectiveDate: Date;
  baseCurrency: string;
  quoteCurrency: string;
  rate: Prisma.Decimal;
  createdAt: Date;
}): ExchangeRateRecord {
  return {
    id: rate.id,
    effectiveDate: rate.effectiveDate,
    baseCurrency: rate.baseCurrency,
    quoteCurrency: rate.quoteCurrency,
    rate: rate.rate.toNumber(),
    createdAt: rate.createdAt
  };
}

function mapReminder(reminder: {
  id: string;
  subscriptionId: string;
  dueDate: Date;
  notifyAt: Date;
  leadTime: ReminderEventRecord["leadTime"];
  status: ReminderEventRecord["status"];
  sentAt: Date | null;
  viewedAt: Date | null;
  dismissedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  subscription: {
    id: string;
    serviceName: string;
    planName: string | null;
    amount: Prisma.Decimal;
    currencyCode: string;
    billingCycle: SubscriptionRecord["billingCycle"];
    category: {
      id: string;
      slug: string;
      name: string;
      color: string;
      icon: string;
      order: number;
      createdAt: Date;
      updatedAt: Date;
    };
  };
}): ReminderEventRecord {
  return {
    id: reminder.id,
    subscriptionId: reminder.subscriptionId,
    dueDate: reminder.dueDate,
    notifyAt: reminder.notifyAt,
    leadTime: reminder.leadTime,
    status: reminder.status,
    sentAt: reminder.sentAt,
    viewedAt: reminder.viewedAt,
    dismissedAt: reminder.dismissedAt,
    createdAt: reminder.createdAt,
    updatedAt: reminder.updatedAt,
    subscription: {
      id: reminder.subscription.id,
      serviceName: reminder.subscription.serviceName,
      planName: reminder.subscription.planName,
      amount: reminder.subscription.amount.toNumber(),
      currencyCode: reminder.subscription.currencyCode,
      billingCycle: reminder.subscription.billingCycle,
      category: mapCategory(reminder.subscription.category)
    }
  };
}

async function getLatestExchangeRates() {
  const latestRate = await db.exchangeRate.findFirst({
    orderBy: {
      effectiveDate: "desc"
    }
  });

  if (!latestRate) {
    return [];
  }

  return db.exchangeRate.findMany({
    where: {
      effectiveDate: latestRate.effectiveDate
    },
    orderBy: [{ baseCurrency: "asc" }, { quoteCurrency: "asc" }]
  });
}

function assertDatabase() {
  if (!isDatabaseConfigured) {
    throw new Error("DATABASE_URL is missing. Add it in your environment before saving data.");
  }
}

export async function getAppContext(): Promise<AppContext> {
  if (!isDatabaseConfigured) {
    return getFallbackContext("DATABASE_URL is not configured yet.");
  }

  try {
    await ensureBaselineData(db);

    const [settings, categories, subscriptions, reminders, exchangeRates] = await Promise.all([
      db.appSettings.findUnique({
        where: { id: SETTINGS_ID }
      }),
      db.category.findMany({
        orderBy: [{ order: "asc" }, { name: "asc" }]
      }),
      db.subscription.findMany({
        where: {
          isActive: true
        },
        include: {
          category: true
        },
        orderBy: {
          createdAt: "asc"
        }
      }),
      db.reminderEvent.findMany({
        where: {
          dismissedAt: null
        },
        include: {
          subscription: {
            include: {
              category: true
            }
          }
        },
        orderBy: [{ notifyAt: "asc" }, { dueDate: "asc" }],
        take: 30
      }),
      getLatestExchangeRates()
    ]);

    return {
      databaseReady: true,
      databaseError: null,
      settings: settings
        ? {
            id: settings.id,
            reportingCurrency: settings.reportingCurrency,
            locale: settings.locale,
            timezone: settings.timezone,
            createdAt: settings.createdAt,
            updatedAt: settings.updatedAt
          }
        : fallbackSettings,
      categories: categories.map(mapCategory),
      subscriptions: subscriptions.map(mapSubscription),
      exchangeRates: exchangeRates.map(mapRate),
      reminders: reminders.map(mapReminder)
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Database unavailable. Check PostgreSQL and Prisma.";
    console.error("[subora] getAppContext failed", error);
    return getFallbackContext(message);
  }
}

export async function getSubscriptionById(id: string) {
  const context = await getAppContext();
  return context.subscriptions.find((subscription) => subscription.id === id) ?? null;
}

export async function createSubscription(input: SubscriptionMutationInput) {
  assertDatabase();
  await ensureBaselineData(db);

  const created = await db.subscription.create({
    data: {
      serviceName: input.serviceName,
      planName: input.planName,
      amount: new Prisma.Decimal(input.amount),
      currencyCode: input.currencyCode,
      billingCycle: input.billingCycle,
      firstBilledOn: toDateOnly(input.firstBilledOn),
      categoryId: input.categoryId,
      reminderLeadTime: input.reminderLeadTime,
      isActive: input.isActive
    }
  });

  await refreshReminderEventsForSubscription(created.id, db);
  return created.id;
}

export async function updateSubscription(id: string, input: SubscriptionMutationInput) {
  assertDatabase();

  await db.subscription.update({
    where: { id },
    data: {
      serviceName: input.serviceName,
      planName: input.planName,
      amount: new Prisma.Decimal(input.amount),
      currencyCode: input.currencyCode,
      billingCycle: input.billingCycle,
      firstBilledOn: toDateOnly(input.firstBilledOn),
      categoryId: input.categoryId,
      reminderLeadTime: input.reminderLeadTime,
      isActive: input.isActive
    }
  });

  await refreshReminderEventsForSubscription(id, db);
}

export async function deleteSubscription(id: string) {
  assertDatabase();

  await db.reminderEvent.deleteMany({
    where: {
      subscriptionId: id
    }
  });

  await db.subscription.delete({
    where: {
      id
    }
  });
}

export async function updateSettings(input: SettingsMutationInput) {
  assertDatabase();

  await db.appSettings.upsert({
    where: { id: SETTINGS_ID },
    update: {
      reportingCurrency: input.reportingCurrency,
      locale: input.locale,
      timezone: input.timezone
    },
    create: {
      id: SETTINGS_ID,
      reportingCurrency: input.reportingCurrency,
      locale: input.locale,
      timezone: input.timezone
    }
  });
}

export async function createCategory(input: CategoryMutationInput) {
  assertDatabase();
  await ensureBaselineData(db);

  const name = input.name.trim();
  const baseSlug = slugify(name) || "category";
  let slug = baseSlug;
  let suffix = 1;

  while (await db.category.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const count = await db.category.count();

  return db.category.create({
    data: {
      slug,
      name,
      color: input.color || CATEGORY_ACCENTS[count % CATEGORY_ACCENTS.length],
      icon: input.icon || "Sparkles",
      order: count
    }
  });
}

export async function renameCategory(id: string, name: string) {
  assertDatabase();

  await db.category.update({
    where: { id },
    data: {
      name: name.trim()
    }
  });
}

export async function deleteCategory(id: string) {
  assertDatabase();

  const otherCategory = await db.category.findUnique({
    where: {
      slug: "other"
    }
  });

  if (!otherCategory) {
    throw new Error("The fallback category is missing. Seed baseline data first.");
  }

  if (otherCategory.id === id) {
    throw new Error("The default 'Other' category cannot be deleted.");
  }

  await db.$transaction([
    db.subscription.updateMany({
      where: {
        categoryId: id
      },
      data: {
        categoryId: otherCategory.id
      }
    }),
    db.category.delete({
      where: { id }
    })
  ]);
}

export async function dismissReminder(id: string) {
  assertDatabase();

  await db.reminderEvent.update({
    where: { id },
    data: {
      status: "DISMISSED",
      dismissedAt: new Date()
    }
  });
}

export async function markReminderViewed(id: string) {
  assertDatabase();

  await db.reminderEvent.update({
    where: { id },
    data: {
      status: "VIEWED",
      viewedAt: new Date()
    }
  });
}

export async function savePushSubscription(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime?: number | null;
  userAgent?: string | null;
}) {
  assertDatabase();

  await db.notificationSubscription.upsert({
    where: {
      endpoint: input.endpoint
    },
    update: {
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? undefined,
      expirationTime: input.expirationTime ? new Date(input.expirationTime) : null
    },
    create: {
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      userAgent: input.userAgent ?? undefined,
      expirationTime: input.expirationTime ? new Date(input.expirationTime) : null
    }
  });
}

export async function removePushSubscription(endpoint: string) {
  assertDatabase();

  await db.notificationSubscription.deleteMany({
    where: {
      endpoint
    }
  });
}

export async function getPushNotificationTargets() {
  if (!isDatabaseConfigured) {
    return [];
  }

  return db.notificationSubscription.findMany({
    orderBy: {
      createdAt: "asc"
    }
  });
}

export function getExchangeRatesUrl() {
  return `${env.EXCHANGE_RATES_BASE_URL.replace(/\/$/, "")}/latest?from=EUR`;
}
