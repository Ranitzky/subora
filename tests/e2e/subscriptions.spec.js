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
  await expect(field(page, "name")).toHaveAttribute("data-1p-ignore", "");
  await field(page, "name").fill("Trial");
  await field(page, "trial").check();
  await field(page, "amount").fill("120");
  await field(page, "cycle").selectOption("1-year");
  await field(page, "trial_end").fill("2040-01-31");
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

test("a completed free trial can be recorded when adding a subscription", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const [year, month] = (await field(page, "since").inputValue()).split("-").map(Number);
  const monthsAgo = (count) => new Date(Date.UTC(year, month - 1 - count, 1)).toISOString().slice(0, 10);

  await field(page, "name").fill("Cookidoo");
  await field(page, "amount").fill("60");
  await field(page, "since").fill(monthsAgo(6));
  await field(page, "trial").check();
  await field(page, "trial_every").fill("4");
  await expect(field(page, "trial_end")).toHaveValue(monthsAgo(2));
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0, { timeout: 2000 });

  await expect(page.locator(".row")).toContainText("Cookidoo");
  await expect(page.locator(".badge")).toHaveCount(0);
  await page.locator(".row").click();
  const history = page.locator("#payment-history");
  await expect(history.locator("summary")).toContainText("3 Zahlungen");
  await history.locator("summary").click();
  await expect(history.locator(".bar").first()).toContainText("60,00");
  await expect(history.locator(".bar").last()).toContainText(`01.${monthsAgo(2).slice(5, 7)}.${monthsAgo(2).slice(0, 4)}`);
});

test("an invalid regular price date shows an inline error", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  await field(page, "name").fill("Cookidoo");
  await field(page, "amount").fill("60");
  await field(page, "trial").check();
  const regularStart = field(page, "trial_end");
  const validDate = await regularStart.inputValue();
  await regularStart.fill(await field(page, "since").inputValue());
  await button(page, "Speichern").click();
  const error = page.locator("#trial-end-error");
  await expect(error).toBeInViewport({ timeout: 2000 });
  await expect(error).toHaveText("Wähle ein Datum nach dem Startdatum.");
  await expect(regularStart).toBeFocused();
  await regularStart.fill(validDate);
  await expect(error).toBeHidden();
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);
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
  await field(page, "amount").fill("12,99");
  await field(page, "effective").fill("");
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await row.click();
  await history.locator("summary").click();
  await expect(changes).toHaveCount(2);
});

test("discounted recurring trial switches to regular price after trial duration", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const since = await field(page, "since").inputValue();
  const [y, m, d] = since.split("-").map(Number);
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
  await expect(field(page, "trial_every")).toHaveValue("1");
  await expect(field(page, "trial_end")).toHaveValue(addMonths(1));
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
  const since = await field(page, "since").inputValue();
  const [y, m, d] = since.split("-").map(Number);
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

  await page.goto("/calendar?month=" + since.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("0,99");
  await page.goto("/calendar?month=" + addMonths(1).slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/calendar?month=" + addMonths(2).slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/calendar?month=" + regularStart.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("4,99");
});

test("start date errors stay visible with More details open, and older subscriptions can be saved", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const since = field(page, "since");
  const today = await since.inputValue();
  const year = Number(today.slice(0, 4));
  const details = page.locator("#edit details");
  const error = page.locator("#start-error");
  await field(page, "name").fill("PlayStation Plus");
  await field(page, "amount").fill("2,91");
  await details.locator("summary").click();
  await since.fill(`${year - 6}-01-01`);
  await button(page, "Speichern").click();
  await expect(since).toBeFocused();
  await expect(error).toBeInViewport();
  await expect(error).toContainText("Wähle ein Startdatum");
  await expect(details).toHaveAttribute("open", "");

  await since.fill(`${year - 2}-01-01`);
  await expect(error).toBeHidden();
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.locator(".row").click();
  await expect(since).toHaveValue(`${year - 2}-01-01`);
  await field(page, "amount").fill("3,99");
  await field(page, "effective").fill(today);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").click();
  const history = page.locator("#price-history");
  await history.locator("summary").click();
  await expect(history.locator(".bar")).toHaveCount(1);
  await expect(history.locator(".bar")).toContainText("3,99");
  await expect(history.locator(".bar button")).toBeVisible();
});

test("past start date previews next payment, lists payment history and caps calendar lookback", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const today = await field(page, "since").inputValue();
  const [y, m, d] = today.split("-").map(Number);
  const addMonths = (n) => {
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())))
      .toISOString()
      .slice(0, 10);
  };
  const fourMonthsAgo = addMonths(-4);
  const twoMonthsStart = new Date(Date.UTC(y, m - 1 - 2, 1)).toISOString().slice(0, 10);
  const beforeToday = Number(fourMonthsAgo.slice(8)) < d ? 5 : 4;

  await field(page, "name").fill("Netflix");
  await field(page, "amount").fill("12,99");
  await field(page, "since").fill(fourMonthsAgo);
  await expect(page.locator("#schedule-preview")).toContainText("Nächste Zahlung:");
  await expect(page.locator("#schedule-preview")).toContainText(`${beforeToday} bisherige Zahlungen`);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").first().click();
  const paymentHistory = page.locator("#payment-history");
  await expect(paymentHistory.locator("summary")).toContainText("5 Zahlungen");
  await expect(paymentHistory.locator("summary")).toContainText("64,95");
  await paymentHistory.locator("summary").click();
  await expect(paymentHistory.locator(".bar")).toHaveCount(5);

  // Retroactively pin current price from two months ago and lower initial price from start date.
  await page.locator("#edit input[name=amount]").fill("12,99");
  await page.locator("#edit input[name=effective]").fill(twoMonthsStart);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").first().click();
  await page.locator("#edit input[name=amount]").fill("9,99");
  await page.locator("#edit input[name=effective]").fill(fourMonthsAgo);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").first().click();
  await expect(page.locator("#payment-history summary")).toContainText("58,95");

  // No "estimated" disclaimer on overview or statistics.
  await page.goto("/");
  await expect(page.getByText("geschätzte")).toHaveCount(0);
  await page.goto("/stats");
  await expect(page.getByText("geschätzte")).toHaveCount(0);

  // Calendar stops at the 12-month lookback boundary.
  const earliestMonth = new Date(Date.UTC(y, m - 1 - 11, 1)).toISOString().slice(0, 7);
  await page.goto("/calendar?month=2020-01");
  await expect(page.getByRole("button", { name: "Vorheriger Monat" })).toBeDisabled();
  await page.goto("/calendar?month=" + earliestMonth);
  await expect(page.getByRole("button", { name: "Vorheriger Monat" })).toBeDisabled();
});

test("skipping a month and discounted retention period update schedule, totals and calendar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const today = await field(page, "since").inputValue();
  const [ty, tm, td] = today.split("-").map(Number);
  const shiftMonths = (iso, n) => {
    const [y, m, d] = iso.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())))
      .toISOString()
      .slice(0, 10);
  };
  const started = new Date(Date.UTC(ty, tm - 1, td - 15)).toISOString().slice(0, 10);
  const nextBilling = shiftMonths(started, 1);
  const followingBilling = shiftMonths(started, 2);

  // 1) Humble Choice: started last month; skip next billing month without cancelling.
  await field(page, "name").fill("Humble Choice");
  await field(page, "amount").fill("9,99");
  await field(page, "since").fill(started);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").click();
  await page.locator("#periods summary").click();
  await expect(field(page, "period_from")).toHaveValue(nextBilling);
  await expect(field(page, "period_until")).toHaveValue(followingBilling);
  await button(page, "Zeitraum hinzufügen").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.goto("/calendar?month=" + nextBilling.slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
  await page.goto("/calendar?month=" + followingBilling.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("Humble Choice");

  // Removing the free period restores the regular schedule.
  await page.goto("/subscriptions");
  await page.locator(".row").click();
  await expect(page.locator("#active-periods .bar")).toHaveCount(1);
  page.once("dialog", async (dlg) => dlg.accept());
  await page.locator("#active-periods button").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await page.goto("/calendar?month=" + nextBilling.slice(0, 7));
  await expect(page.locator(".day a")).toContainText("Humble Choice");

  // 2) Discounted month starting today shows Rabattiert badge, discounted total and keeps regular price.
  await page.goto("/subscriptions");
  await page.locator(".row").click();
  await page.locator("#periods summary").click();
  await field(page, "period_amount").fill("4,99");
  await expect(field(page, "period_mode")).toBeVisible();
  await field(page, "period_from").fill(today);
  await expect(field(page, "period_until")).toHaveValue(shiftMonths(today, 1));
  await button(page, "Zeitraum hinzufügen").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await expect(page.locator(".badge")).toHaveText("Rabattiert");
  await page.goto("/");
  await expect(page.locator(".hero .total")).toContainText("4,99");
  await page.goto("/subscriptions");
  await page.locator(".row").click();
  await expect(field(page, "amount")).toHaveValue("9,99");
  page.once("dialog", async (dlg) => dlg.accept());
  await page.locator("#active-periods button").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  // 3) Free period starting today shows Kostenlos badge, 0,00 total, inline date validation and fits on 320px.
  await page.locator(".row").click();
  await page.locator("#periods summary").click();
  await field(page, "period_from").fill(today);
  await field(page, "period_until").fill(today);
  await button(page, "Zeitraum hinzufügen").click();
  await expect(page.locator("#period-until-error")).toHaveText("Wähle ein Datum nach dem Startdatum.");
  await field(page, "period_until").fill(shiftMonths(today, 1));
  await expect(page.locator("#period-until-error")).toBeHidden();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.locator("dialog").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  }
  await button(page, "Zeitraum hinzufügen").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator(".badge")).toHaveText("Kostenlos");
  await page.goto("/");
  await expect(page.locator(".hero .total")).toContainText("0,00");

  // 4) Cancelling at end of the free month preserves period visibility without future payments.
  await page.goto("/subscriptions");
  await page.locator(".row").click();
  await page.getByText("Als gekündigt markieren").click();
  const lastDay = new Date(Date.parse(shiftMonths(today, 1) + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  await field(page, "end").fill(lastDay);
  await button(page, "Kündigung bestätigen").click();
  await expect(page.locator(".badge")).toHaveText("Gekündigt");
  await page.locator(".row").click();
  await expect(page.locator("#active-periods .bar")).toHaveCount(1);
  await expect(page.locator("h3")).toContainText("Kostenlos");
  await page.goto("/calendar?month=" + shiftMonths(today, 1).slice(0, 7));
  await expect(page.locator(".day a")).toHaveCount(0);
});

test("cancellation end date prefills end of prepaid yearly period and preserves saved value", async ({ page }) => {
  await setup(page);
  await page.goto("/subscriptions?edit=new");
  const today = await field(page, "since").inputValue();
  const shiftMonths = (iso, n) => {
    const [y, m, d] = iso.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate())))
      .toISOString()
      .slice(0, 10);
  };
  const started = shiftMonths(today, -6);
  const nextRenewal = shiftMonths(started, 12);
  const expectedEnd = new Date(Date.parse(nextRenewal + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);

  await field(page, "name").fill("Not Boring");
  await field(page, "amount").fill("34,99");
  await field(page, "cycle").selectOption("1-year");
  await field(page, "since").fill(started);
  await button(page, "Speichern").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").click();
  await page.getByText("Als gekündigt markieren").click();
  await expect(field(page, "end")).toHaveValue(expectedEnd);
  await button(page, "Kündigung bestätigen").click();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator(".badge")).toHaveText("Gekündigt");

  const customEnd = new Date(Date.parse(expectedEnd + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  await page.locator(".row").click();
  await page.getByText("Als gekündigt markieren").click();
  await expect(field(page, "end")).toHaveValue(expectedEnd);
  await field(page, "end").fill(customEnd);
  await button(page, "Kündigung bestätigen").click();
  await expect(page.locator("dialog")).toHaveCount(0);

  await page.locator(".row").click();
  await page.getByText("Als gekündigt markieren").click();
  await expect(field(page, "end")).toHaveValue(customEnd);
});
