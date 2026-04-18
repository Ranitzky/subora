import { BellRing, CheckCircle2, Eye, XCircle } from "lucide-react";

import { dismissReminderAction, markReminderViewedAction } from "@/app/actions";
import { IconToken } from "@/components/icon-token";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import type { ReminderEventRecord } from "@/lib/types";
import { formatCurrency, formatDueDistance, formatLongDate } from "@/lib/utils";

export function ReminderCenter({
  locale,
  reminders
}: {
  locale: string;
  reminders: ReminderEventRecord[];
}) {
  return (
    <Card className="p-6 md:p-8" id="reminders">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="section-label">Reminder Center</p>
          <h3 className="text-2xl font-bold">In-app reminders</h3>
          <p className="max-w-2xl text-sm text-on-surface-variant">
            Upcoming reminder events are queued in the database and optionally pushed to browsers that granted
            notification access.
          </p>
        </div>
        <span className="inline-flex h-12 min-w-12 items-center justify-center rounded-2xl bg-primary/10 px-3 text-sm font-semibold text-primary">
          {reminders.length}
        </span>
      </div>

      {reminders.length ? (
        <div className="space-y-3">
          {reminders.map((reminder) => (
            <Panel className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between" key={reminder.id}>
              <div className="flex items-start gap-3">
                <IconToken
                  color={reminder.subscription?.category.color}
                  name={reminder.subscription?.category.icon ?? "BellRing"}
                  serviceName={reminder.subscription?.serviceName}
                />
                <div className="space-y-1">
                  <p className="font-medium text-on-background">{reminder.subscription?.serviceName}</p>
                  <p className="text-sm text-on-surface-variant">
                    Due {formatLongDate(reminder.dueDate, locale)} · {formatDueDistance(reminder.dueDate, locale)}
                  </p>
                  <div className="flex flex-wrap gap-3 text-sm text-on-surface-variant">
                    <span>{reminder.subscription?.planName || "Recurring plan"}</span>
                    <span>
                      {formatCurrency(
                        reminder.subscription?.amount ?? 0,
                        reminder.subscription?.currencyCode ?? "EUR",
                        locale
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <form action={markReminderViewedAction.bind(null, reminder.id)}>
                  <SubmitButton pendingLabel="Seen..." variant="secondary">
                    <Eye className="h-4 w-4" />
                    Seen
                  </SubmitButton>
                </form>
                <form action={dismissReminderAction.bind(null, reminder.id)}>
                  <Button type="submit" variant="ghost">
                    <XCircle className="h-4 w-4" />
                    Dismiss
                  </Button>
                </form>
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel className="flex items-center gap-3 p-5 text-sm text-on-surface-variant">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-secondary-container/50 text-on-secondary-container">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          No reminders are currently due. New reminder events appear here as soon as their `notifyAt` timestamp is
          reached.
        </Panel>
      )}
    </Card>
  );
}
