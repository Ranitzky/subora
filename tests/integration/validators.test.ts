import { describe, expect, it } from "vitest";

import { objectFromFormData, settingsInputSchema, subscriptionInputSchema } from "@/lib/validators";

describe("form contract validation", () => {
  it("parses subscription form payloads into typed mutations", () => {
    const formData = new FormData();
    formData.set("serviceName", "Spotify");
    formData.set("planName", "Family");
    formData.set("amount", "16.99");
    formData.set("currencyCode", "eur");
    formData.set("billingCycle", "MONTHLY");
    formData.set("firstBilledOn", "2026-04-18");
    formData.set("categoryId", "cat-soft");
    formData.set("reminderLeadTime", "DAY_3");
    formData.set("isActive", "true");

    const parsed = subscriptionInputSchema.parse(objectFromFormData(formData));

    expect(parsed.currencyCode).toBe("EUR");
    expect(parsed.amount).toBe(16.99);
    expect(parsed.isActive).toBe(true);
    expect(parsed.firstBilledOn.toISOString()).toBe("2026-04-18T12:00:00.000Z");
  });

  it("parses settings form payloads", () => {
    const parsed = settingsInputSchema.parse({
      reportingCurrency: "usd",
      locale: "de-DE",
      timezone: "Europe/Berlin"
    });

    expect(parsed.reportingCurrency).toBe("USD");
    expect(parsed.timezone).toBe("Europe/Berlin");
  });
});
