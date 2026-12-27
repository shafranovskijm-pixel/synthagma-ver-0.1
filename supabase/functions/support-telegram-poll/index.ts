import { createHash } from "node:crypto";
import { supportRuntime } from "../_shared/support-runtime.ts";
import { receiveTick } from "../_shared/support-poll-handler.ts";

declare const EdgeRuntime: { waitUntil(task: Promise<void>): void };

// The existing minute job uses this project's published legacy anon key.
// It can only request a tick. The private DB lease still enforces one per minute.
const publicKeySha = "5beaae3537a38390decb1808c3e5967c968a5b16faba024e29fc5789e6ccc71d";
Deno.serve(async (req) => {
  const bearer = /^Bearer ([^\s,]+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const published = bearer && createHash("sha256").update(bearer).digest("hex") === publicKeySha
    ? bearer : undefined;
  const response = await receiveTick(
    req,
    [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), Deno.env.get("SUPABASE_ANON_KEY"), published],
    () => supportRuntime().run(),
    typeof EdgeRuntime === "undefined" ? undefined : EdgeRuntime,
  );
  response.headers.set("x-sintagma-support-release", "20261227-s06-v2");
  return response;
});
