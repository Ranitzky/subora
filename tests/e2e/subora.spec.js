const { test: base, expect } = require("@playwright/test");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

const test = base.extend({
  baseURL: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(path.dirname(process.env.SUBORA_BINARY), "data-"));
    const listener = createServer().listen(0, "127.0.0.1");
    await once(listener, "listening");
    const addr = "127.0.0.1:" + listener.address().port;
    await new Promise((resolve) => listener.close(resolve));
    const child = spawn(process.env.SUBORA_BINARY, [], {
      env: { ...process.env, SUBORA_ADDR: addr, SUBORA_DATA: dir, SUBORA_BACKUPS: "", TRUSTED_PROXIES: "" },
      stdio: ["ignore", "ignore", "inherit"],
    });
    try {
      await expect
        .poll(async () =>
          fetch("http://" + addr + "/healthz")
            .then((r) => r.status)
            .catch(() => 0),
        )
        .toBe(200);
      await use("http://" + addr);
    } finally {
      if (child.exitCode === null) {
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }
    }
  },
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.locator('[name="' + name + '"]').first();
async function setup(page, password) {
  await page.goto("/");
  if (password) await field(page, "password").fill(password);
  else await page.getByText("Ohne Anmeldung").click();
  await button(page, "Einrichtung abschließen").click();
  await expect(page.locator("h1")).toHaveText("Übersicht");
}
async function add(page, name = "Netflix") {
  await page.locator("header .new").click();
  await field(page, "name").fill(name);
  await field(page, "amount").fill("12,99");
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator(".row").first()).toBeVisible();
}
test("setup, subscription and responsive screens", async ({ page, browserName }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewportSize({ width: 320, height: 680 });
  await setup(page);
  await add(page);
  await expect(page.locator(".hero .total")).toContainText("12,99");
  for (const route of [
    "/",
    "/subscriptions",
    "/calendar",
    "/stats",
    "/?panel=settings",
    "/subscriptions?edit=new",
  ]) {
    await page.goto(route);
    await expect(page.locator("main")).toBeVisible();
    for (const width of [320, 375, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 860 });
      const overflow = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("dialog")].some(
          (el) => el.scrollWidth > el.clientWidth + 1,
        ),
      );
      expect(overflow, route + " @ " + width).toBe(false);
      if (process.env.SUBORA_SHOTS && browserName === "chromium" && [390, 1440].includes(width)) {
        await page.screenshot({
          path: path.join(process.env.SUBORA_SHOTS, route.replace(/\W/g, "_") + width + ".png"),
          animations: "disabled",
        });
      }
    }
  }
  expect(errors).toEqual([]);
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
test("search, price change, pause and reactivate", async ({ page }) => {
  await setup(page);
  await add(page);
  await page.goto("/subscriptions");
  await field(page, "q").fill("other");
  await expect(page.getByText("Keine Treffer")).toBeVisible();
  await field(page, "q").fill("net");
  await page.locator(".row").first().click();
  await field(page, "amount").fill("15");
  await button(page, "Speichern").click();
  await expect(page.locator(".row")).toContainText("15,00");
  await page.locator(".row").click();
  await button(page, "Pausieren").click();
  await expect(page.locator(".badge")).toHaveText("Pausiert");
  await page.locator(".row").click();
  await button(page, "Reaktivieren").click();
  await expect(page.locator(".row")).toContainText("Netflix");
  await expect(page.locator(".badge")).toHaveCount(0);
});
test("calendar navigation and immediate appearance settings", async ({ page }) => {
  await setup(page);
  await page.goto("/calendar?month=2026-01");
  await page.getByLabel("Vorheriger Monat").click();
  await expect(page.locator("h2")).toHaveText("Dezember 2025");
  await page.getByLabel("Nächster Monat").click();
  await expect(page.locator("h2")).toHaveText("Januar 2026");
  await page.getByLabel("Einstellungen").click();
  await page.getByText("Darstellung").click();
  await field(page, "language").selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.keyboard.press("Escape");
  await expect(page.locator("#modal-heading")).toHaveText("Settings");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
});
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

test("trial converts only on its first paid date and cancellation stops renewals", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  await field(page, "name").fill("Trial");
  await field(page, "trial").check();
  await field(page, "amount").fill("120");
  await field(page, "cycle").selectOption("1-year");
  await field(page, "anchor").fill("2040-01-31");
  await button(page, "Speichern").click();
  await expect(page.locator(".badge")).toHaveText("Testphase");
  await page.goto("/");
  await expect(page.locator(".hero .total")).toContainText("0,00");
  await page.goto("/calendar?month=2040-01");
  await page.locator(".day a").click();
  await page.getByText("Als gekündigt markieren").click();
  await field(page, "end").fill("2040-01-30");
  await button(page, "Kündigung bestätigen").click();
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/subscriptions");
  await expect(page.locator(".badge")).toHaveText("Gekündigt");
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
test("custom categories follow rename and unassignment", async ({ page }) => {
  await setup(page);
  await page.goto("/?panel=category");
  await page.getByPlaceholder("Neuer Name").fill("Podcasts");
  await button(page, "Hinzufügen").click();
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
test("dark theme and mobile settings fit on narrow viewports", async ({ page, browserName }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  const shot = async (label) => {
    if (process.env.SUBORA_SHOTS && browserName === "chromium")
      await page.screenshot({
        path: path.join(process.env.SUBORA_SHOTS, label + ".png"),
        animations: "disabled",
      });
  };
  await page.goto("/");
  await shot("setup");
  await setup(page);
  await shot("empty");
  await page.goto("/?panel=display");
  await field(page, "theme").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  for (const panel of ["general", "category", "method", "notifications", "security", "data", "about"]) {
    await page.goto("/?panel=" + panel);
    await expect(page.locator("dialog")).toBeVisible();
    expect(await page.locator("dialog").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  }
  await page.goto("/?edit=new");
  await shot("edit");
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

test("future price change, return to current price and correction", async ({ page }) => {
  await setup(page);
  await add(page);
  await page.goto("/subscriptions");
  const row = page.locator(".row").first();
  const history = page.locator("#price-history");
  const changes = history.locator(".bar");
  async function editPrice(value, from) {
    await row.click();
    await page.locator("#edit input[name=amount]").fill(value);
    await page.locator("#edit input[name=effective]").fill(from);
    await button(page, "Speichern").click();
    await expect(page.locator("dialog")).toHaveCount(0);
  }
  await editPrice("17,99", "2040-01-01");
  await editPrice("12,99", "2040-02-01");
  await row.click();
  await history.locator("summary").click();
  await expect(changes).toHaveCount(3);
  await expect(changes.nth(1)).toContainText("17,99");
  await expect(changes.last()).toContainText("12,99");
  await expect(changes.first().getByRole("button")).toHaveCount(0);
  page.once("dialog", async (d) => d.accept());
  await changes.last().getByRole("button").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await row.click();
  await history.locator("summary").click();
  await expect(changes).toHaveCount(2);
  await field(page, "amount").fill("11,00");
  await field(page, "effective").fill("2038-01-01");
  await field(page, "amount").fill("12,99");
  await expect(field(page, "effective")).toBeVisible();
  await button(page, "Speichern").click();
  await row.click();
  await history.locator("summary").click();
  await expect(changes).toHaveCount(2);
});

test("standalone screens are centred on desktop", async ({ page }) => {
  const centred = async (selector) => {
    const offset = await page.locator(selector).evaluate((node) => {
      const { left, right } = node.getBoundingClientRect();
      return Math.abs(left + right - document.documentElement.clientWidth);
    });
    expect(offset).toBeLessThan(2);
  };
  for (const width of [768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await centred(".setup");
  }
  await setup(page, "long test password");
  await page.goto("/?panel=data");
  await field(page, "csv").setInputFiles({
    name: "rows.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Name,Preis,Datum\nSample,3.54,2027-01-02\n"),
  });
  await button(page, "Vorschau").click();
  await centred(".import");
  await page.goto("/?panel=settings");
  await button(page, "Abmelden").click();
  await centred(".setup");
  await field(page, "password").fill("wrong");
  await button(page, "Anmelden").click();
  await expect(page.locator("h1")).toHaveText("401");
  await centred(".setup");
});
