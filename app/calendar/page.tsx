import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleDot } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { IconToken } from "@/components/icon-token";
import { SetupBanner } from "@/components/setup-banner";
import { Card, Panel } from "@/components/ui/card";
import { getAppContext } from "@/lib/repository";
import { buildCalendarModel } from "@/lib/view-models";
import {
  addUtcMonths,
  formatCurrency,
  formatLongDate,
  formatMonthLabel,
  formatMonthParam,
  parseDayParam,
  parseMonthParam
} from "@/lib/utils";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CalendarPage({
  searchParams
}: {
  searchParams?: SearchParams;
}) {
  const params = (searchParams ? await searchParams : {}) ?? {};
  const monthParam = Array.isArray(params.month) ? params.month[0] : params.month;
  const dayParam = Array.isArray(params.day) ? params.day[0] : params.day;

  const month = parseMonthParam(monthParam);
  const selectedDay = parseDayParam(dayParam) ?? month;
  const context = await getAppContext();
  const calendar = buildCalendarModel(
    context.subscriptions,
    context.settings,
    context.exchangeRates,
    month,
    selectedDay
  );

  const previousMonth = formatMonthParam(addUtcMonths(calendar.monthStart, -1));
  const nextMonth = formatMonthParam(addUtcMonths(calendar.monthStart, 1));

  return (
    <AppShell activePath="/calendar">
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <p className="section-label">Calendar</p>
          <h1 className="text-4xl font-black md:text-5xl">{formatMonthLabel(calendar.monthStart, context.settings.locale)}</h1>
          <p className="max-w-2xl text-base text-on-surface-variant md:text-lg">
            Browse upcoming billing dates in a full-month grid and inspect every due service for a selected day.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            aria-label="Previous month"
            className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-container-low text-on-background transition hover:bg-surface-container-high"
            href={`/calendar?month=${previousMonth}`}
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <Link
            aria-label="Next month"
            className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-container-low text-on-background transition hover:bg-surface-container-high"
            href={`/calendar?month=${nextMonth}`}
          >
            <ChevronRight className="h-5 w-5" />
          </Link>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]">
        <Card className="p-5 md:p-8">
          <div className="mb-5 grid grid-cols-7 gap-2 text-center text-xs font-semibold uppercase tracking-[0.18em] text-on-surface-variant">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {calendar.days.map((day) => (
              <Link
                className={cn(
                  "flex min-h-[92px] flex-col items-center justify-start rounded-3xl border border-transparent px-2 py-3 transition",
                  day.isCurrentMonth ? "bg-surface-container-low" : "bg-surface-container-low/40 text-on-surface-variant/60",
                  day.isSelected && "border-primary/30 bg-primary/10 text-primary",
                  day.isToday && !day.isSelected && "ring-2 ring-primary/20"
                )}
                href={`/calendar?month=${formatMonthParam(calendar.monthStart)}&day=${day.key}`}
                key={day.key}
              >
                <span className="text-sm font-semibold">{day.date.getUTCDate()}</span>
                <div className="mt-2 flex flex-wrap justify-center gap-1">
                  {day.entries.slice(0, 3).map((entry) => (
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      key={`${day.key}-${entry.subscription.id}`}
                      style={{ backgroundColor: entry.subscription.category.color }}
                    />
                  ))}
                </div>
              </Link>
            ))}
          </div>
        </Card>

        <Card className="flex flex-col gap-5 p-5 md:p-8">
          <div className="space-y-1">
            <p className="section-label">Selected day</p>
            <h2 className="text-3xl font-bold">{formatLongDate(calendar.selectedDay, context.settings.locale)}</h2>
            <p className="text-sm text-on-surface-variant">
              {calendar.selectedEntries.length
                ? `${calendar.selectedEntries.length} subscription(s) due`
                : "No subscriptions due"}
            </p>
          </div>

          <Panel className="p-4">
            <p className="text-sm text-on-surface-variant">Total due</p>
            <p className="mt-2 text-2xl font-black text-on-background">
              {formatCurrency(calendar.selectedTotal, context.settings.reportingCurrency, context.settings.locale)}
            </p>
          </Panel>

          {calendar.selectedEntries.length ? (
            <div className="space-y-3">
              {calendar.selectedEntries.map((entry) => (
                <Link
                  className="surface-panel flex items-center justify-between gap-4 p-4 transition hover:bg-surface-container"
                  href={`/subscriptions/${entry.subscription.id}/edit`}
                  key={`${entry.key}-${entry.subscription.id}`}
                >
                  <div className="flex items-center gap-3">
                    <IconToken
                      color={entry.subscription.category.color}
                      name={entry.subscription.category.icon}
                      serviceName={entry.subscription.serviceName}
                    />
                    <div>
                      <p className="font-medium text-on-background">{entry.subscription.serviceName}</p>
                      <p className="text-sm text-on-surface-variant">
                        {entry.subscription.planName || entry.subscription.category.name}
                      </p>
                    </div>
                  </div>
                  <p className="text-lg font-bold text-on-background">
                    {formatCurrency(
                      entry.subscription.amount,
                      entry.subscription.currencyCode,
                      context.settings.locale
                    )}
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <Panel className="flex items-center gap-3 p-4 text-sm text-on-surface-variant">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-surface-container-lowest text-primary">
                <CircleDot className="h-4 w-4" />
              </span>
              The selected day is currently free of renewals.
            </Panel>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
