import { describe, expect, it } from "vitest";

import { buildReminderPlans, getActiveReminderEvents, getReminderLeadDays, reminderFingerprint } from "@/lib/reminders";
import { makeReminder, makeSubscription } from "@/tests/fixtures";

describe("reminder planning", () => {
  it("maps reminder presets to lead days", () => {
    expect(getReminderLeadDays("NONE")).toBe(0);
    expect(getReminderLeadDays("DAY_1")).toBe(1);
    expect(getReminderLeadDays("DAY_3")).toBe(3);
    expect(getReminderLeadDays("WEEK_1")).toBe(7);
  });

  it("builds idempotent future reminder plans", () => {
    const subscription = makeSubscription({
      firstBilledOn: new Date("2026-04-20T12:00:00.000Z"),
      reminderLeadTime: "DAY_3"
    });

    const plans = buildReminderPlans(
      subscription,
      new Date("2026-04-01T12:00:00.000Z"),
      new Date("2026-05-31T12:00:00.000Z")
    );

    expect(plans).toHaveLength(2);
    expect(reminderFingerprint(subscription.id, plans[0].dueDate, plans[0].leadTime)).toBe(
      `${subscription.id}:2026-04-20T12:00:00.000Z:DAY_3`
    );
  });

  it("returns active in-app reminders whose notifyAt timestamp has passed", () => {
    const active = getActiveReminderEvents([makeReminder()], new Date("2026-04-18T12:00:00.000Z"));
    expect(active).toHaveLength(1);
  });
});
