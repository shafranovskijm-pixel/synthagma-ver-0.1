// Send an access link only to the authorized learner's stored address.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { billingHoldResponse } from "../_shared/billing-access.ts";
import { authorizeTarget, CredentialsError } from "../_shared/student-credentials.ts";
import { withLearnerSupport } from "../_shared/learner-mail.ts";
import { PLATFORM_CONTACTS } from "../_shared/platform-support-contacts.ts";
import { sendPlatformEmail } from "../_shared/smtp-sender.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "X-Sintagma-Function-Revision",
  "X-Sintagma-Function-Revision": "learner-link-20261222-1",
  "Cache-Control": "no-store",
};
const uuid = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const json = (body: object, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const fail = (status: number, code: string, error: string) => json({ code, error }, status);
const unavailable = () => fail(503, "check_failed", "Не удалось подтвердить доступ или подготовить ссылку. Попробуйте через минуту.");
const unknownDelivery = () => fail(502, "delivery_unknown", "Доставка не подтверждена. Проверьте почту ученика перед повторной отправкой.");
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return fail(405, "method", "Используйте POST");
  try {
    const authorization = req.headers.get("authorization");
    if (!authorization) return fail(401, "unauthorized", "Войдите в систему.");
    const url = Deno.env.get("SUPABASE_URL")!;
    const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } }, auth: { persistSession: false },
    });
    const { data: { user }, error } = await auth.auth.getUser();
    if (error || !user) return fail(401, "unauthorized", "Войдите в систему повторно.");
    const billingDenied = await billingHoldResponse(auth, user.id, corsHeaders);
    if (billingDenied) return billingDenied;
    const body = await req.json().catch(() => null);
    // Older tabs supplied only user_id. Never accept a caller-provided destination.
    if (!uuid(body?.user_id) || (body.organization_id !== undefined && !uuid(body.organization_id))
      || (body.request_id !== undefined && !uuid(body.request_id))) {
      return fail(400, "invalid_request", "Проверьте данные ученика.");
    }
    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const user_id = body.user_id.toLowerCase();
    const { profile, orgId: organization_id } = await authorizeTarget(
      db, user.id, user_id, body.organization_id?.toLowerCase(), new Date(), true,
    );
    const held = await billingHoldResponse(db, user_id, corsHeaders);
    if (held) return held;
    const to = typeof profile.email === "string" ? profile.email.trim() : "";
    if (to.length > 254 || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i.test(to) || /\.(?:local|invalid|test|example)$/i.test(to)) {
      return fail(400, "no_email", "Укажите действующий email в карточке ученика.");
    }

    // Exact replay protection survives lost responses. The rolling lock covers
    // different clicks, tabs and legacy clients. Only one writer can renew it.
    const scope = `learner-link:v1:${organization_id}:${user_id}`;
    const claim = async (key: string) => {
      const result = await db.rpc("claim_notification_dedup", { _key: key });
      if (result.error || typeof result.data !== "boolean") throw new Error("claim_failed");
      return result.data;
    };
    if (body.request_id && !await claim(scope + ":request:" + body.request_id.toLowerCase())) {
      return fail(409, "already_requested", "Эта отправка уже запрашивалась. Проверьте почту ученика.");
    }
    const lock = scope + ":cooldown";
    if (!await claim(lock)) {
      const now = Date.now();
      const renewed = await db.from("notification_dedup_log").update({ created_at: new Date(now).toISOString() })
        .eq("key", lock).lte("created_at", new Date(now - 60_000).toISOString()).select("key");
      if (renewed.error || !Array.isArray(renewed.data)) return unavailable();
      if (renewed.data.length !== 1) return fail(429, "recently_requested", "Отправку уже запросили. Проверьте почту ученика или подождите минуту.");
    }
    const existing = await db.from("student_login_tokens").select("token")
      .eq("user_id", user_id).eq("organization_id", organization_id).is("revoked_at", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing.error) return unavailable();
    let token = existing.data?.token;
    if (!existing.data) {
      const created = await db.from("student_login_tokens").insert({ user_id, organization_id, created_by: user.id })
        .select("token").single();
      if (created.error) return unavailable();
      token = created.data?.token;
    }
    if (!uuid(token)) return unavailable();
    const autoUrl = `${PLATFORM_CONTACTS.website}/auto-login?token=${encodeURIComponent(token)}`;
    const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;background:#f5f5f5;">
  <div style="max-width:600px;margin:0 auto;padding:40px 20px;">
    <div style="background:white;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px rgba(0,0,0,0.1);">
      <div style="background:linear-gradient(135deg,#14b8a6 0%,#06b6d4 100%);color:white;padding:30px;text-align:center;">
        <h1 style="margin:0;font-size:24px;">Ссылка для входа</h1>
      </div>
      <div style="padding:30px;color:#333;">
        <p>Здравствуйте${profile.full_name ? `, ${escapeHtml(profile.full_name)}` : ""}!</p>
        <p>Для входа в кабинет ученика нажмите на кнопку ниже. Ссылка работает без ввода логина и пароля.</p>
        <div style="text-align:center;margin:30px 0;">
          <a href="${autoUrl}" style="display:inline-block;background:linear-gradient(135deg,#14b8a6,#06b6d4);color:white;text-decoration:none;padding:14px 32px;border-radius:8px;font-weight:600;">Войти в систему</a>
        </div>
        <p style="color:#9ca3af;font-size:12px;">Если кнопка не работает, скопируйте ссылку в браузер:<br>
          <a href="${autoUrl}" style="color:#14b8a6;word-break:break-all;">${autoUrl}</a>
        </p>
        <p>Если у вас уже есть логин и пароль, можно <a href="${PLATFORM_CONTACTS.website}/login">войти вручную</a>.</p>
        <p>Не пересылайте это письмо. Ссылка открывает ваш личный кабинет.</p>
      </div>
    </div>
  </div>
</body></html>`;

    try {
      const result = await sendPlatformEmail(withLearnerSupport({ to, subject: "Ваша ссылка для входа", html }));
      if (!result.ok) return unknownDelivery();
    } catch { return unknownDelivery(); }
    return json({ ok: true, user_id, organization_id });
  } catch (error) {
    if (error instanceof CredentialsError && error.status < 500) {
      return fail(403, "forbidden", "Проверьте права на управление учениками и доступность ученика в вашем центре.");
    }
    return unavailable();
  }
});
