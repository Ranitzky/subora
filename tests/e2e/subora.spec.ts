import { expect, test } from "@playwright/test";

test("core screens render on desktop", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Your recurring spend, finally visible.")).toBeVisible();

  await page.goto("/subscriptions");
  await expect(page.getByRole("heading", { name: "Your active subscriptions" })).toBeVisible();

  await page.goto("/calendar");
  await expect(page.getByText("Browse upcoming billing dates in a full-month grid")).toBeVisible();

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Private workspace configuration" })).toBeVisible();
});

test("new subscription flow is reachable on mobile", async ({ page }) => {
  await page.goto("/subscriptions/new");
  await expect(page.getByText("Add a recurring payment")).toBeVisible();
  await expect(page.getByLabel("Service name")).toBeVisible();
});
