const { test, expect, button, field, setup, add } = require("./fixtures");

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
  await expect(page.locator("dialog")).toHaveCount(0);
  await row.click();
  await history.locator("summary").click();
  await expect(changes).toHaveCount(2);
});

test("discounted recurring trial switches to regular price after trial duration", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const anchor = await field(page, "anchor").inputValue();
  const [y, m, d] = anchor.split("-").map(Number);
  const addMonths = (n) => {
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())))
      .toISOString()
      .slice(0, 10);
  };
  const regularStart = addMonths(3);

  await field(page, "name").fill("Audible");
  await field(page, "amount").fill("4,99");
  await field(page, "trial").check();
  await field(page, "trial_amount").fill("0,99");
  await field(page, "trial_every").fill("3");
  await expect(field(page, "trial_end")).toHaveValue(regularStart);
  await button(page, "Speichern").click();

  await expect(page.locator(".badge")).toHaveText("Testphase");
  await expect(page.locator(".row")).toContainText("0,99");

  await page.goto("/");
  await expect(page.locator(".hero .total")).toContainText("0,99");
  await expect(page.locator(".hero .subtle")).toContainText("1 Abo in Testphase");

  await page.goto("/calendar?month=" + addMonths(1).slice(0, 7));
  await expect(page.locator(".day a")).toContainText("0,99");
  await page.goto("/calendar?month=" + addMonths(2).slice(0, 7));
  await expect(page.locator(".day a")).toContainText("0,99");
  await page.goto("/calendar?month=" + regularStart.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("4,99");

  await page.goto("/subscriptions");
  await page.locator(".row").click();
  await expect(field(page, "amount")).toHaveValue("4,99");
  await expect(field(page, "trial_amount")).toHaveValue("0,99");
  await expect(field(page, "trial_end")).toHaveValue(regularStart);
  await page.locator("#price-history summary").click();
  await expect(page.locator("#price-history .bar")).toHaveCount(2);
  await expect(page.locator("#price-history .bar").first()).toContainText("0,99");
  await expect(page.locator("#price-history .bar").last()).toContainText("4,99");
});

test("one-time discounted trial bills once and converts on regular start date", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const anchor = await field(page, "anchor").inputValue();
  const [y, m, d] = anchor.split("-").map(Number);
  const addMonths = (n) => {
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())))
      .toISOString()
      .slice(0, 10);
  };
  const regularStart = addMonths(3);

  await field(page, "name").fill("Spotify");
  await field(page, "amount").fill("4,99");
  await field(page, "trial").check();
  await field(page, "trial_amount").fill("0,99");
  await field(page, "trial_mode").selectOption("once");
  await field(page, "trial_every").fill("3");
  await expect(field(page, "trial_end")).toHaveValue(regularStart);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.goto("/");
  await expect(page.locator(".hero .total")).toContainText("0,33");

  await page.goto("/calendar?month=" + anchor.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("0,99");
  await page.goto("/calendar?month=" + addMonths(1).slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/calendar?month=" + addMonths(2).slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/calendar?month=" + regularStart.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("4,99");
});
