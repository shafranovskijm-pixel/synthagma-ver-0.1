import { supportRuntime } from "../_shared/support-runtime.ts";
import { receiveTick } from "../_shared/support-poll-handler.ts";

declare const EdgeRuntime: { waitUntil(task: Promise<void>): void };
Deno.serve((req) => receiveTick(
  req,
  [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), Deno.env.get("SUPABASE_ANON_KEY")],
  () => supportRuntime().run(),
  typeof EdgeRuntime === "undefined" ? undefined : EdgeRuntime,
));
