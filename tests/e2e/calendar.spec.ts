import { expect, test } from "@playwright/test";

test.describe("calendar month navigation", () => {
  test("renders the requested month from the month query param", async ({ page }) => {
    await page.goto("/calendar?month=2026-01");

    await expect(page).toHaveURL(/\/calendar\?month=2026-01$/);
    await expect(page.getByRole("heading", { level: 1, name: "Januar 2026" })).toBeVisible();
  });

  test("moves one month at a time when navigating backward and forward", async ({ page }) => {
    await page.goto("/calendar?month=2026-01");

    const heading = page.getByRole("heading", { level: 1 });

    await expect(heading).toHaveText("Januar 2026");

    await page.getByRole("link", { name: "Previous month" }).click();
    await expect(page).toHaveURL(/\/calendar\?month=2025-12$/);
    await expect(heading).toHaveText("Dezember 2025");

    await page.getByRole("link", { name: "Previous month" }).click();
    await expect(page).toHaveURL(/\/calendar\?month=2025-11$/);
    await expect(heading).toHaveText("November 2025");

    await page.getByRole("link", { name: "Next month" }).click();
    await expect(page).toHaveURL(/\/calendar\?month=2025-12$/);
    await expect(heading).toHaveText("Dezember 2025");
  });
});
