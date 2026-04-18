import {
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  isAfter,
  isBefore,
  startOfDay
} from "date-fns";

import type { BillingCycle, ReportingPeriod, SubscriptionRecord } from "./types";
import { toDateOnly } from "./utils";

export function advanceBillingDate(date: Date, billingCycle: BillingCycle) {
  switch (billingCycle) {
    case "WEEKLY":
      return toDateOnly(addWeeks(date, 1));
    case "MONTHLY":
      return toDateOnly(addMonths(date, 1));
    case "QUARTERLY":
      return toDateOnly(addMonths(date, 3));
    case "YEARLY":
      return toDateOnly(addYears(date, 1));
    default:
      return toDateOnly(date);
  }
}

export function getNextDueDate(
  firstBilledOn: Date,
  billingCycle: BillingCycle,
  referenceDate = new Date()
) {
  let cursor = toDateOnly(firstBilledOn);
  const boundary = startOfDay(toDateOnly(referenceDate));
  let guard = 0;

  while (isBefore(cursor, boundary) && guard < 1000) {
    cursor = advanceBillingDate(cursor, billingCycle);
    guard += 1;
  }

  return cursor;
}

export function getOccurrencesWithinRange(
  firstBilledOn: Date,
  billingCycle: BillingCycle,
  rangeStart: Date,
  rangeEnd: Date
) {
  const dates: Date[] = [];
  const start = toDateOnly(rangeStart);
  const end = toDateOnly(rangeEnd);
  let cursor = toDateOnly(firstBilledOn);
  let guard = 0;

  while (isBefore(cursor, start) && guard < 2000) {
    cursor = advanceBillingDate(cursor, billingCycle);
    guard += 1;
  }

  while (!isAfter(cursor, end) && guard < 4000) {
    dates.push(cursor);
    cursor = advanceBillingDate(cursor, billingCycle);
    guard += 1;
  }

  return dates;
}

export function getNormalizedAmountForPeriod(
  amount: number,
  billingCycle: BillingCycle,
  period: ReportingPeriod
) {
  if (period === "MONTH") {
    switch (billingCycle) {
      case "WEEKLY":
        return amount * (52 / 12);
      case "MONTHLY":
        return amount;
      case "QUARTERLY":
        return amount / 3;
      case "YEARLY":
        return amount / 12;
      default:
        return amount;
    }
  }

  switch (billingCycle) {
    case "WEEKLY":
      return amount * 52;
    case "MONTHLY":
      return amount * 12;
    case "QUARTERLY":
      return amount * 4;
    case "YEARLY":
      return amount;
    default:
      return amount;
  }
}

export function getDueInDays(targetDate: Date, now = new Date()) {
  return differenceInCalendarDays(toDateOnly(targetDate), toDateOnly(now));
}

export function sortSubscriptionsByNextDue(
  subscriptions: SubscriptionRecord[],
  referenceDate = new Date()
) {
  return [...subscriptions].sort((left, right) => {
    const leftDue = getNextDueDate(left.firstBilledOn, left.billingCycle, referenceDate).getTime();
    const rightDue = getNextDueDate(
      right.firstBilledOn,
      right.billingCycle,
      referenceDate
    ).getTime();

    if (leftDue === rightDue) {
      return left.serviceName.localeCompare(right.serviceName);
    }

    return leftDue - rightDue;
  });
}
