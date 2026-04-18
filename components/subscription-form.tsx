import Link from "next/link";
import { Sparkles } from "lucide-react";

import { SubmitButton } from "@/components/submit-button";
import { buttonStyles } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { AVAILABLE_CURRENCIES, BILLING_CYCLE_OPTIONS, COMMON_SERVICE_SUGGESTIONS, REMINDER_OPTIONS } from "@/lib/constants";
import type { CategoryRecord, SubscriptionRecord } from "@/lib/types";
import { formatDayParam } from "@/lib/utils";

const defaultSubscription: Pick<
  SubscriptionRecord,
  | "serviceName"
  | "planName"
  | "amount"
  | "currencyCode"
  | "billingCycle"
  | "firstBilledOn"
  | "reminderLeadTime"
  | "isActive"
> = {
  serviceName: "",
  planName: null,
  amount: 0,
  currencyCode: "EUR",
  billingCycle: "MONTHLY",
  firstBilledOn: new Date(),
  reminderLeadTime: "DAY_3",
  isActive: true
};

export function SubscriptionForm({
  action,
  cancelHref = "/subscriptions",
  categories,
  disabled = false,
  initialValues,
  submitLabel
}: {
  action: (formData: FormData) => void | Promise<void>;
  cancelHref?: string;
  categories: CategoryRecord[];
  disabled?: boolean;
  initialValues?: Partial<SubscriptionRecord>;
  submitLabel: string;
}) {
  const values = {
    ...defaultSubscription,
    ...initialValues,
    firstBilledOn: initialValues?.firstBilledOn ?? new Date()
  };

  return (
    <form action={action} className="space-y-6">
      <fieldset className="space-y-6" disabled={disabled}>
        <Panel className="space-y-6 p-6 md:p-8">
          <div className="space-y-2">
            <p className="section-label">Service</p>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Service name</span>
              <input
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.serviceName}
                name="serviceName"
                placeholder="Netflix, Spotify, Adobe..."
                required
                type="text"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {COMMON_SERVICE_SUGGESTIONS.map((service) => (
                <span
                  className="rounded-full bg-surface-container-lowest px-3 py-1.5 text-xs font-medium text-on-surface-variant"
                  key={service}
                >
                  {service}
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Plan name</span>
              <input
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.planName ?? ""}
                name="planName"
                placeholder="Premium, Family, Pro..."
                type="text"
              />
            </label>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Category</span>
              <select
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={initialValues?.categoryId ?? categories[0]?.id}
                name="categoryId"
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Panel>

        <Panel className="space-y-6 p-6 md:p-8">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Amount</span>
              <input
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base font-semibold text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.amount ? values.amount.toString() : ""}
                inputMode="decimal"
                min="0"
                name="amount"
                placeholder="0.00"
                required
                step="0.01"
                type="number"
              />
            </label>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Currency</span>
              <select
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.currencyCode}
                name="currencyCode"
              >
                {AVAILABLE_CURRENCIES.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Billing cycle</span>
              <select
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.billingCycle}
                name="billingCycle"
              >
                {BILLING_CYCLE_OPTIONS.map((cycle) => (
                  <option key={cycle.value} value={cycle.value}>
                    {cycle.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">First billed on</span>
              <input
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={formatDayParam(values.firstBilledOn)}
                name="firstBilledOn"
                required
                type="date"
              />
            </label>
          </div>
        </Panel>

        <Panel className="space-y-6 p-6 md:p-8">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Reminder</span>
              <select
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.reminderLeadTime}
                name="reminderLeadTime"
              >
                {REMINDER_OPTIONS.map((reminder) => (
                  <option key={reminder.value} value={reminder.value}>
                    {reminder.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2">
              <span className="text-sm font-medium text-on-surface">Status</span>
              <select
                className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
                defaultValue={values.isActive ? "true" : "false"}
                name="isActive"
              >
                <option value="true">Active</option>
                <option value="false">Paused</option>
              </select>
            </label>
          </div>

          <div className="flex items-start gap-3 rounded-2xl bg-surface-container-lowest p-4">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-on-background">Normalized totals are automatic</p>
              <p className="text-sm text-on-surface-variant">
                Subora converts weekly, monthly, quarterly, and yearly plans into month/year dashboard totals while
                keeping the original billing amount on list and calendar views.
              </p>
            </div>
          </div>
        </Panel>
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-on-surface-variant">
          {disabled
            ? "Saving is disabled until PostgreSQL and DATABASE_URL are configured."
            : "Changes are stored directly in PostgreSQL via Prisma server actions."}
        </p>
        <div className="flex gap-3">
          <Link className={buttonStyles({ size: "md", variant: "ghost" })} href={cancelHref}>
            Cancel
          </Link>
          <SubmitButton pendingLabel="Saving..." variant="primary">
            {submitLabel}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
