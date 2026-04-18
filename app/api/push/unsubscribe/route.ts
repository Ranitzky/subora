import { NextResponse } from "next/server";

import { removePushSubscription } from "@/lib/repository";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      endpoint?: string;
    };

    if (!body.endpoint) {
      return NextResponse.json({ error: "Endpoint is required." }, { status: 400 });
    }

    await removePushSubscription(body.endpoint);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Subscription could not be removed."
      },
      { status: 500 }
    );
  }
}
