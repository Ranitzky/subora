import { AppShell } from "@/components/app-shell";
import { IconToken } from "@/components/icon-token";
import { SetupBanner } from "@/components/setup-banner";
import { SubscriptionForm } from "@/components/subscription-form";
import { Card } from "@/components/ui/card";
import { createSubscriptionAction } from "@/app/actions";
import { getAppContext } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function NewSubscriptionPage() {
  const context = await getAppContext();

  return (
    <AppShell activePath="/subscriptions">
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 flex flex-col gap-4 md:flex-row md:items-end">
        <IconToken className="!h-14 !w-14 rounded-3xl bg-primary/10 text-primary" name="Sparkles" />
        <div className="space-y-2">
          <p className="section-label">New subscription</p>
          <h1 className="text-4xl font-black md:text-5xl">Add a recurring payment</h1>
          <p className="max-w-2xl text-base text-on-surface-variant md:text-lg">
            Enter the service, amount, billing cadence, category, and reminder preference. Subora will derive the next
            due dates and reporting totals automatically.
          </p>
        </div>
      </section>

      <Card className="p-5 md:p-8">
        <SubscriptionForm
          action={createSubscriptionAction}
          categories={context.categories}
          disabled={!context.databaseReady}
          submitLabel="Create subscription"
        />
      </Card>
    </AppShell>
  );
}
