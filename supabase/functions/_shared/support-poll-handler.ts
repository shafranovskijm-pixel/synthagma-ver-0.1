import { timingSafeEqual } from "node:crypto";

type Run = () => Promise<{ alerts: number }>;
type Background = { waitUntil(task: Promise<void>): void };
const release = { "x-sintagma-support-release": "20261227-s06-v1", "cache-control": "no-store" };

// Keep the existing pg_net bearer. An anon key is public, not a grant to read support.
// The request cannot control the cursor, topic, recipient, reply or schedule and gets no data.
export async function receiveTick(req: Request, keys: (string | undefined)[], run: Run, bg?: Background) {
  const ack = (status: number) => new Response(null, { status, headers: release });
  if (req.method === "OPTIONS") return ack(204);
  if (req.method !== "POST") return ack(405);
  const encoder = new TextEncoder();
  const bearer = encoder.encode(req.headers.get("authorization") ?? "");
  const valid = keys.some((key) => {
    if (!key) return false;
    const expected = encoder.encode("Bearer " + key);
    return bearer.length === expected.length && timingSafeEqual(bearer, expected);
  });
  if (!valid) return ack(401);
  const work = async () => {
    const result = await run();
    if (result.alerts) console.warn("support_delivery_needs_attention");
  };
  // The HTTP client has a 5s timeout. Keep the existing minute tick and a single DB lease.
  if (bg?.waitUntil) {
    bg.waitUntil(work().catch(() => console.error("support_relay_pending")));
    return ack(202);
  }
  try {
    await work();
    return ack(204);
  } catch {
    console.error("support_relay_pending");
    return ack(503);
  }
}
