import { DatabaseZap } from "lucide-react";

import { Card } from "@/components/ui/card";

export function SetupBanner({ message }: { message: string | null }) {
  if (!message) {
    return null;
  }

  return (
    <Card className="mb-6 flex items-start gap-4 border-primary/15 bg-primary/5 p-5">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <DatabaseZap className="h-5 w-5" />
      </span>
      <div className="space-y-1">
        <p className="font-headline text-lg font-bold text-on-background">Database setup still pending</p>
        <p className="max-w-2xl text-sm text-on-surface-variant">
          {message} The UI stays available for review, but saving data is disabled until PostgreSQL and
          `DATABASE_URL` are configured.
        </p>
      </div>
    </Card>
  );
}
