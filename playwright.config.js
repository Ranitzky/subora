const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests/e2e",
  globalSetup: require.resolve("./tests/setup"),
  workers: 2,
  use: { locale: "de-DE", timezoneId: "Europe/Berlin", trace: "retain-on-failure" },
  projects: ["chromium", "webkit"].map((browserName) => ({ name: browserName, use: { browserName } })),
});
