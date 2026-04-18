"use client";

import { useState } from "react";

import { IconToken } from "@/components/icon-token";

export function ServiceNameField({
  defaultValue = ""
}: {
  defaultValue?: string;
}) {
  const [serviceName, setServiceName] = useState(defaultValue);

  return (
    <div className="grid gap-4 md:grid-cols-[auto_minmax(0,1fr)] md:items-end">
      <div className="space-y-2">
        <span className="text-sm font-medium text-on-surface">Logo preview</span>
        <IconToken
          className="!h-14 !w-14 rounded-3xl"
          name="Sparkles"
          serviceName={serviceName}
        />
      </div>

      <label className="block space-y-2">
        <span className="text-sm font-medium text-on-surface">Service name</span>
        <input
          className="h-14 w-full rounded-2xl border-none bg-surface-container-lowest px-4 text-base text-on-surface focus:ring-2 focus:ring-primary/20"
          defaultValue={defaultValue}
          name="serviceName"
          onChange={(event) => setServiceName(event.target.value)}
          placeholder="Netflix, Spotify, Adobe..."
          required
          type="text"
        />
      </label>
    </div>
  );
}
