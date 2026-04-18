import { describe, expect, it } from "vitest";

import { buildCalendarModel, buildDashboardSummary } from "@/lib/view-models";
import { exchangeRates, makeSubscription, settings, softwareCategory } from "@/tests/fixtures";

describe("dashboard and calendar view models", () => {
  it("aggregates recurring totals by category", () => {
    const dashboard = buildDashboardSummary(
      [
        makeSubscription({
          id: "sub-netflix",
          serviceName: "Netflix",
          amount: 19.99
        }),
        makeSubscription({
          id: "sub-figma",
          serviceName: "Figma",
          amount: 12,
          currencyCode: "USD",
          categoryId: softwareCategory.id,
          category: softwareCategory
        })
      ],
      settings,
      exchangeRates,
      "MONTH",
      new Date("2026-04-18T12:00:00.000Z")
    );

    expect(dashboard.rows).toHaveLength(2);
    expect(dashboard.categoryBreakdown).toHaveLength(2);
    expect(dashboard.totalSpend).toBeGreaterThan(30);
  });

  it("maps due occurrences into a month grid and selected-day detail", () => {
    const calendar = buildCalendarModel(
      [
        makeSubscription({
          id: "sub-netflix",
          firstBilledOn: new Date("2026-04-20T12:00:00.000Z")
        })
      ],
      settings,
      exchangeRates,
      new Date("2026-04-01T12:00:00.000Z"),
      new Date("2026-04-20T12:00:00.000Z"),
      new Date("2026-04-18T12:00:00.000Z")
    );

    expect(calendar.days).toHaveLength(35);
    expect(calendar.selectedEntries).toHaveLength(1);
    expect(calendar.selectedEntries[0]?.subscription.serviceName).toBe("Netflix");
  });
});
