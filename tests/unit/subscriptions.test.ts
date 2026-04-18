import { describe, expect, it } from "vitest";

import { advanceBillingDate, getNextDueDate, getOccurrencesWithinRange, getNormalizedAmountForPeriod } from "@/lib/subscriptions";

describe("subscription recurrence helpers", () => {
  it("keeps month-end subscriptions on the next valid month-end", () => {
    const nextDue = getNextDueDate(
      new Date("2026-01-31T12:00:00.000Z"),
      "MONTHLY",
      new Date("2026-02-01T12:00:00.000Z")
    );

    expect(nextDue.toISOString()).toBe("2026-02-28T12:00:00.000Z");
  });

  it("advances quarterly dates by three months", () => {
    const advanced = advanceBillingDate(new Date("2026-01-31T12:00:00.000Z"), "QUARTERLY");
    expect(advanced.toISOString()).toBe("2026-04-30T12:00:00.000Z");
  });

  it("lists weekly occurrences inside a month window", () => {
    const dates = getOccurrencesWithinRange(
      new Date("2026-04-01T12:00:00.000Z"),
      "WEEKLY",
      new Date("2026-04-01T12:00:00.000Z"),
      new Date("2026-04-30T12:00:00.000Z")
    );

    expect(dates).toHaveLength(5);
    expect(dates.at(0)?.toISOString()).toBe("2026-04-01T12:00:00.000Z");
    expect(dates.at(-1)?.toISOString()).toBe("2026-04-29T12:00:00.000Z");
  });

  it("normalizes recurring costs for monthly and yearly reporting", () => {
    expect(getNormalizedAmountForPeriod(15, "YEARLY", "MONTH")).toBeCloseTo(1.25);
    expect(getNormalizedAmountForPeriod(15, "WEEKLY", "YEAR")).toBeCloseTo(780);
  });
});
