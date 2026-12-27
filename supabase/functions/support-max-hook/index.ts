import { receiveMax } from "../_shared/support-max-handler.ts";
import { supportRuntime } from "../_shared/support-runtime.ts";

Deno.serve((req) =>
  req.method === "OPTIONS"
    ? new Response(null, { status: 204, headers: { "x-sintagma-support-release": "20261227-s06-v1" } })
    :
  receiveMax(
    req,
    Deno.env.get("MAX_SUPPORT_WEBHOOK_SECRET"),
    !!Deno.env.get("MAX_SUPPORT_BOT_TOKEN")?.trim(),
    (event) => supportRuntime().max(event),
  )
);
