// Secrets set with `wrangler secret put`. They are not in wrangler.jsonc, so
// `wrangler types` does not know them; this declaration merges into Env.
// Both are optional: without them, voice chat uses direct connections only.
interface Env {
  /** Cloudflare Realtime TURN key ID ("TURN Token ID" in the dashboard). */
  TURN_KEY_ID?: string;
  /** The API token shown once when the TURN key is created. */
  TURN_KEY_API_TOKEN?: string;
}
