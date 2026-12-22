import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 2,
  timeout: 20_000,
  use: { browserName: "chromium", locale: "de-CH" },
});
