const { test, expect, button, field, setup } = require("./fixtures");

test("CSV import preview skips duplicates and errors", async ({ page }) => {
  await setup(page);
  await page.goto("/?panel=data");
  await field(page, "csv").setInputFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name;Preis;Datum\nDemo;3,75;2027-01-03\nDemo;3,75;2027-01-03\nOther;3,00;invalid\n"),
  });
  await button(page, "Vorschau").click();
  await expect(page.locator(".badge")).toHaveText(["Bereit", "Duplikat", "Ungültig"]);
  await page.getByText("Gültige Zeilen importieren").click();
  await expect(page.locator(".row")).toHaveCount(1);
  await expect(page.locator(".row")).toContainText("Demo");
});

test("custom interval, reminders, local icon and encrypted backup round trip", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  await field(page, "name").fill("Cloud Drive");
  await field(page, "amount").fill("8,99");
  await field(page, "cycle").selectOption("custom");
  await field(page, "every").fill("4");
  await field(page, "unit").selectOption("week");
  await page.getByText("Weitere Angaben").click();
  await field(page, "reminder").fill("7,3,1");
  await field(page, "icon").setInputFiles("web/static/icon-192.png");
  await button(page, "Speichern").click();
  await expect(page.locator(".row")).toContainText("Alle 4 Wochen");
  const expectIcon = async () =>
    expect
      .poll(() =>
        page
          .locator(".row img")
          .first()
          .evaluate((img) => img.naturalWidth),
      )
      .toBe(192);
  await expectIcon();
  await page.goto("/?panel=data");
  const password = "backup-passphrase";
  await page.locator('form[action="/backup"] input[name="pass"]').fill(password);
  const download = page.waitForEvent("download");
  await button(page, "Backup herunterladen").click();
  const file = await (await download).path();
  await page.goto("/subscriptions");
  await page.locator(".row").click();
  page.once("dialog", async (d) => d.accept());
  await button(page, "Löschen").click();
  await expect(page.locator(".empty")).toBeVisible();
  await page.goto("/?panel=data");
  await field(page, "archive").setInputFiles(file);
  await page.locator('form[action="/restore"] input[name="pass"]').fill(password);
  await field(page, "confirm").check();
  await button(page, "Wiederherstellen").click();
  await expect(page.locator(".row").first()).toContainText("Cloud Drive");
  await expectIcon();
});
