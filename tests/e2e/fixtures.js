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
  await button(page, "Weiter").click();
  if (password) {
    await field(page, "password").fill(password);
    await button(page, "Einrichtung abschließen").click();
  } else {
    await page.getByRole("link", { name: "Ohne Passwort fortfahren" }).click();
  }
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

module.exports = { test, expect, button, field, setup, add };
