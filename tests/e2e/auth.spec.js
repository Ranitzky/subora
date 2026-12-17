const { test, expect, button, field, setup } = require("./fixtures");

test("password, logout, failed and successful login", async ({ page }) => {
  const password = "long-test-password";
  await setup(page, password);
  await page.goto("/?panel=settings");
  await button(page, "Abmelden").click();
  await expect(page.locator("h1")).toHaveText("Anmelden");
  await field(page, "password").fill("incorrect");
  await button(page, "Anmelden").click();
  await expect(page.locator("h1")).toHaveText("401");
  await page.goto("/subscriptions");
  await field(page, "password").fill(password);
  await button(page, "Anmelden").click();
  await expect(page.locator("h1")).toHaveText("Übersicht");
});

test("login toggle is controlled by the local UI", async ({ page }) => {
  await setup(page);
  await page.goto("/?panel=security");
  const password = "strong example passphrase";
  await field(page, "new").fill(password);
  await button(page, "Anmeldung aktivieren").click();
  await expect(page.getByText("Angemeldete Geräte")).toBeVisible();
  await field(page, "password").fill(password);
  page.once("dialog", async (d) => d.accept());
  await button(page, "Anmeldung deaktivieren").click();
  await expect(button(page, "Anmeldung aktivieren")).toBeVisible();
});
