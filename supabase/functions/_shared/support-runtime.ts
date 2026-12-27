import { createClient } from "@supabase/supabase-js";
import { makeGateway } from "./support-delivery.ts";
import { maxTransport } from "./support-max-transport.ts";
import { connectRelay, relay } from "./support-relay.ts";

const maxRequest = maxTransport();

export function supportRuntime() {
  const deadline = Date.now() + 50_000;
  const env = (key: string) => Deno.env.get(key)?.trim() || "";
  const room = env("TELEGRAM_SUPPORT_CHAT_ID"), telegram = env("TELEGRAM_BOT_TOKEN");
  const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const step = connectRelay(room, (name, params) => {
    // Reserve time to persist the cursor and surrender the lease, even with a slow provider.
    const reserve = params.action === "release" ? 0 : params.action === "checkpoint" ? 2500 : 5000;
    const ms = Math.min(3200, deadline - reserve - Date.now());
    if (ms < 1) throw Error("support_timeout");
    if (params.action === "release") {
      Object.assign(params.payload as Record<string, unknown>, {
        max_token_set: !!env("MAX_SUPPORT_BOT_TOKEN"),
        max_hook_set: /^[A-Za-z0-9_-]{32,256}$/.test(Deno.env.get("MAX_SUPPORT_WEBHOOK_SECRET") ?? ""),
      });
    }
    return supabase.rpc(name, params).abortSignal(AbortSignal.timeout(ms));
  });
  const gateway = makeGateway({ room, telegram, max: env("MAX_SUPPORT_BOT_TOKEN"), deadline: deadline - 7000 }, fetch, maxRequest);
  return relay(room, step, gateway);
}
