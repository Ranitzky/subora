const { test, expect, button, field, setup } = require("./fixtures");

test("onboarding previews appearance and language before passwordless setup", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText("Subora einrichten");
  await expect(field(page, "password")).toHaveCount(0);
  await page.getByLabel("Farbschema").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Sprache").selectOption("en");
  await expect(page.locator("h1")).toHaveText("Set up Subora");
  await expect(page.getByLabel("Theme")).toHaveValue("dark");

  await button(page, "Next").click();
  await expect(page.locator("h1")).toHaveText("Set a password");
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByLabel("Language")).toHaveValue("en");
  await expect(page.getByLabel("Theme")).toHaveValue("dark");
  await button(page, "Next").click();
  await field(page, "password").fill("unfinished");
  const skip = page.getByRole("link", { name: "Continue without password" });
  await expect(skip).toBeVisible();
  await skip.press("Enter");

  await expect(page.locator("h1")).toHaveText("Overview");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("h1")).toHaveText("Overview");
});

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
