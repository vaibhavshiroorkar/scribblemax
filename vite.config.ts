import { cloudflare } from "@cloudflare/vite-plugin";
import preact from "@preact/preset-vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [preact(), cloudflare()],
  // Listen on the LAN too, so phones on the same Wi-Fi can join `npm run dev`.
  server: { host: true },
  preview: { host: true },
});
