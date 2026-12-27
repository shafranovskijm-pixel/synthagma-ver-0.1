import { timingSafeEqual } from "node:crypto";
import { parseMaxPayload } from "./support-intake.ts";
const maxPayload = 512 * 1024;
const secretFormat = /^[A-Za-z0-9_-]{32,256}$/;
const encoder = new TextEncoder();
const ack = (status: number) =>
  new Response(status === 200 ? "OK" : null, { status, headers: { "Cache-Control": "no-store" } });
export async function receiveMax(
  req: Request,
  secret: string | undefined,
  tokenSet: boolean,
  receive: (event: unknown) => Promise<unknown>,
) {
  if (req.method !== "POST") return ack(405);
  if (!secret || !secretFormat.test(secret) || !tokenSet) return ack(503);
  const given = req.headers.get("X-Max-Bot-Api-Secret") || "";
  if (
    !secretFormat.test(given) || given.length !== secret.length ||
    !timingSafeEqual(encoder.encode(given), encoder.encode(secret))
  ) return ack(403);
  if (!/^application\/json(?:$|;)/i.test(req.headers.get("Content-Type") || "")) return ack(415);
  if (Number(req.headers.get("Content-Length") || 0) > maxPayload) return ack(413);
  const reader = req.body?.getReader();
  if (!reader) return ack(400);
  let payload: unknown;
  try {
    let count = 0, raw = "";
    const text = new TextDecoder("utf-8", { fatal: true });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.byteLength;
      if (count > maxPayload) {
        await reader.cancel();
        return ack(413);
      }
      raw += text.decode(value, { stream: true });
    }
    payload = parseMaxPayload(raw + text.decode());
  } catch {
    return ack(400);
  }
  try {
    await receive(payload);
    return ack(200);
  } catch {
    return ack(503); // MAX retries; event references are durably deduplicated.
  }
}
