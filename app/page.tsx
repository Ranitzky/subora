import Link from "next/link";
import { ArrowRight, CalendarDays, ChevronRight, CreditCard, TrendingUp } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { IconToken } from "@/components/icon-token";
import { ReminderCenter } from "@/components/reminder-center";
import { SetupBanner } from "@/components/setup-banner";
import { buttonStyles } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { getActiveReminderEvents } from "@/lib/reminders";
import { getAppContext } from "@/lib/repository";
import type { ReportingPeriod } from "@/lib/types";
import { buildDashboardSummary } from "@/lib/view-models";
import { cn, formatCurrency, formatDueDistance, formatMonthLabel, formatShortDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DashboardPage({
  searchParams
}: {
  searchParams?: SearchParams;
}) {
  const params = (searchParams ? await searchParams : {}) ?? {};
  const periodParam = Array.isArray(params.period) ? params.period[0] : params.period;
  const period: ReportingPeriod = periodParam === "YEAR" ? "YEAR" : "MONTH";

  const context = await getAppContext();
  const dashboard = buildDashboardSummary(
    context.subscriptions,
    context.settings,
    context.exchangeRates,
    period
  );
  const activeReminders = getActiveReminderEvents(context.reminders);

  return (
    <AppShell activePath="/">
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <p className="section-label">Overview</p>
          <h1 className="text-4xl font-black md:text-5xl">Your recurring spend, finally visible.</h1>
          <p className="max-w-2xl text-balance text-base text-on-surface-variant md:text-lg">
            Subora turns your private subscription stack into a clean month/year view, upcoming due dates, and
            category-level clarity.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-full bg-secondary-container/40 p-1">
          {(["MONTH", "YEAR"] as const).map((value) => (
            <Link
              className={cn(
                "rounded-full px-4 py-2 text-sm font-semibold transition",
                period === value
                  ? "bg-surface-container-lowest text-on-background shadow-ambient"
                  : "text-on-surface-variant hover:text-on-background"
              )}
              href={`/?period=${value}`}
              key={value}
            >
              {value === "MONTH" ? "Month" : "Year"}
            </Link>
          ))}
        </div>
      </section>

      {dashboard.rows.length ? (
        <>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Card className="flex flex-col justify-between gap-8 p-6 md:p-8">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="section-label">Total {period === "MONTH" ? "monthly" : "yearly"} spend</p>
                  <h2 className="mt-3 text-4xl font-black text-primary md:text-6xl">
                    {formatCurrency(
                      dashboard.totalSpend,
                      context.settings.reportingCurrency,
                      context.settings.locale
                    )}
                  </h2>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full bg-secondary-container/40 px-4 py-2 text-sm font-semibold text-on-secondary-container">
                  <TrendingUp className="h-4 w-4" />
                  {dashboard.categoryBreakdown.length} categories
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Panel className="p-4">
                  <p className="text-sm text-on-surface-variant">Reporting currency</p>
                  <p className="mt-2 text-lg font-semibold text-on-background">{context.settings.reportingCurrency}</p>
                </Panel>
                <Panel className="p-4">
                  <p className="text-sm text-on-surface-variant">Active subscriptions</p>
                  <p className="mt-2 text-lg font-semibold text-on-background">{dashboard.rows.length}</p>
                </Panel>
                <Panel className="p-4">
                  <p className="text-sm text-on-surface-variant">This period</p>
                  <p className="mt-2 text-lg font-semibold text-on-background">
                    {period === "MONTH" ? formatMonthLabel(new Date(), context.settings.locale) : new Date().getFullYear()}
                  </p>
                </Panel>
              </div>
            </Card>

            <Card className="overflow-hidden bg-primary-gradient p-6 text-on-primary md:p-8">
              {dashboard.upcomingDue ? (
                <div className="flex h-full flex-col justify-between gap-10">
                  <div className="space-y-3">
                    <p className="section-label !text-on-primary/80">Upcoming due</p>
                    <div className="flex items-center gap-4">
                      <IconToken
                        className="bg-white/15 text-on-primary"
                        color={dashboard.upcomingDue.subscription.category.color}
                        name={dashboard.upcomingDue.subscription.category.icon}
                        serviceName={dashboard.upcomingDue.subscription.serviceName}
                      />
                      <div>
                        <h3 className="text-2xl font-bold text-white">
                          {dashboard.upcomingDue.subscription.serviceName}
                        </h3>
                        <p className="text-sm text-on-primary/80">
                          {formatDueDistance(dashboard.upcomingDue.nextDueAt, context.settings.locale)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="border-t border-white/20 pt-4">
                      <p className="text-3xl font-black text-white">
                        {formatCurrency(
                          dashboard.upcomingDue.subscription.amount,
                          dashboard.upcomingDue.subscription.currencyCode,
                          context.settings.locale
                        )}
                      </p>
                      <p className="mt-1 text-sm text-on-primary/80">
                        Due {formatShortDate(dashboard.upcomingDue.nextDueAt, context.settings.locale)}
                      </p>
                    </div>

                    <Link
                      className={cn(
                        buttonStyles({ size: "md", variant: "secondary" }),
                        "w-full bg-white/15 text-white hover:bg-white/20"
                      )}
                      href={`/subscriptions/${dashboard.upcomingDue.subscription.id}/edit`}
                    >
                      Manage
                      <ChevronRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="flex h-full flex-col justify-between gap-8">
                  <div>
                    <p className="section-label !text-on-primary/80">Upcoming due</p>
                    <h3 className="mt-3 text-2xl font-bold text-white">No subscriptions yet</h3>
                    <p className="mt-2 text-sm text-on-primary/80">
                      Create your first recurring payment to populate the dashboard.
                    </p>
                  </div>
                  <Link className={buttonStyles({ size: "lg", variant: "secondary" })} href="/subscriptions/new">
                    Add subscription
                  </Link>
                </div>
              )}
            </Card>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <Card className="p-6 md:p-8">
              <div className="mb-5 flex items-center justify-between">
                <div>
                  <p className="section-label">Next 7 days</p>
                  <h3 className="mt-2 text-2xl font-bold">Immediate renewals</h3>
                </div>
                <Link className="text-sm font-semibold text-primary" href="/calendar">
                  View calendar
                </Link>
              </div>

              <div className="space-y-3">
                {dashboard.nextSevenDays.map((item) => (
                  <Link
                    className="surface-panel flex items-center justify-between gap-4 p-4 transition hover:-translate-y-0.5 hover:bg-surface-container"
                    href={`/subscriptions/${item.subscription.id}/edit`}
                    key={item.subscription.id}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className="h-14 w-1 rounded-full"
                        style={{ backgroundColor: item.subscription.category.color }}
                      />
                      <IconToken
                        color={item.subscription.category.color}
                        name={item.subscription.category.icon}
                        serviceName={item.subscription.serviceName}
                      />
                      <div>
                        <p className="font-semibold text-on-background">{item.subscription.serviceName}</p>
                        <p className="text-sm text-on-surface-variant">
                          {formatShortDate(item.nextDueAt, context.settings.locale)} ·{" "}
                          {formatDueDistance(item.nextDueAt, context.settings.locale)}
                        </p>
                      </div>
                    </div>
                    <p className="text-lg font-bold text-on-background">
                      {formatCurrency(
                        item.subscription.amount,
                        item.subscription.currencyCode,
                        context.settings.locale
                      )}
                    </p>
                  </Link>
                ))}
              </div>
            </Card>

            <Card className="p-6 md:p-8">
              <div className="mb-5">
                <p className="section-label">Breakdown</p>
                <h3 className="mt-2 text-2xl font-bold">Category allocation</h3>
              </div>

              <div className="space-y-4">
                {dashboard.categoryBreakdown.map((item) => (
                  <div className="space-y-2" key={item.categoryId}>
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="font-medium text-on-background">{item.categoryName}</span>
                      </div>
                      <span className="font-semibold text-on-background">
                        {formatCurrency(item.total, context.settings.reportingCurrency, context.settings.locale)}
                      </span>
                    </div>
                    <div className="h-3 rounded-full bg-surface-container-highest">
                      <div
                        className="h-full rounded-full"
                        style={{
                          backgroundColor: item.color,
                          width: `${Math.max(item.share * 100, 6)}%`
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <div className="mt-6">
            <ReminderCenter locale={context.settings.locale} reminders={activeReminders} />
          </div>
        </>
      ) : (
        <Card className="flex flex-col items-start gap-4 p-8 md:p-10">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-3xl bg-primary/10 text-primary">
            <CreditCard className="h-6 w-6" />
          </span>
          <div className="space-y-2">
            <h2 className="text-3xl font-bold">Start with your first subscription</h2>
            <p className="max-w-xl text-on-surface-variant">
              The dashboard is ready. Once you add a recurring payment, Subora will calculate next due dates,
              normalized monthly/yearly totals, calendar entries, and reminder events automatically.
            </p>
          </div>
          <Link className={buttonStyles({ size: "lg", variant: "primary" })} href="/subscriptions/new">
            Add subscription
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Card>
      )}
    </AppShell>
  );
}
