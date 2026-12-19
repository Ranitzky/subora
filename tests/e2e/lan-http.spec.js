const { test, expect, button } = require("./fixtures");

test.skip(({ browserName }) => browserName !== "chromium", "The local hostname mapping uses a Chromium flag");

// Use a non-loopback origin while keeping all traffic on the test machine.
test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP subora.test 127.0.0.1", "--no-proxy-server"] },
});

test("setup works over plain HTTP on a LAN hostname", async ({ page, baseURL }) => {
  await page.goto(baseURL.replace("127.0.0.1", "subora.test"));
  await button(page, "Weiter").click();

  const submitted = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/setup",
  );
  await page.getByRole("link", { name: "Ohne Passwort fortfahren" }).click();
  const response = await submitted;
  expect(response.status()).toBe(303);
  await expect(page.locator("h1")).toHaveText("Übersicht");
});
