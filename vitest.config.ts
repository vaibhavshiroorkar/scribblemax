// Separate from vite.config.ts on purpose: unit tests cover pure modules and
// do not need the Cloudflare plugin or a workerd runtime.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/unit/**/*.test.ts"], environment: "node" },
});
