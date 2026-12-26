import { billingHoldResponse } from "../_shared/billing-access.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";
import { sendPlatformEmail } from "../_shared/smtp-sender.ts";
import { PLATFORM_CONTACTS } from "../_shared/platform-support-contacts.ts";
import { createEnrollmentRequestHandler, enrollmentNotificationCors, type EnrollmentNotificationStore } from "./handler.ts";

const value = <T>(result: { data: T; error: unknown }): T => {
  if (result.error) throw new Error("notification_database_unavailable");
  return result.data;
};

serve(createEnrollmentRequestHandler({
  authorize: async req => {
    const authorization = req.headers.get("authorization");
    const deny = (status: number) => new Response(JSON.stringify({ success: false, error: "unauthorized" }), {
      status, headers: { ...enrollmentNotificationCors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
    if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) return deny(401);
    const caller = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await caller.auth.getUser();
    if (error || !data.user) return deny(401);
    const held = await billingHoldResponse(caller, data.user.id, enrollmentNotificationCors);
    return held ?? { id: data.user.id, email: data.user.email, emailConfirmedAt: data.user.email_confirmed_at,
      canManage: async (id: string) => value(await caller.rpc("can_access_organization", {
        _organization_id: id, _permission: "settings.write",
      })) === true,
    };
  },
  connect: (): EnrollmentNotificationStore => {
    // This factory is reached only after auth and billing verification.
    const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    return {
      pendingRequest: async (actorId, courseId, requestId) => {
        let query = admin.from("enrollment_requests").select("id,user_id,course_id,status,extra_fields,created_at,resolved_at").eq("user_id", actorId).eq("course_id", courseId).eq("status", "pending");
        if (requestId) query = query.eq("id", requestId);
        return value(await query.maybeSingle());
      },
      course: async courseId => value(await admin.from("courses").select("id,title,price,organization_id,landing_content,is_published").eq("id", courseId).maybeSingle()),
      profile: async actorId => value(await admin.from("profiles").select("full_name,email,contact_email,phone").eq("user_id", actorId).maybeSingle()),
      organization: async organizationId => value(await admin.from("organizations").select("id,email,telegram_notify_enabled,telegram_notify_chat_id").eq("id", organizationId).maybeSingle()),
      settings: async id => value(await admin.from("org_enrollment_delivery_settings")
        .select("organization_id,platform_enabled,email_enabled,recipient_email").eq("organization_id", id).maybeSingle()),
      saveSettings: async row => {
        const saved = value(await admin.from("org_enrollment_delivery_settings")
          .upsert(row, { onConflict: "organization_id" }).select("organization_id,platform_enabled,email_enabled,recipient_email").single());
        if (!saved) throw new Error("settings_unconfirmed");
        return saved;
      },
      reserve: async id => {
        // Existing v1 dispatches may have used a different email or Telegram chat.
        const prior = value(await admin.from("notification_dedup_log").select("key")
          .like("key", `enrollment-request-notify:v1:${id}:%`).limit(1));
        if (!prior) throw new Error("dispatch_history_unavailable");
        if (prior.length) return false;
        const claimed = value(await admin.rpc("claim_notification_dedup", { _key: `enrollment-request-notify:v2:${id}` }));
        if (typeof claimed !== "boolean") throw new Error("invalid_claim");
        return claimed;
      },
      claim: async key => value(await admin.rpc("claim_notification_dedup", { _key: key })),
      chat: async values => { value(await admin.from("org_general_messages").insert(values)); },
      platform: async values => { value(await admin.from("org_notifications").insert(values)); },
      email: async values => sendPlatformEmail(values),
      telegram: async values => {
        const { data, error } = await admin.functions.invoke("send-telegram-notification", { body: values });
        return { success: !error && data?.success === true };
      },
    };
  },
  organizationUrl: `${PLATFORM_CONTACTS.website}/organization`,
  storageOrigin: Deno.env.get("SUPABASE_URL"),
}));
