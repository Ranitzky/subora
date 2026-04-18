import { Save } from "lucide-react";

import { updateSettingsAction } from "@/app/actions";
import { AppShell } from "@/components/app-shell";
import { CategoryManager } from "@/components/category-manager";
import { PushToggle } from "@/components/push-toggle";
import { ReminderCenter } from "@/components/reminder-center";
import { SetupBanner } from "@/components/setup-banner";
import { SubmitButton } from "@/components/submit-button";
import { Card, Panel } from "@/components/ui/card";
import { publicEnv } from "@/lib/env";
import { getActiveReminderEvents } from "@/lib/reminders";
import { getAppContext } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const context = await getAppContext();
  const activeReminders = getActiveReminderEvents(context.reminders);

  return (
    <AppShell activePath="/settings">
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 space-y-2">
        <p className="section-label">Settings</p>
        <h1 className="text-4xl font-black md:text-5xl">Private workspace configuration</h1>
        <p className="max-w-2xl text-base text-on-surface-variant md:text-lg">
          Tune reporting currency, locale, timezone, reminder delivery, and category labels for this single-user
          installation.
        </p>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)]">
        <div className="space-y-6">
          <Card className="p-6 md:p-8">
            <div className="mb-6 space-y-1">
              <p className="section-label">Defaults</p>
              <h2 className="text-2xl font-bold">App settings</h2>
            </div>

            <form action={updateSettingsAction} className="space-y-4">
              <fieldset className="grid gap-4 md:grid-cols-3" disabled={!context.databaseReady}>
                <label className="space-y-2">
                  <span className="text-sm font-medium text-on-surface">Reporting currency</span>
                  <input
                    className="h-12 w-full rounded-2xl border-none bg-surface-container-low px-4 text-sm text-on-surface focus:ring-2 focus:ring-primary/20"
                    defaultValue={context.settings.reportingCurrency}
                    name="reportingCurrency"
                    required
                    type="text"
                  />
                </label>
                <label className="space-y-2">
                  <span className="text-sm font-medium text-on-surface">Locale</span>
                  <input
                    className="h-12 w-full rounded-2xl border-none bg-surface-container-low px-4 text-sm text-on-surface focus:ring-2 focus:ring-primary/20"
                    defaultValue={context.settings.locale}
                    name="locale"
                    required
                    type="text"
                  />
                </label>
                <label className="space-y-2">
                  <span className="text-sm font-medium text-on-surface">Timezone</span>
                  <input
                    className="h-12 w-full rounded-2xl border-none bg-surface-container-low px-4 text-sm text-on-surface focus:ring-2 focus:ring-primary/20"
                    defaultValue={context.settings.timezone}
                    name="timezone"
                    required
                    type="text"
                  />
                </label>
              </fieldset>

              <div className="flex items-center justify-between gap-4">
                <p className="text-sm text-on-surface-variant">
                  These values control currency conversions, labels, and date rendering throughout the app.
                </p>
                <SubmitButton pendingLabel="Saving..." variant="primary">
                  <Save className="h-4 w-4" />
                  Save settings
                </SubmitButton>
              </div>
            </form>
          </Card>

          <Card className="p-6 md:p-8">
            <div className="mb-6 space-y-1">
              <p className="section-label">Categories</p>
              <h2 className="text-2xl font-bold">Manage category labels</h2>
            </div>
            <CategoryManager categories={context.categories} disabled={!context.databaseReady} />
          </Card>
        </div>

        <div className="space-y-6">
          <PushToggle publicKey={publicEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY} />

          <Panel className="p-5">
            <p className="section-label">Cron jobs</p>
            <div className="mt-3 space-y-2 text-sm text-on-surface-variant">
              <p>`npm run sync:rates` refreshes daily ECB-style exchange rates into the local table.</p>
              <p>`npm run reminders:dispatch` backfills reminder events and pushes due notifications to registered browsers.</p>
            </div>
          </Panel>

          <ReminderCenter locale={context.settings.locale} reminders={activeReminders} />
        </div>
      </div>
    </AppShell>
  );
}
