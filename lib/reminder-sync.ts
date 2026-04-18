import { addDays } from "date-fns";
import type { PrismaClient } from "@prisma/client";

import { DEFAULT_REMINDER_HORIZON_DAYS } from "./constants";
import { buildReminderPlans } from "./reminders";
import type { CategoryRecord, SubscriptionRecord } from "./types";
import { toDateOnly } from "./utils";

type TransactionClient = PrismaClient;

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
  amount: { toNumber(): number };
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

export async function backfillReminderEventsForSubscription(
  subscriptionId: string,
  prisma: TransactionClient,
  horizonDays = DEFAULT_REMINDER_HORIZON_DAYS
) {
  const rawSubscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: { category: true }
  });

  if (!rawSubscription) {
    return;
  }

  const subscription = mapSubscription(rawSubscription);

  if (!subscription.isActive || subscription.reminderLeadTime === "NONE") {
    return;
  }

  const rangeStart = toDateOnly(new Date());
  const rangeEnd = addDays(rangeStart, horizonDays);
  const plans = buildReminderPlans(subscription, rangeStart, rangeEnd);

  if (!plans.length) {
    return;
  }

  await prisma.reminderEvent.createMany({
    data: plans.map((plan) => ({
      subscriptionId: plan.subscriptionId,
      dueDate: plan.dueDate,
      notifyAt: plan.notifyAt,
      leadTime: plan.leadTime,
      status: plan.status
    })),
    skipDuplicates: true
  });
}

export async function refreshReminderEventsForSubscription(
  subscriptionId: string,
  prisma: TransactionClient,
  horizonDays = DEFAULT_REMINDER_HORIZON_DAYS
) {
  const today = toDateOnly(new Date());

  await prisma.reminderEvent.deleteMany({
    where: {
      subscriptionId,
      status: "PENDING",
      sentAt: null,
      dueDate: {
        gte: today
      }
    }
  });

  await backfillReminderEventsForSubscription(subscriptionId, prisma, horizonDays);
}

export async function syncReminderQueue(
  prisma: TransactionClient,
  horizonDays = DEFAULT_REMINDER_HORIZON_DAYS
) {
  const subscriptions = await prisma.subscription.findMany({
    where: {
      isActive: true,
      reminderLeadTime: {
        not: "NONE"
      }
    },
    select: {
      id: true
    }
  });

  for (const subscription of subscriptions) {
    await backfillReminderEventsForSubscription(subscription.id, prisma, horizonDays);
  }
}
