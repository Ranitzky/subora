import { notFound } from "next/navigation";
import { Trash2 } from "lucide-react";

import { deleteSubscriptionAction, updateSubscriptionAction } from "@/app/actions";
import { AppShell } from "@/components/app-shell";
import { IconToken } from "@/components/icon-token";
import { SetupBanner } from "@/components/setup-banner";
import { SubscriptionForm } from "@/components/subscription-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getAppContext, getSubscriptionById } from "@/lib/repository";

export const dynamic = "force-dynamic";

type Params = Promise<{ id: string }>;

export default async function EditSubscriptionPage({
  params
}: {
  params: Params;
}) {
  const { id } = await params;
  const [context, subscription] = await Promise.all([getAppContext(), getSubscriptionById(id)]);

  if (!subscription) {
    notFound();
  }

  return (
    <AppShell activePath="/subscriptions">
      <SetupBanner message={context.databaseReady ? null : context.databaseError} />

      <section className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex items-end gap-4">
          <IconToken
            className="!h-14 !w-14 rounded-3xl"
            color={subscription.category.color}
            name={subscription.category.icon}
            serviceName={subscription.serviceName}
          />
          <div className="space-y-2">
            <p className="section-label">Edit subscription</p>
            <h1 className="text-4xl font-black md:text-5xl">{subscription.serviceName}</h1>
            <p className="max-w-2xl text-base text-on-surface-variant md:text-lg">
              Update pricing, reminders, category assignment, or pause the recurring payment without losing historic setup.
            </p>
          </div>
        </div>

        <form action={deleteSubscriptionAction.bind(null, subscription.id)}>
          <Button type="submit" variant="danger">
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        </form>
      </section>

      <Card className="p-5 md:p-8">
        <SubscriptionForm
          action={updateSubscriptionAction.bind(null, subscription.id)}
          categories={context.categories}
          disabled={!context.databaseReady}
          initialValues={subscription}
          submitLabel="Save changes"
        />
      </Card>
    </AppShell>
  );
}
