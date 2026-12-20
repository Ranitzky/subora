const path = require("node:path");
const { test, expect, button, field, setup, add } = require("./fixtures");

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
  await field(page, "trial").check();
  await field(page, "trial_amount").fill("0,99");
  await expect(field(page, "trial_end")).toBeVisible();
  expect(await page.locator("dialog").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  await shot("edit");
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
