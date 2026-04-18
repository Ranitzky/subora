import type {
  AppSettingsRecord,
  CategoryRecord,
  ExchangeRateRecord,
  ReminderEventRecord,
  SubscriptionRecord
} from "@/lib/types";

export const entertainmentCategory: CategoryRecord = {
  id: "cat-ent",
  slug: "entertainment",
  name: "Entertainment",
  color: "#5d55fa",
  icon: "Film",
  order: 0,
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
  updatedAt: new Date("2026-01-01T12:00:00.000Z")
};

export const softwareCategory: CategoryRecord = {
  id: "cat-soft",
  slug: "software",
  name: "Software",
  color: "#0f766e",
  icon: "Wrench",
  order: 1,
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
  updatedAt: new Date("2026-01-01T12:00:00.000Z")
};

export const settings: AppSettingsRecord = {
  id: "default",
  reportingCurrency: "EUR",
  locale: "de-DE",
  timezone: "Europe/Berlin",
  createdAt: new Date("2026-01-01T12:00:00.000Z"),
  updatedAt: new Date("2026-01-01T12:00:00.000Z")
};

export const exchangeRates: ExchangeRateRecord[] = [
  {
    id: "rate-eur",
    effectiveDate: new Date("2026-04-18T12:00:00.000Z"),
    baseCurrency: "EUR",
    quoteCurrency: "EUR",
    rate: 1,
    createdAt: new Date("2026-04-18T12:00:00.000Z")
  },
  {
    id: "rate-usd",
    effectiveDate: new Date("2026-04-18T12:00:00.000Z"),
    baseCurrency: "EUR",
    quoteCurrency: "USD",
    rate: 1.1,
    createdAt: new Date("2026-04-18T12:00:00.000Z")
  },
  {
    id: "rate-gbp",
    effectiveDate: new Date("2026-04-18T12:00:00.000Z"),
    baseCurrency: "EUR",
    quoteCurrency: "GBP",
    rate: 0.86,
    createdAt: new Date("2026-04-18T12:00:00.000Z")
  }
];

export function makeSubscription(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    id: "sub-default",
    serviceName: "Netflix",
    planName: "Premium",
    amount: 19.99,
    currencyCode: "EUR",
    billingCycle: "MONTHLY",
    firstBilledOn: new Date("2026-01-31T12:00:00.000Z"),
    categoryId: entertainmentCategory.id,
    category: entertainmentCategory,
    reminderLeadTime: "DAY_3",
    isActive: true,
    createdAt: new Date("2026-01-01T12:00:00.000Z"),
    updatedAt: new Date("2026-01-01T12:00:00.000Z"),
    ...overrides
  };
}

export function makeReminder(overrides: Partial<ReminderEventRecord> = {}): ReminderEventRecord {
  const subscription = makeSubscription();

  return {
    id: "reminder-default",
    subscriptionId: subscription.id,
    dueDate: new Date("2026-04-20T12:00:00.000Z"),
    notifyAt: new Date("2026-04-17T12:00:00.000Z"),
    leadTime: "DAY_3",
    status: "PENDING",
    sentAt: null,
    viewedAt: null,
    dismissedAt: null,
    createdAt: new Date("2026-04-17T12:00:00.000Z"),
    updatedAt: new Date("2026-04-17T12:00:00.000Z"),
    subscription: {
      id: subscription.id,
      serviceName: subscription.serviceName,
      planName: subscription.planName,
      amount: subscription.amount,
      currencyCode: subscription.currencyCode,
      billingCycle: subscription.billingCycle,
      category: subscription.category
    },
    ...overrides
  };
}
