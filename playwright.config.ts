// Browser tests on emulated phones: WebKit is the engine Safari uses on iOS,
// Chromium is the one in Chrome on Android. The server is the built Worker
// running in workerd through `vite preview`, so build first (npm run build).
import { defineConfig, devices } from "@playwright/test";

const PORT = 4174;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "iPhone (WebKit)", use: { ...devices["iPhone 13"] } },
    {
      name: "Android (Chromium)",
      use: {
        ...devices["Pixel 7"],
        // A fake microphone (a beeping tone) and no permission prompt, so the
        // voice chat test can run headless.
        launchOptions: {
          args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
        },
      },
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
