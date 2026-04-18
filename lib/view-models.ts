import {
  addDays,
  eachDayOfInterval,
  subDays
} from "date-fns";

import { convertAmount } from "./currency";
import { getOccurrencesWithinRange, getDueInDays, getNextDueDate, getNormalizedAmountForPeriod } from "./subscriptions";
import type {
  AppSettingsRecord,
  ExchangeRateRecord,
  ReportingPeriod,
  SubscriptionRecord
} from "./types";
import { endOfUtcMonth, formatDayParam, startOfUtcMonth, toDateOnly } from "./utils";

export interface SubscriptionViewModel {
  subscription: SubscriptionRecord;
  nextDueAt: Date;
  dueInDays: number;
  reportingAmount: number | null;
  originalAmountForPeriod: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  color: string;
  icon: string;
  total: number;
  share: number;
}

export interface CalendarEntry {
  date: Date;
  key: string;
  subscription: SubscriptionRecord;
  convertedAmount: number | null;
}

export interface CalendarDayModel {
  date: Date;
  key: string;
  isCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  entries: CalendarEntry[];
}

export function buildSubscriptionViewModels(
  subscriptions: SubscriptionRecord[],
  settings: AppSettingsRecord,
  exchangeRates: ExchangeRateRecord[],
  period: ReportingPeriod,
  referenceDate = new Date()
) {
  return subscriptions
    .map<SubscriptionViewModel>((subscription) => {
      const normalizedAmount = getNormalizedAmountForPeriod(
        subscription.amount,
        subscription.billingCycle,
        period
      );

      return {
        subscription,
        nextDueAt: getNextDueDate(subscription.firstBilledOn, subscription.billingCycle, referenceDate),
        dueInDays: getDueInDays(
          getNextDueDate(subscription.firstBilledOn, subscription.billingCycle, referenceDate),
          referenceDate
        ),
        reportingAmount: convertAmount(
          normalizedAmount,
          subscription.currencyCode,
          settings.reportingCurrency,
          exchangeRates
        ),
        originalAmountForPeriod: normalizedAmount
      };
    })
    .sort((left, right) => left.nextDueAt.getTime() - right.nextDueAt.getTime());
}

export function buildDashboardSummary(
  subscriptions: SubscriptionRecord[],
  settings: AppSettingsRecord,
  exchangeRates: ExchangeRateRecord[],
  period: ReportingPeriod,
  referenceDate = new Date()
) {
  const rows = buildSubscriptionViewModels(
    subscriptions,
    settings,
    exchangeRates,
    period,
    referenceDate
  );

  const totalSpend = rows.reduce(
    (sum, row) => sum + (row.reportingAmount ?? row.originalAmountForPeriod),
    0
  );

  const categoryTotals = new Map<
    string,
    { id: string; name: string; color: string; icon: string; total: number }
  >();

  for (const row of rows) {
    const current = categoryTotals.get(row.subscription.categoryId) ?? {
      id: row.subscription.categoryId,
      name: row.subscription.category.name,
      color: row.subscription.category.color,
      icon: row.subscription.category.icon,
      total: 0
    };

    current.total += row.reportingAmount ?? row.originalAmountForPeriod;
    categoryTotals.set(row.subscription.categoryId, current);
  }

  const categoryBreakdown: CategoryBreakdownItem[] = [...categoryTotals.values()]
    .map((entry) => ({
      categoryId: entry.id,
      categoryName: entry.name,
      color: entry.color,
      icon: entry.icon,
      total: entry.total,
      share: totalSpend > 0 ? entry.total / totalSpend : 0
    }))
    .sort((left, right) => right.total - left.total);

  return {
    totalSpend,
    upcomingDue: rows[0] ?? null,
    nextSevenDays: rows.filter((row) => row.dueInDays >= 0 && row.dueInDays <= 7).slice(0, 6),
    categoryBreakdown,
    rows
  };
}

export function buildCalendarModel(
  subscriptions: SubscriptionRecord[],
  settings: AppSettingsRecord,
  exchangeRates: ExchangeRateRecord[],
  month: Date,
  selectedDay?: Date | null,
  referenceDate = new Date()
) {
  const monthStart = startOfUtcMonth(month);
  const monthEnd = endOfUtcMonth(monthStart);
  const selected = selectedDay ? toDateOnly(selectedDay) : toDateOnly(referenceDate);
  const entries: CalendarEntry[] = subscriptions.flatMap((subscription) =>
    getOccurrencesWithinRange(
      subscription.firstBilledOn,
      subscription.billingCycle,
      monthStart,
      monthEnd
    ).map((date) => ({
      date,
      key: formatDayParam(date),
      subscription,
      convertedAmount: convertAmount(
        subscription.amount,
        subscription.currencyCode,
        settings.reportingCurrency,
        exchangeRates
      )
    }))
  );

  const groupedEntries = new Map<string, CalendarEntry[]>();

  for (const entry of entries) {
    const bucket = groupedEntries.get(entry.key) ?? [];
    bucket.push(entry);
    groupedEntries.set(entry.key, bucket);
  }

  const gridStart = subDays(monthStart, monthStart.getDay());
  const gridEnd = addDays(monthEnd, 6 - monthEnd.getDay());
  const todayKey = formatDayParam(referenceDate);
  const selectedKey = formatDayParam(selected);

  const days: CalendarDayModel[] = eachDayOfInterval({
    start: gridStart,
    end: gridEnd
  }).map((day) => {
    const key = formatDayParam(day);

    return {
      date: day,
      key,
      isCurrentMonth:
        day.getUTCMonth() === monthStart.getUTCMonth() &&
        day.getUTCFullYear() === monthStart.getUTCFullYear(),
      isToday: key === todayKey,
      isSelected: key === selectedKey,
      entries: (groupedEntries.get(key) ?? []).sort(
        (left, right) => left.subscription.serviceName.localeCompare(right.subscription.serviceName)
      )
    };
  });

  const selectedEntries = groupedEntries.get(selectedKey) ?? [];
  const selectedTotal = selectedEntries.reduce(
    (sum, entry) => sum + (entry.convertedAmount ?? entry.subscription.amount),
    0
  );

  return {
    monthStart,
    selectedDay: selected,
    selectedEntries,
    selectedTotal,
    days
  };
}
