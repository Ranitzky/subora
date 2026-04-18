import { PrismaClient } from "@prisma/client";
import webPush from "web-push";

import { ensureBaselineData } from "../lib/bootstrap";
import { env, hasPushKeys, isDatabaseConfigured } from "../lib/env";
import { syncReminderQueue } from "../lib/reminder-sync";
import { formatLongDate } from "../lib/utils";

const prisma = new PrismaClient();

async function main() {
  if (!isDatabaseConfigured) {
    throw new Error("DATABASE_URL is missing. Configure PostgreSQL before dispatching reminders.");
  }

  await ensureBaselineData(prisma);
  await syncReminderQueue(prisma);

  const dueEvents = await prisma.reminderEvent.findMany({
    where: {
      status: "PENDING",
      dismissedAt: null,
      notifyAt: {
        lte: new Date()
      }
    },
    include: {
      subscription: {
        include: {
          category: true
        }
      }
    }
  });

  if (!dueEvents.length) {
    console.log("No reminder events are due.");
    return;
  }

  if (!hasPushKeys) {
    console.log("Push keys are missing. Reminder events stay available in-app only.");
    return;
  }

  const targets = await prisma.notificationSubscription.findMany();

  if (!targets.length) {
    console.log("No browser subscriptions registered yet.");
    return;
  }

  webPush.setVapidDetails(
    env.VAPID_SUBJECT,
    env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY
  );

  for (const event of dueEvents) {
    const payload = JSON.stringify({
      title: "Subora reminder",
      body: `${event.subscription.serviceName} renews on ${formatLongDate(event.dueDate)}.`,
      icon: "/icon-192.svg",
      data: {
        url: `/calendar?day=${event.dueDate.toISOString().slice(0, 10)}`
      }
    });

    let sent = false;

    for (const target of targets) {
      try {
        await webPush.sendNotification(
          {
            endpoint: target.endpoint,
            expirationTime: target.expirationTime?.getTime() ?? null,
            keys: {
              p256dh: target.p256dh,
              auth: target.auth
            }
          },
          payload
        );
        sent = true;
      } catch (error) {
        const statusCode =
          typeof error === "object" &&
          error !== null &&
          "statusCode" in error &&
          typeof error.statusCode === "number"
            ? error.statusCode
            : 0;

        if (statusCode === 404 || statusCode === 410) {
          await prisma.notificationSubscription.deleteMany({
            where: {
              endpoint: target.endpoint
            }
          });
        }
      }
    }

    if (sent) {
      await prisma.reminderEvent.update({
        where: {
          id: event.id
        },
        data: {
          status: "SENT",
          sentAt: new Date()
        }
      });
    }
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
