import { isStudentAssignmentQuotaError, studentAssignmentQuotaFailure } from '../_shared/course-quota-error.ts';
// Edge function: landing-self-enroll
// Анонимная функция для самозаписи учеников через форму на лендинге курса.
// Доступна без JWT, потому что лендинги публичные.
// Создаёт пользователя, профиль, роль student, зачисление и (опц.) шлёт пароль.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { organizationBillingHoldResponse } from '../_shared/billing-access.ts';
import { checkRateLimit, rateLimitResponse } from "../_shared/rate-limiter.ts";
import { claimStudentCapacity, confirmStudentCapacityClaim } from "../_shared/student-capacity-claim.ts";
import {
  formatTelegramUtm,
  telegramHtmlValue,
} from "../_shared/telegram-html.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Expose-Headers": "X-Sintagma-Function-Revision",
  "X-Sintagma-Function-Revision": "uc-group-facts-registration-20261019-v1",
  "X-Sintagma-Course-Form-Revision": "20261227-v1",
  "Cache-Control": "no-store",
};

interface Payload {
  course_id: string;
  full_name: string;
  email: string;
  phone?: string;
  extra?: Record<string, string>;
  consent: boolean;
  source?: string | null;
  utm?: Record<string, string>;
  landing_referrer?: string | null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function generatePassword(): string {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let pwd = "";
  for (let i = 0; i < 10; i++) pwd += chars.charAt(Math.floor(Math.random() * chars.length));
  return pwd;
}

async function generateLogin(admin: any): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const num = Math.floor(10000 + Math.random() * 90000);
    const login = `student_${num}`;
    const { data: existing } = await admin.from("profiles").select("id").eq("login", login).maybeSingle();
    if (!existing) return login;
  }
  return `student_${Date.now()}`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // ── Rate limit: 5 попыток / минуту с одного IP ─────────────
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = checkRateLimit(`self-enroll:${ip}`, { maxRequests: 5, windowSeconds: 60 });
  if (!rl.allowed) return rateLimitResponse(rl, corsHeaders);

  try {
    const body = await req.json() as Payload;

    // ── Валидация ──────────────────────────────────────────────
    if (!body?.course_id || typeof body.course_id !== "string") return json({ error: "course_id required" }, 400);
    if (typeof body?.full_name !== "string" || body.full_name.trim().length < 2) return json({ error: "full_name required" }, 400);
    if (body.full_name.length > 255) return json({ error: "full_name too long" }, 400);

    const emailRegex = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
    if (typeof body?.email !== "string" || !emailRegex.test(body.email) || /\.(local|invalid|localhost)$/i.test(body.email)) return json({ error: "Valid email required" }, 400);
    if (body.email.length > 255) return json({ error: "email too long" }, 400);

    if (body?.consent !== true) return json({ error: "Согласие на обработку персональных данных обязательно" }, 400);
    if (body.phone != null && (typeof body.phone !== "string" || body.phone.length > 80 || body.phone.replace(/\D/g, "").length < 7)) return json({ error: "Invalid phone" }, 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    // ── Проверяем курс ─────────────────────────────────────────
    const { data: course } = await admin
      .from("courses")
      .select("id, organization_id, is_published, landing_content, default_access_days")
      .eq("id", body.course_id)
      .maybeSingle();

    if (!course || !course.is_published) return json({ error: "Курс не найден или не опубликован" }, 404);
    const organizationDenied=await organizationBillingHoldResponse(admin,course.organization_id,corsHeaders);
    if(organizationDenied)return organizationDenied;

    const enrollmentCfg = (course.landing_content as any)?.enrollment ?? {};
    const mode = enrollmentCfg.mode ?? "request";
    if (mode !== "instant") {
      return json({ error: "Самозачисление для этого курса не включено" }, 403);
    }
    const form: Record<string, unknown> = { ...(body.extra ?? {}), email: body.email,
      full_name: body.full_name, name: body.full_name, phone: body.phone };
    for (const field of Array.isArray(enrollmentCfg.fields) ? enrollmentCfg.fields : []) {
      if (!field || typeof field.key !== "string") return json({ error: "Invalid field" }, 400);
      const v = Object.hasOwn(form, field.key) ? form[field.key] : undefined;
      if (field.required && (typeof v !== "string" || !v.trim())) return json({ error: "Missing required field" }, 400);
      // These reserved attributes have already been validated by the instant
      // endpoint, independently of any old choice of widget in the editor.
      if (["name", "full_name", "email", "phone"].includes(field.key)) continue;
      if (v == null || v === "") continue;
      if (typeof v !== "string" || v.length > 255 || (field.type === "select" && (!Array.isArray(field.options) || !field.options.includes(v)))
        || (field.type === "checkbox" && v !== "true") || (field.type === "email" && !emailRegex.test(v))
        || (field.type === "phone" && v.replace(/\D/g, "").length < 7)
        || (field.type === "inn" && ![10,12].includes(v.replace(/\D/g, "").length))) return json({ error: "Invalid form field" }, 400);
    }
    const studentGroupId: string | null = enrollmentCfg.student_group_id ?? null;
    const sendEmail: boolean = enrollmentCfg.send_credentials_email !== false;

    // ── Организация (метаданные для уведомлений/писем) ─────────
    const { data: orgData } = await admin
      .from("organizations")
      .select("name, telegram_notify_enabled, telegram_notify_chat_id")
      .eq("id", course.organization_id)
      .maybeSingle();

    // ── Existing profile in same org → idempotent, no new slot ──
    const normalizedEmail = body.email.trim().toLowerCase();
    const findProfile = () => admin
      .from("profiles")
      .select("user_id, organization_id, archived_at")
      .ilike("email", normalizedEmail.replace(/[%_]/g, "\\$&"))
      .eq("organization_id", course.organization_id)
      .maybeSingle();
    const { data: existingProfile, error: profileError } = await findProfile();
    if (profileError) return json({ error: "profile_unconfirmed", recovery_required: true }, 503);

    // An email entered by a visitor cannot authorize a change to an existing account.
    let userId: string;
    let createdNew = false;
    let login = "";
    let password = "";

    if (existingProfile) {
      const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      const auth = jwt ? await admin.auth.getUser(jwt) : null;
      if (!auth || auth.error || !auth.data.user || auth.data.user.id !== existingProfile.user_id) {
        return json({ code: "SIGN_IN_REQUIRED", error: "Войдите как ученик, чтобы продолжить." }, 401);
      }
      const role = await admin.from("user_roles").select("role").eq("user_id", existingProfile.user_id).eq("role", "student").maybeSingle();
      if (role.error || role.data?.role !== "student" || existingProfile.archived_at || existingProfile.organization_id !== course.organization_id)
        return json({ error: "Запись недоступна. Обратитесь в учебный центр." }, 403);
      userId = existingProfile.user_id;
    } else {
      // The email column has no unique constraint. Reserve once per centre before
      // creating any Auth identity. Never persist the contact in the claim key.
      const day = new Date().toISOString().slice(0, 10);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(course.organization_id + ":" + normalizedEmail));
      const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
      const reservation = await admin.rpc("claim_notification_dedup", { _key: "landing-profile:v1:" + day + ":" + fingerprint });
      if (reservation.error || reservation.data !== true) return json({ error: "registration_unconfirmed", recovery_required: true }, 409);
      const second = await findProfile();
      if (second.error || second.data) return json({ error: "registration_unconfirmed", recovery_required: true }, 409);
      // Creating a personal file never consumes a monthly assignment slot.

      // Create auth-user
      login = await generateLogin(admin);
      password = generatePassword();
      const authEmail = `${login}@student.local`;

      const { data: authData, error: authErr } = await admin.auth.admin.createUser({
        email: authEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: body.full_name },
      });
      if (authErr || !authData.user) {
        return json({ error: "Не удалось создать пользователя: " + (authErr?.message ?? "unknown") }, 500);
      }
      userId = authData.user.id;

      // Persist the unlimited personal file before attempting a course assignment
      const claimArguments = Object.freeze({
          p_organization_id: course.organization_id,
          p_user_id: userId,
          p_full_name: body.full_name.trim(),
          p_email: normalizedEmail,
          p_login: login,
          p_generated_password: password,
          p_company_id: null,
          p_student_group_id: studentGroupId,
          p_region: null,
        });
      const { data: claimRes, error: claimErr } = await claimStudentCapacity(() => admin.rpc(
        "create_student_profile_with_capacity", claimArguments,
      ));

      let claim: any = !claimErr && claimRes && typeof claimRes === "object" && !Array.isArray(claimRes)
        && typeof (claimRes as any).success === "boolean" ? claimRes : null;
      if (!claim || !claim.success) {
        // Only a positive same-tenant read-back proves a persisted claim.
        // Absence is not proof against another in-flight operation; never
        // delete this Auth identity across services on that basis.
        const confirmed = await confirmStudentCapacityClaim(async () => {
          const { data: claimed, error: readError } = await admin.from("profiles")
            .select("user_id, organization_id, archived_at").eq("user_id", userId).maybeSingle();
          return !readError && !!claimed && claimed.organization_id === course.organization_id && !claimed.archived_at;
        });
        if (confirmed) {
          claim = { success: true, is_existing: false };
        } else {
          console.error('profile claim not confirmed:', claimErr, claim?.code);
          const definitiveQuota = claim?.success === false && claim.code === studentAssignmentQuotaFailure.code;
          return json({ ok: false, success: false, partial_success: true,
            profile_persisted: null, enrollment_confirmed: false, recovery_required: true,
            code: definitiveQuota ? studentAssignmentQuotaFailure.code : 'CLAIM_RESULT_UNKNOWN',
            quota_code: definitiveQuota ? studentAssignmentQuotaFailure.quota_code : undefined,
            error: definitiveQuota ? studentAssignmentQuotaFailure.message
              : 'Не удалось подтвердить регистрацию. Обратитесь к администратору школы; повторное создание учётной записи не требуется.' }, definitiveQuota ? 409 : 503);
        }
      }
      if (claim.group_assignment_confirmed === false) {
        return json({ ok: false, success: false, partial_success: true, created_new: true,
          profile_persisted: true, enrollment_confirmed: false, enrolled: false,
          code: studentAssignmentQuotaFailure.code, quota_code: studentAssignmentQuotaFailure.quota_code,
          error: 'Личное дело сохранено. Курс не назначен: ' + studentAssignmentQuotaFailure.message });
      }

      createdNew = true;
    }

    const enrollmentPartial = (code: string, message: string, quota = false) => json({
      ok: false, success: false, partial_success: true, created_new: createdNew,
      profile_persisted: true, enrollment_confirmed: false, enrolled: false,
      code, quota_code: quota ? studentAssignmentQuotaFailure.quota_code : undefined, error: message, message,
    });

    // ── Зачисление ─────────────────────────────────────────────
    const { data: existingEnroll, error: existingEnrollError } = await admin
      .from("enrollments")
      .select("id")
      .eq("user_id", userId)
      .eq("course_id", course.id)
      .maybeSingle();

    if (existingEnrollError) {
      return enrollmentPartial('ENROLLMENT_PREFLIGHT_FAILED',
        'Личное дело сохранено, но проверить зачисление на курс не удалось. Обратитесь к администратору школы.');
    }
    let enrolled = false;
    if (!existingEnroll) {
      const accessDays = course.default_access_days ?? null;
      const expiresAt = accessDays ? new Date(Date.now() + accessDays * 86_400_000).toISOString() : null;
      const { data: insertedEnroll, error: enrErr } = await admin.from("enrollments").insert({
        user_id: userId,
        course_id: course.id,
        status: "active",
        progress: 0,
        access_days: accessDays,
        expires_at: expiresAt,
      }).select("id,user_id,course_id").maybeSingle();
      if (isStudentAssignmentQuotaError(enrErr)) {
        return enrollmentPartial(studentAssignmentQuotaFailure.code,
          'Личное дело сохранено. Курс не назначен: ' + studentAssignmentQuotaFailure.message, true);
      }
      if (enrErr?.code === '23505') {
        const { data: concurrentEnroll, error: concurrentError } = await admin.from('enrollments')
          .select('id,user_id,course_id').eq('user_id',userId).eq('course_id',course.id).maybeSingle();
        if (!concurrentError && concurrentEnroll?.id && concurrentEnroll.user_id === userId && concurrentEnroll.course_id === course.id) {
          enrolled = false; // Another request assigned the exact pair.
        } else {
          return enrollmentPartial('ENROLLMENT_NOT_CONFIRMED',
            'Личное дело сохранено, но зачисление на курс не подтверждено. Обратитесь к администратору школы.');
        }
      } else if (enrErr || !insertedEnroll?.id || insertedEnroll.user_id !== userId || insertedEnroll.course_id !== course.id) {
        console.error('enrollment not confirmed:',enrErr);
        return enrollmentPartial('ENROLLMENT_NOT_CONFIRMED',
          'Личное дело сохранено, но зачисление на курс не подтверждено. Обратитесь к администратору школы.');
      } else {
        enrolled = true;
      }
    }

    // Only the request that actually inserted the enrollment may send mail or notify the centre.
    if (!enrolled) return json({ ok: true, created_new: createdNew, enrolled: false, email_sent: false,
      lead_magnet: { status: "already_attempted" }, message: "Запись уже существует." });

    // ── Согласие на ПД ─────────────────────────────────────────
    try {
      await admin.from("student_consents").insert({
        organization_id: course.organization_id,
        user_id: userId,
        consent_type: "personal_data",
        full_name: body.full_name.trim(),
        email: body.email.toLowerCase(),
        phone: body.phone ?? null,
        signed_at: new Date().toISOString(),
        ip_address: ip,
        user_agent: req.headers.get("user-agent") ?? null,
      });
    } catch (e) {
      console.warn("consent log skip:", e);
    }

    // ── Email с паролем (только новым пользователям) ──────────
    let emailSent = false;
    if (createdNew && sendEmail) {
      try {
        const { data: mail, error: mailErr } = await admin.functions.invoke("send-credentials", {
          body: {
            email: body.email,
            full_name: body.full_name,
            login,
            password,
            organization_name: (orgData as any)?.name ?? "ваша школа",
            course_id: course.id,
          },
        });
        emailSent = !mailErr && mail?.success === true;
      } catch {
        emailSent = false;
      }
    }

    // ── Лид-магнит (PDF) на email — best-effort ───────────────
    const leadMagnetUrl: string | undefined = enrollmentCfg.lead_magnet_url;
    const leadMagnetLabel: string | undefined = enrollmentCfg.lead_magnet_label;
    let materialStatus = "not_configured";
    if (leadMagnetUrl) {
      materialStatus = "unknown";
      try {
        const result = await admin.functions.invoke("send-lead-magnet", {
          body: {
            email: normalizedEmail,
            full_name: body.full_name,
            organization_id: course.organization_id,
            organization_name: (orgData as any)?.name ?? "Школа",
            file_url: leadMagnetUrl,
            file_label: leadMagnetLabel ?? "Подарок",
          },
        });
        if (!result.error && result.data?.ok === true && !result.data?.skipped) materialStatus = "sent";
      } catch { /* No retry after an uncertain delivery. */ }
    }

    // ── Telegram-уведомление организации — best-effort ────────
    const tgEnabled = (orgData as any)?.telegram_notify_enabled === true;
    const tgChatId = (orgData as any)?.telegram_notify_chat_id;
    if (enrollmentCfg.notify_telegram !== false && tgEnabled && tgChatId) {
      try {
        const courseTitle = telegramHtmlValue(
          (course as any).landing_content?.hero?.title,
          200,
          "(без названия)",
        );
        const utm = formatTelegramUtm(body.utm);
        const utmStr = utm ? `\n<b>UTM:</b> ${utm}` : "";
        const source = telegramHtmlValue(body.source, 128, "");
        const sourceStr = source ? `\n<b>Источник:</b> ${source}` : "";
        const message = `🎓 <b>Новая регистрация на лендинге</b>\n\n` +
          `<b>Курс:</b> ${courseTitle}\n` +
          `<b>Имя:</b> ${telegramHtmlValue(body.full_name, 200)}\n` +
          `<b>Email:</b> ${telegramHtmlValue(body.email, 254)}\n` +
          (body.phone ? `<b>Телефон:</b> ${telegramHtmlValue(body.phone, 64)}\n` : "") +
          `<b>Режим:</b> мгновенное зачисление` +
          sourceStr + utmStr;
        await admin.functions.invoke("send-telegram-notification", {
          body: { chat_id: tgChatId, message },
        });
      } catch (e) {
        console.warn("telegram notify err:", e);
      }
    }

    return json({
      ok: true,
      created_new: createdNew,
      enrolled,
      email_sent: emailSent,
      lead_magnet: { status: materialStatus },
      message: "Вы зачислены на курс.",
    });
  } catch (e: any) {
    console.error("landing-self-enroll error:", e);
    return json({ error: e?.message ?? "Internal error" }, 500);
  }
});
