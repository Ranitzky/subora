import Link from "next/link";
import { ArrowRight, Plus, Search } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { IconToken } from "@/components/icon-token";
import { SetupBanner } from "@/components/setup-banner";
import { buttonStyles } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { getAppContext } from "@/lib/repository";
import { buildSubscriptionViewModels } from "@/lib/view-models";
import { cn, formatCurrency, formatLongDate, formatDueDistance } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SubscriptionsPage({
  searchParams
}: {
  searchParams?: SearchParams;
}) {
  const params = (searchParams ? await searchParams : {}) ?? {};
  const query = (Array.isArray(params.query) ? params.query[0] : params.query ?? "").toLowerCase();
  const category = Array.isArray(params.category) ? params.category[0] : params.category ?? "all";

  const context = await getAppContext();
  const subscriptions = buildSubscriptionViewModels(
    context.subscriptions,
    context.settings,
    context.exchangeRates,
    "MONTH"
  ).filter((item) => {
    const matchesQuery =
      !query ||
      item.subscription.serviceName.toLowerCase().includes(query) ||
      item.subscription.planName?.toLowerCase().includes(query) ||
      item.subscription.category.name.toLowerCase().includes(query);
    const matchesCategory = category === "all" || item.subscription.category.slug === category;
    return matchesQuery && matchesCategory;
  });

  return (
    <AppShell activePath="/subscriptions" searchQuery={query}>
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <p className="section-label">Subscriptions</p>
          <h1 className="text-4xl font-black md:text-5xl">Your active subscriptions</h1>
          <p className="max-w-2xl text-base text-on-surface-variant md:text-lg">
            Filter by category, scan the next billing dates, and jump directly into edit mode for any service.
          </p>
        </div>

        <Link className={buttonStyles({ size: "lg", variant: "primary" })} href="/subscriptions/new">
          <Plus className="h-4 w-4" />
          Add subscription
        </Link>
      </section>

      <div className="mb-6 flex flex-col gap-3">
        <form action="/subscriptions" className="md:hidden">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-outline" />
            <input
              className="h-12 w-full rounded-2xl border-none bg-surface-container-low px-11 text-sm text-on-surface placeholder:text-outline focus:ring-2 focus:ring-primary/20"
              defaultValue={query}
              name="query"
              placeholder="Search subscriptions..."
              type="search"
            />
          </label>
        </form>

        <div className="flex flex-wrap gap-2">
          <Link
            className={cn(
              "rounded-full px-4 py-2 text-sm font-semibold transition",
              category === "all"
                ? "bg-primary text-on-primary"
                : "bg-surface-container-low text-on-surface-variant hover:text-on-background"
            )}
            href={query ? `/subscriptions?query=${encodeURIComponent(query)}` : "/subscriptions"}
          >
            All
          </Link>
          {context.categories.map((item) => (
            <Link
              className={cn(
                "rounded-full px-4 py-2 text-sm font-semibold transition",
                category === item.slug
                  ? "text-on-primary"
                  : "bg-surface-container-low text-on-surface-variant hover:text-on-background"
              )}
              href={`/subscriptions?category=${item.slug}${query ? `&query=${encodeURIComponent(query)}` : ""}`}
              key={item.id}
              style={category === item.slug ? { backgroundColor: item.color } : undefined}
            >
              {item.name}
            </Link>
          ))}
        </div>
      </div>

      {subscriptions.length ? (
        <div className="space-y-4">
          {subscriptions.map((item) => (
            <Link
              className="surface-card flex flex-col gap-4 p-5 transition hover:-translate-y-0.5 hover:bg-surface-container-low md:flex-row md:items-center md:justify-between md:p-6"
              href={`/subscriptions/${item.subscription.id}/edit`}
              key={item.subscription.id}
            >
              <div className="flex items-center gap-4">
                <span
                  className="hidden h-16 w-1 rounded-full md:block"
                  style={{ backgroundColor: item.subscription.category.color }}
                />
                <IconToken
                  color={item.subscription.category.color}
                  name={item.subscription.category.icon}
                  serviceName={item.subscription.serviceName}
                />
                <div className="space-y-1">
                  <p className="text-lg font-semibold text-on-background">{item.subscription.serviceName}</p>
                  <div className="flex flex-wrap gap-3 text-sm text-on-surface-variant">
                    <span>{item.subscription.planName || item.subscription.category.name}</span>
                    <span>{item.subscription.billingCycle.toLowerCase()}</span>
                  </div>
                </div>
              </div>

              <div className="grid gap-1 md:min-w-[14rem] md:text-right">
                <p className="text-lg font-bold text-on-background">
                  {formatCurrency(
                    item.subscription.amount,
                    item.subscription.currencyCode,
                    context.settings.locale
                  )}
                </p>
                <p className="text-sm text-on-surface-variant">
                  Due {formatLongDate(item.nextDueAt, context.settings.locale)} ·{" "}
                  {formatDueDistance(item.nextDueAt, context.settings.locale)}
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <Card className="p-8">
          <div className="space-y-2">
            <h2 className="text-2xl font-bold">No matching subscriptions</h2>
            <p className="text-on-surface-variant">
              Try a different filter or add a new recurring payment to populate the list.
            </p>
          </div>
          <div className="mt-5">
            <Link className={buttonStyles({ size: "md", variant: "primary" })} href="/subscriptions/new">
              Create subscription
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </Card>
      )}
    </AppShell>
  );
}
