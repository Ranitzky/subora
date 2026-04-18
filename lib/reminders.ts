import { subDays } from "date-fns";

import type { ReminderEventRecord, ReminderLeadTime, SubscriptionRecord } from "./types";
import { getOccurrencesWithinRange } from "./subscriptions";
import { toDateOnly } from "./utils";

export function getReminderLeadDays(leadTime: ReminderLeadTime) {
  switch (leadTime) {
    case "DAY_1":
      return 1;
    case "DAY_3":
      return 3;
    case "WEEK_1":
      return 7;
    case "NONE":
    default:
      return 0;
  }
}

export function getReminderLeadLabel(leadTime: ReminderLeadTime) {
  switch (leadTime) {
    case "DAY_1":
      return "1 day before";
    case "DAY_3":
      return "3 days before";
    case "WEEK_1":
      return "1 week before";
    case "NONE":
    default:
      return "No reminder";
  }
}

export function getReminderNotifyAt(dueDate: Date, leadTime: ReminderLeadTime) {
  const days = getReminderLeadDays(leadTime);
  return days > 0 ? subDays(toDateOnly(dueDate), days) : toDateOnly(dueDate);
}

export function reminderFingerprint(
  subscriptionId: string,
  dueDate: Date,
  leadTime: ReminderLeadTime
) {
  return `${subscriptionId}:${toDateOnly(dueDate).toISOString()}:${leadTime}`;
}

export function buildReminderPlans(
  subscription: SubscriptionRecord,
  rangeStart: Date,
  rangeEnd: Date
) {
  if (!subscription.isActive || subscription.reminderLeadTime === "NONE") {
    return [];
  }

  return getOccurrencesWithinRange(
    subscription.firstBilledOn,
    subscription.billingCycle,
    rangeStart,
    rangeEnd
  ).map((dueDate) => ({
    subscriptionId: subscription.id,
    dueDate,
    notifyAt: getReminderNotifyAt(dueDate, subscription.reminderLeadTime),
    leadTime: subscription.reminderLeadTime,
    status: "PENDING" as const
  }));
}

export function getActiveReminderEvents(reminders: ReminderEventRecord[], referenceDate = new Date()) {
  return reminders.filter(
    (event) =>
      !event.dismissedAt &&
      event.status !== "DISMISSED" &&
      toDateOnly(event.notifyAt).getTime() <= toDateOnly(referenceDate).getTime()
  );
}
