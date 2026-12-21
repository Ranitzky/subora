const { test, expect, button, field, setup } = require("./fixtures");

test("calendar navigation and immediate appearance settings", async ({ page }) => {
  await setup(page);
  const year = new Date().getUTCFullYear() + 1;
  await page.goto(`/calendar?month=${year}-01`);
  await page.getByLabel("Vorheriger Monat").click();
  await expect(page.locator("h2")).toHaveText(`Dezember ${year - 1}`);
  await page.getByLabel("Nächster Monat").click();
  await expect(page.locator("h2")).toHaveText(`Januar ${year}`);
  await page.getByLabel("Einstellungen").click();
  await page.getByText("Darstellung").click();
  await field(page, "language").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.keyboard.press("Escape");
  await expect(page.locator("#modal-heading")).toHaveText("Settings");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
});

test("custom categories follow rename and unassignment", async ({ page }) => {
  await setup(page);
  await page.goto("/?panel=category");
  await page.getByPlaceholder("Neuer Name").fill("Podcasts");
  await button(page, "Hinzufügen").click();
  await expect(page.getByLabel("Podcasts", { exact: true })).toBeVisible();
  await page.goto("/?edit=new");
  await field(page, "name").fill("Radio");
  await field(page, "amount").fill("9");
  await field(page, "category").selectOption("Podcasts");
  await button(page, "Speichern").click();
  await expect(page.locator(".legend")).toContainText("Podcasts");
  await page.goto("/?panel=category");
  const group = page.locator('form:has(input[aria-label="Podcasts"])');
  await group.locator('input[name="value"]').fill("Audio");
  await group.getByLabel("Speichern").click();
  await expect(page.getByLabel("Audio", { exact: true })).toBeVisible();
  page.once("dialog", async (d) => d.accept());
  await page.locator('form:has(input[aria-label="Audio"])').getByLabel("Löschen").click();
  await expect(page.locator(".legend")).toContainText("Ohne Zuordnung");
});

test("general settings preserve language and manual rates can be added and removed", async ({ page }) => {
  await setup(page);
  await page.goto("/?panel=general");
  const general = page.locator('form:has(input[value="general"])');
  await general.locator("[name=currency]").fill("GBP");
  await general.locator("[name=zone]").fill("Europe/London");
  await general.locator("[name=auto]").check();
  await button(general, "Speichern").click();
  await expect(page.getByRole("status")).toHaveText("Gespeichert");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(general.locator("[name=currency]")).toHaveValue("GBP");
  await expect(general.locator("[name=zone]")).toHaveValue("Europe/London");
  await expect(general.locator("[name=auto]")).toBeChecked();
  const manual = page.locator('form:has(input[value="rate"])');
  await manual.locator("[name=currency]").fill("USD");
  await manual.locator("[name=value]").fill("1,125");
  await button(manual, "Speichern").click();
  const rate = page.locator("dialog .bar").filter({ hasText: "USD" });
  await expect(rate).toContainText(/1[,.]125/);
  await manual.locator("[name=value]").fill("");
  await button(manual, "Speichern").click();
  await expect(rate).toHaveCount(0);
  await expect(page.locator("dialog")).toBeVisible();
  await expect(general.locator("[name=currency]")).toHaveValue("GBP");
});
