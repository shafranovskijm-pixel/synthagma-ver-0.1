interface Relay {
  service: string;
  origin: string;
  materialLink: (url: unknown, org: string, origin?: string) => URL | null;
  publicHostname: (hostname: string) => boolean;
  send: (payload: { to: string; subject: string; html: string }) => Promise<boolean>;
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export async function handleMaterialMail(req: Request, relay: Relay) {
  const result = (status: number) => Response.json({ ok: status === 200 }, {
    status, headers: { "Cache-Control": "no-store", "X-Sintagma-Course-Form-Revision": "20261227-v1" },
  });
  if (req.method !== "POST") return result(405);
  if (!relay.service || req.headers.get("authorization") !== "Bearer " + relay.service) return result(401);
  const input = await req.json().catch(() => null);
  if (!input || typeof input.email !== "string" || input.email.length > 254 ||
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(input.email) ||
    !relay.publicHostname(input.email.split("@")[1]) || /@(?:[\w.-]+\.)?example\.(org|net|com)$/i.test(input.email) ||
    typeof input.organization_id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(input.organization_id)) return result(400);
  const url = relay.materialLink(input.file_url, input.organization_id, relay.origin);
  if (!url) return result(400);
  const label = typeof input.file_label === "string" ? escapeHtml(input.file_label.slice(0, 200)) : "Открыть материал";
  const organization = typeof input.organization_name === "string" ? escapeHtml(input.organization_name.slice(0, 200)) : "Учебный центр";
  const html = "<h1>Материал к курсу</h1><p>" + organization + " подготовил для вас материал.</p><p>" + label +
    '</p><p><a rel="noopener noreferrer" href="' + escapeHtml(url.href) + '">Открыть материал</a> · ' + escapeHtml(url.hostname) + "</p>";
  try {
    return result(await relay.send({ to: input.email, subject: "Материал к курсу", html }) ? 200 : 502);
  } catch { return result(502); }
}
