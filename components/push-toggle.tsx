"use client";

import { BellRing, BellOff, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const normalized = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(normalized);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

export function PushToggle({ publicKey }: { publicKey: string }) {
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const disabledReason = useMemo(() => {
    if (!supported) {
      return "Push notifications are not supported in this browser.";
    }

    if (!publicKey) {
      return "Add NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to enable browser reminders.";
    }

    return null;
  }, [publicKey, supported]);

  useEffect(() => {
    let mounted = true;

    async function detectSubscription() {
      const canUsePush =
        "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;
      if (!mounted) {
        return;
      }

      setSupported(canUsePush);

      if (!canUsePush) {
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (mounted) {
        setEnabled(Boolean(subscription));
      }
    }

    void detectSubscription();

    return () => {
      mounted = false;
    };
  }, []);

  async function enablePush() {
    setBusy(true);

    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }

      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify(subscription.toJSON())
      });

      setEnabled(true);
    } finally {
      setBusy(false);
    }
  }

  async function disablePush() {
    setBusy(true);

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: {
            "content-type": "application/json"
          },
          body: JSON.stringify({
            endpoint: subscription.endpoint
          })
        });
        await subscription.unsubscribe();
      }

      setEnabled(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="surface-panel flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary-container/60 text-on-secondary-container">
          <Smartphone className="h-5 w-5" />
        </span>
        <div className="space-y-1">
          <h3 className="font-headline text-xl font-bold">Browser reminders</h3>
          <p className="text-sm text-on-surface-variant">
            Enable push notifications so due reminders can reach you even when the dashboard is closed.
          </p>
        </div>
      </div>

      {disabledReason ? <p className="text-sm text-on-surface-variant">{disabledReason}</p> : null}

      <div className="flex flex-wrap items-center gap-3">
        {enabled ? (
          <Button disabled={busy || Boolean(disabledReason)} onClick={() => void disablePush()} variant="secondary">
            <BellOff className="h-4 w-4" />
            Disable push
          </Button>
        ) : (
          <Button disabled={busy || Boolean(disabledReason)} onClick={() => void enablePush()}>
            <BellRing className="h-4 w-4" />
            Enable push
          </Button>
        )}
        <span className="text-sm text-on-surface-variant">
          {enabled ? "Push reminders are active on this browser." : "In-app reminders remain available either way."}
        </span>
      </div>
    </div>
  );
}
