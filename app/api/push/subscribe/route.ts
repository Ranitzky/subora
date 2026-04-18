import { NextResponse } from "next/server";

import { savePushSubscription } from "@/lib/repository";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      endpoint?: string;
      expirationTime?: number | null;
      keys?: {
        p256dh?: string;
        auth?: string;
      };
    };

    if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
      return NextResponse.json({ error: "Invalid subscription payload." }, { status: 400 });
    }

    await savePushSubscription({
      endpoint: body.endpoint,
      expirationTime: body.expirationTime,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: request.headers.get("user-agent")
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Subscription could not be saved."
      },
      { status: 500 }
    );
  }
}
