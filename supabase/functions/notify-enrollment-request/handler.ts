import { materialLink, publicHostname } from "../_shared/landing-material.ts";

export const enrollmentNotificationCors = {
  "X-Sintagma-Course-Form-Revision": "20261227-v1",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export interface NotificationActor {
  id: string; email?: string | null; emailConfirmedAt?: string | null;
  canManage?: (organizationId: string) => Promise<boolean>;
}
export interface DeliverySettings {
  organization_id: string; platform_enabled: boolean; email_enabled: boolean; recipient_email: string | null;
}
export interface PendingEnrollmentRequest {
  id: string; user_id: string; course_id: string; status: string; extra_fields: unknown;
  created_at?: string; resolved_at?: string | null;
}
export interface NotificationCourse { id: string; organization_id: string; title: string; price: unknown; landing_content: unknown; is_published: boolean }
export interface NotificationProfile { full_name?: string | null; email?: string | null; contact_email?: string | null; phone?: string | null }
export interface NotificationOrganization { id: string; email?: string | null; telegram_notify_enabled?: boolean; telegram_notify_chat_id?: string | null }
export interface EnrollmentNotificationStore {
  pendingRequest(actorId: string, courseId: string, requestId?: string): Promise<PendingEnrollmentRequest | null>;
  course(courseId: string): Promise<NotificationCourse | null>;
  profile(actorId: string): Promise<NotificationProfile | null>;
  organization(organizationId: string): Promise<NotificationOrganization | null>;
  settings(organizationId: string): Promise<DeliverySettings | null>;
  saveSettings(settings: DeliverySettings): Promise<DeliverySettings>;
  reserve(requestId: string): Promise<boolean>;
  claim(key: string): Promise<unknown>;
  chat(values: { organization_id: string; sender_user_id: string; content: string }): Promise<void>;
  platform(values: { organization_id: string; user_id: string; type: string; title: string; message: string; related_id: string; is_read: boolean }): Promise<void>;
  email(values: { to: string; subject: string; html: string }): Promise<{ ok: boolean }>;
  telegram(values: { chat_id: string; message: string }): Promise<{ success: boolean }>;
}
export interface EnrollmentNotificationDeps {
  /** Must verify auth and billing before connect() can create a service client. */
  authorize(req: Request): Promise<NotificationActor | Response>;
  connect(): EnrollmentNotificationStore;
  organizationUrl: string;
  storageOrigin?: string;
}
type Channel = "chat" | "platform" | "email" | "telegram";
export type NotificationStatus = "disabled" | "sent" | "already_attempted" | "not_configured" | "failed" | "unknown";
interface ChannelResult { status: NotificationStatus; code?: string }
const PRICING = "_sintagma_course_pricing";
const CONTACT = "_sintagma_course_contact";
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const cleanText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max && !/[\u0000-\u001f\u007f<>]/.test(value);
const validPrice = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000_000;
const fallbackText = (value: unknown, max: number): string => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

export function escapeEnrollmentText(value: string): string {
  const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, character => escapes[character]);
}
function mailbox(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const address = value.trim();
  return address.length <= 254 && !/[\r\n\u0000]/.test(address) && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(address)
    && !address.toLowerCase().endsWith("@student.local") ? address : null;
}
function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...enrollmentNotificationCors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

interface Inquiry { name: string; email: string; phone: string; quote: string }
/** Stored custom fields express an inquiry, never payment or access authority. */
export function readEnrollmentInquiry(request: PendingEnrollmentRequest, course: NotificationCourse, profile: NotificationProfile | null, actor: NotificationActor): Inquiry {
  const extra = record(request.extra_fields) ? request.extra_fields : {};
  let name = fallbackText(profile?.full_name, 200) || fallbackText(profile?.email, 200) || fallbackText(actor.email, 200) || "Ученик";
  let email = fallbackText(profile?.contact_email || profile?.email || actor.email, 254);
  let phone = fallbackText(profile?.phone, 80);
  if (Object.prototype.hasOwnProperty.call(extra, CONTACT)) {
    const contact = extra[CONTACT];
    if (!record(contact) || contact.v !== 1 || !cleanText(contact.name, 200) || !cleanText(contact.email, 254) || !cleanText(contact.phone, 80)) {
      throw new Error("invalid_contact_snapshot");
    }
    name = contact.name.trim() || name;
    email = contact.email.trim();
    phone = contact.phone.trim();
  }
  let quote: string;
  if (Object.prototype.hasOwnProperty.call(extra, PRICING)) {
    const intent = extra[PRICING];
    const landing = record(course.landing_content) ? course.landing_content : {};
    const pricing = record(landing.pricing) ? landing.pricing : {};
    const tiers = pricing.tiers;
    if (!record(intent) || intent.v !== 1 || !Number.isSafeInteger(intent.tier_index) || Number(intent.tier_index) < 0 || Number(intent.tier_index) >= 50
      || !cleanText(intent.name, 200) || !intent.name.trim() || !validPrice(intent.price) || intent.currency !== "RUB"
      || !Array.isArray(tiers) || tiers.length > 50) throw new Error("invalid_pricing_snapshot");
    const tier = tiers[Number(intent.tier_index)];
    if (!record(tier) || !cleanText(tier.name, 200) || !tier.name.trim() || !validPrice(tier.price)
      || tier.name !== intent.name || tier.price !== intent.price) throw new Error("invalid_pricing_snapshot");
    quote = `${tier.name} ${Number(intent.tier_index) + 1} — ${tier.price === 0 ? "Бесплатно" : `${tier.price.toLocaleString("ru-RU")} ₽`}`;
  } else {
    const price = typeof course.price === "string" && course.price.trim() ? Number(course.price) : course.price;
    if (!validPrice(price)) throw new Error("invalid_course_price");
    quote = price === 0 ? "Бесплатно" : `${price.toLocaleString("ru-RU")} ₽`;
  }
  return { name, email, phone, quote };
}

/** The existing service-only atomic RPC provides one attempt, not proof of delivery. */
export async function enrollmentDeliveryClaimKey(requestId: string, channel: Channel, recipient: string): Promise<string> {
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(recipient)))).map(byte => byte.toString(16).padStart(2, "0")).join("");
  return `enrollment-request-notify:v1:${requestId}:${channel}:${digest}`;
}
async function attempt(store: EnrollmentNotificationStore, requestId: string, channel: Channel, recipient: string, send: () => Promise<boolean>): Promise<ChannelResult> {
  let claimed: unknown;
  try { claimed = await store.claim(await enrollmentDeliveryClaimKey(requestId, channel, recipient)); }
  catch { return { status: "failed", code: "delivery_claim_failed" }; }
  if (claimed === false) return { status: "already_attempted" };
  if (claimed !== true) return { status: "failed", code: "delivery_claim_failed" };
  try {
    const sent = await send();
    // SMTP/invoke failures may follow acceptance by the remote service. Keep
    // the persistent claim and never automatically repeat an uncertain attempt.
    return sent ? { status: "sent" } : { status: "unknown", code: "delivery_outcome_unknown" };
  } catch { return { status: "unknown", code: "delivery_outcome_unknown" }; }
}

const freshRequestMs = 15 * 60 * 1000;
type MaterialResult = { status: Exclude<NotificationStatus, "disabled"> }
  | { status: "unverified_email"; material_url: string };

/** Independent of the centre's channels. A message accepted by SMTP is not enrollment. */
async function sendRequestMaterial(store: EnrollmentNotificationStore, actor: NotificationActor,
  request: PendingEnrollmentRequest, course: NotificationCourse, storageOrigin?: string): Promise<MaterialResult> {
  const landing = record(course.landing_content) ? course.landing_content : {};
  const config = record(landing.enrollment) ? landing.enrollment : {};
  if ((config.mode ?? "request") !== "request" || !config.lead_magnet_url) return { status: "not_configured" };
  const age = Date.now() - Date.parse(request.created_at ?? "");
  if (!Number.isFinite(age) || age < 0 || age > freshRequestMs || request.resolved_at != null) return { status: "failed" };
  const link = materialLink(config.lead_magnet_url, course.organization_id, storageOrigin);
  if (!link) return { status: "failed" };
  const recipient = mailbox(actor.email);
  try {
    // The centre may have processed this request during its own notifications.
    const pending = await store.pendingRequest(actor.id, course.id, request.id);
    if (!pending || pending.id !== request.id || pending.user_id !== actor.id || pending.course_id !== course.id
      || pending.status !== "pending" || pending.resolved_at != null || pending.created_at !== request.created_at) return { status: "failed" };
    const domain = recipient?.split("@")[1] ?? "";
    const confirmed = Date.parse(actor.emailConfirmedAt ?? "");
    if (!recipient || recipient !== actor.email || /[\u0000-\u001f\u007f]/.test(recipient)
      || !publicHostname(domain) || /(?:^|\.)example\.(?:org|net|com)$/i.test(domain)
      || !Number.isFinite(confirmed) || confirmed > Date.now()) {
      // Only the authenticated applicant receives the already-public URL, never a signed URL.
      return { status: "unverified_email", material_url: link.href };
    }
    const claim = await store.claim("enrollment-request-material:v1:" + request.id);
    if (claim !== true) return { status: claim === false ? "already_attempted" : "failed" };
  } catch { return { status: "failed" }; }
  const title = escapeEnrollmentText(fallbackText(course.title, 500));
  const label = cleanText(config.lead_magnet_label, 200) && config.lead_magnet_label.trim()
    ? "<p>" + escapeEnrollmentText(config.lead_magnet_label.trim()) + "</p>" : "";
  const html = "<h1>Материал по вашей заявке</h1><p>Заявка на курс «" + title + "» сохранена. "
    + "Учебный центр рассмотрит её отдельно. Это письмо не подтверждает зачисление или оплату.</p>" + label
    + '<p><a rel="noopener noreferrer" href="' + escapeEnrollmentText(link.href) + '">Открыть материал</a>'
    + " · " + escapeEnrollmentText(link.hostname) + "</p>";
  try {
    const result = await store.email({ to: recipient, subject: "Материал по вашей заявке на курс", html });
    return { status: result.ok === true ? "sent" : "unknown" };
  } catch { return { status: "unknown" }; }
}

const validSettings = (row: DeliverySettings, id: string) =>
  row.organization_id === id && typeof row.email_enabled === "boolean" && typeof row.platform_enabled === "boolean"
  && (row.recipient_email === null || mailbox(row.recipient_email) === row.recipient_email && row.recipient_email !== "");

async function manageSettings(actor: NotificationActor, body: Record<string, unknown>, deps: EnrollmentNotificationDeps) {
  const save = body.action === "settings_set";
  const keys = ["action", "organization_id", ...(save ? ["platform_enabled", "email_enabled", "recipient_email"] : [])];
  if (!uuid(body.organization_id) || Object.keys(body).some(key => !keys.includes(key))) return json({ success: false, error: "invalid_request" }, 400);
  const id = body.organization_id.toLowerCase();
  if (await actor.canManage?.(id) !== true) return json({ success: false, error: "forbidden" }, 403);
  const store = deps.connect();
  const org = await store.organization(id);
  if (!org || org.id !== id) return json({ success: false, error: "organization_unavailable" }, 404);
  const default_email = mailbox(org.email);
  let row: DeliverySettings | null;
  if (save) {
    if (typeof body.platform_enabled !== "boolean" || typeof body.email_enabled !== "boolean"
      || (body.recipient_email !== null && (typeof body.recipient_email !== "string"
        || /[\u0000-\u001f\u007f]/.test(body.recipient_email) || !mailbox(body.recipient_email)))
      || (body.email_enabled && !body.recipient_email && !default_email)) return json({ success: false, error: "invalid_settings" }, 400);
    row = await store.saveSettings({ organization_id: id, platform_enabled: body.platform_enabled,
      email_enabled: body.email_enabled, recipient_email: mailbox(body.recipient_email) });
  } else {
    row = await store.settings(id) ?? { organization_id: id, platform_enabled: true, email_enabled: true, recipient_email: null };
  }
  if (!validSettings(row, id)) throw new Error("invalid_config");
  const { platform_enabled, email_enabled, recipient_email } = row;
  return json({ success: true, settings: { organization_id: id, platform_enabled, email_enabled, recipient_email, default_email } });
}

export function createEnrollmentRequestHandler(deps: EnrollmentNotificationDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response(null, { headers: enrollmentNotificationCors });
    if (req.method !== "POST") return json({ success: false, error: "method_not_allowed" }, 405);
    try {
      const authorized = await deps.authorize(req);
      if (authorized instanceof Response) return authorized;
      const actor = authorized;
      if (!uuid(actor.id)) return json({ success: false, error: "unauthorized" }, 401);
      const text = await req.text();
      if (new TextEncoder().encode(text).byteLength > 16_384) return json({ success: false, error: "payload_too_large" }, 413);
      let body: unknown;
      try { body = JSON.parse(text); } catch { return json({ success: false, error: "invalid_json" }, 400); }
      if (record(body) && body.action !== undefined) {
        if (body.action !== "settings_get" && body.action !== "settings_set") return json({ success: false, error: "invalid_request" }, 400);
        return await manageSettings(actor, body, deps);
      }
      if (!record(body) || !uuid(body.course_id) || (body.request_id !== undefined && !uuid(body.request_id))) return json({ success: false, error: "invalid_request" }, 400);
      const courseId = body.course_id.toLowerCase();
      const requestId = typeof body.request_id === "string" ? body.request_id.toLowerCase() : undefined;
      const store = deps.connect();
      const request = await store.pendingRequest(actor.id, courseId, requestId);
      if (!request || !uuid(request.id) || request.user_id !== actor.id || request.course_id !== courseId || request.status !== "pending" || (requestId && request.id !== requestId)) {
        return json({ success: false, error: "pending_request_not_found" }, 404);
      }
      const course = await store.course(courseId);
      if (!course || course.id !== courseId || !uuid(course.organization_id) || course.is_published !== true || typeof course.title !== "string" || !course.title.trim() || course.title.length > 500) {
        return json({ success: false, error: "course_not_found" }, 404);
      }
      const profile = await store.profile(actor.id);
      const organization = await store.organization(course.organization_id);
      if (!organization || organization.id !== course.organization_id) return json({ success: false, error: "organization_unavailable" }, 503);
      let inquiry: Inquiry;
      try { inquiry = readEnrollmentInquiry(request, course, profile, actor); }
      catch (error) { return json({ success: false, request_saved: true, request_id: request.id, error: error instanceof Error ? error.message : "invalid_inquiry" }, 400); }
      // A change of recipient or channel must not resurrect an earlier inquiry.
      if (await store.reserve(request.id) !== true) {
        const prior = { status: "already_attempted" };
        return json({ success: true, request_saved: true, request_id: request.id, notification_warning: true,
          channels: { chat: prior, platform: prior, email: prior, telegram: prior }, lead_magnet: prior });
      }
      let settings: DeliverySettings | null = null;
      let settingsError = false;
      try {
        settings = await store.settings(organization.id);
        if (settings !== null && !validSettings(settings, organization.id)) settingsError = true;
      } catch { settingsError = true; }
      const details = `${inquiry.name} хочет записаться на курс «${course.title}». Выбранный вариант: ${inquiry.quote}.`;
      const contact = [inquiry.email && `Email для связи: ${inquiry.email}`, inquiry.phone && `Телефон: ${inquiry.phone}`].filter(Boolean).join(". ");
      const channels: Record<Channel, ChannelResult> = {
        chat: await attempt(store, request.id, "chat", organization.id, async () => {
          await store.chat({ organization_id: organization.id, sender_user_id: actor.id, content: `📋 Заявка на запись: ${details}${contact ? ` ${contact}` : ""}` }); return true;
        }),
        platform: settingsError ? { status: "failed" } : settings?.platform_enabled === false ? { status: "disabled" } : await attempt(store, request.id, "platform", organization.id, async () => {
          await store.platform({ organization_id: organization.id, user_id: actor.id, type: "enrollment_request", title: "Новая заявка на запись", message: details, related_id: course.id, is_read: false }); return true;
        }),
        email: settingsError ? { status: "failed" } : settings?.email_enabled === false ? { status: "disabled" } : { status: "not_configured" },
        telegram: { status: "not_configured" },
      };
      // Destinations come only from the server-owned organization record.
      // Form email/contact and any body recipient fields never route messages.
      const recipient = channels.email.status === "not_configured" ? mailbox(settings?.recipient_email ?? organization.email) : null;
      if (recipient) {
        const html = `<h1>Новая заявка на запись</h1><p>Курс: ${escapeEnrollmentText(course.title)}</p><p>Ученик: ${escapeEnrollmentText(inquiry.name)}</p><p>Выбранный вариант: ${escapeEnrollmentText(inquiry.quote)}</p><p>Email для связи: ${escapeEnrollmentText(inquiry.email || "не указан")}</p><p>Телефон: ${escapeEnrollmentText(inquiry.phone || "не указан")}</p><p>Это заявка для согласования условий. Выбор тарифа не подтверждает оплату и не открывает доступ к занятиям.</p><p><a href="${escapeEnrollmentText(deps.organizationUrl)}?tab=course-details&amp;courseId=${course.id}&amp;courseSection=requests">Открыть заявки на курс</a></p>`;
        channels.email = await attempt(store, request.id, "email", recipient.toLowerCase(), async () => (await store.email({ to: recipient, subject: `Новая заявка: ${course.title.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 180)}`, html })).ok === true);
      }
      const chatId = organization.telegram_notify_enabled === true && cleanText(organization.telegram_notify_chat_id, 100) ? organization.telegram_notify_chat_id.trim() : "";
      if (chatId) {
        const message = `<b>Новая заявка на запись</b>\n<b>Курс:</b> ${escapeEnrollmentText(course.title)}\n<b>Ученик:</b> ${escapeEnrollmentText(inquiry.name)}\n<b>Выбранный вариант:</b> ${escapeEnrollmentText(inquiry.quote)}\n<b>Email:</b> ${escapeEnrollmentText(inquiry.email || "не указан")}\n<b>Телефон:</b> ${escapeEnrollmentText(inquiry.phone || "не указан")}`;
        channels.telegram = await attempt(store, request.id, "telegram", chatId, async () => (await store.telegram({ chat_id: chatId, message })).success === true);
      }
      const notificationWarning = [channels.chat, channels.platform, channels.email].some(result => result.status !== "sent" && result.status !== "disabled")
        || (chatId !== "" && channels.telegram.status !== "sent");
      // Older dashboard calls without a saved UUID only notify the centre.
      const lead_magnet: MaterialResult = requestId
        ? await sendRequestMaterial(store, actor, request, course, deps.storageOrigin)
        : { status: "not_configured" };
      return json({ success: true, request_saved: true, request_id: request.id, channels, notification_warning: notificationWarning, lead_magnet });
    } catch {
      // Never expose transport URLs, addresses, secrets or raw database errors.
      return json({ success: false, error: "notification_unavailable" }, 503);
    }
  };
}
