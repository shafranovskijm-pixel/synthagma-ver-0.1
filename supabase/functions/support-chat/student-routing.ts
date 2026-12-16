import { AccessError, checked, requireUuid, type AccessDb } from "../_shared/privileged-access.ts";
import { deliverTelegramDomainNotification, supportTelegramChatId } from "../_shared/telegram-domain-delivery.ts";
import { escapeTelegramHtml, capCodePoints } from "../_shared/telegram-html.ts";
import { PLATFORM_CONTACTS } from "../_shared/platform-support-contacts.ts";

type Body = { courseId?: unknown; lessonId?: unknown; requestId?: unknown; messageId?: unknown; message?: unknown };
type Destination = { id: string; name: string; telegram_notify_enabled: boolean; telegram_notify_chat_id: string | null };
type Course = { id: string; title: string };
type Context = { org: Destination; course: Course | null; selected: boolean; lesson: string };
type Saved = { id: string; content: string | null; attachment_url: string | null; created_at: string };
type Deliver = typeof deliverTelegramDomainNotification;

const label = (value: string, max = 350) => capCodePoints(value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim(), max);
const denied = () => new AccessError(403, "Проверьте доступ к организации и выбранному курсу.");

async function studentContext(db: AccessDb, userId: string, body: Body): Promise<Context> {
  const courseId = body.courseId == null ? null : requireUuid(body.courseId, "курс");
  const lessonId = body.lessonId == null ? null : requireUuid(body.lessonId, "урок");
  if (lessonId && !courseId) throw denied();
  const profile = checked<{ organization_id: string } | null>(await db.from("profiles").select("organization_id")
    .eq("user_id", userId).is("blocked_at", null).is("archived_at", null).maybeSingle());
  const orgId = profile?.organization_id;
  if (!orgId || !checked(await db.rpc("is_student_profile", { _target_user_id: userId, _org_id: orgId }))) throw denied();

  let query = db.from("enrollments").select("courses!inner(id,title,organization_id,is_published)")
    .eq("user_id", userId).eq("courses.organization_id", orgId).eq("courses.is_published", true)
    .in("status", ["active", "completed"]).or("status.eq.completed,expires_at.is.null,expires_at.gt." + new Date().toISOString());
  if (courseId) query = query.eq("course_id", courseId);
  const [destination, enrolled] = await Promise.all([
    db.from("organizations").select("id,name,telegram_notify_enabled,telegram_notify_chat_id").eq("id", orgId).maybeSingle(),
    query.limit(2),
  ]);
  const org = checked<Destination | null>(destination);
  const rows = checked<Array<{ courses: Course }>>(enrolled);
  const course = rows.length === 1 ? rows[0].courses : null;
  if (!org || (courseId && course?.id !== courseId)) throw denied();
  let lesson = "";
  if (lessonId) {
    const row = checked<{title: string} | null>(await db.from("lessons").select("title")
      .eq("id", lessonId).eq("course_id", courseId).maybeSingle());
    if (!row) throw denied();
    lesson = label(row.title, 160);
  }
  return { org, course, selected: !!courseId, lesson };
}

function describe({ org, course, lesson, selected }: Context) {
  return [
    "Организация: " + label(org.name, 180),
    course ? (selected ? "Курс: " : "Единственное зачисление: ") + label(course.title) : "Курс не указан",
    ...(lesson ? ["Урок: " + lesson] : []),
  ].join("\n");
}

// Optional context must never prevent a platform ticket from reaching support.
export async function platformStudentContext(db: AccessDb, userId: string, body: Body) {
  try {
    const context = await studentContext(db, userId, body);
    const header = describe(context);
    const topic = context.selected ? header.split("\n").slice(1).join("\n") : "";
    return { header, topic };
  } catch { return { header: "Учебный контекст не подтверждён", topic: "" }; }
}

async function notify(db: AccessDb, context: Context, userId: string, id: string, deliver: Deliver) {
  const { org } = context;
  const target = org.telegram_notify_enabled && org.telegram_notify_chat_id?.trim();
  const platform = supportTelegramChatId();
  const send = (recipient: string, chat: string, message: string) => deliver(db as Parameters<Deliver>[0], {
    action: "support_request", entityId: "student-chat:" + recipient + ":" + id,
    actorKey: "student-chat:" + recipient + ":" + org.id + ":" + userId, maxRequests: 10, windowSeconds: 60,
    targetChatId: chat, message,
  });
  // An organization supplies a chat ID manually. Never expose a name, ID, file or message to that chat.
  const outcomes = await Promise.allSettled([
    ...(target && target !== platform ? [send("org", target,
      '💬 <b>Новое сообщение ученика</b>\nОткройте <a href="' + PLATFORM_CONTACTS.website +
      '/organization?tab=chats">чаты учебного центра</a>. В колокольчике выберите сообщение, чтобы ответить.')] : []),
    ...(platform ? [send("platform", platform,
      "📚 <b>Сообщение ученика в учебном центре</b>\n" + escapeTelegramHtml(describe(context), 800) +
      "\nОтветит организация. Это уведомление для контроля.")] : []),
  ]);
  if (outcomes.some(r => r.status === "rejected" || !["sent", "duplicate"].includes(r.value))) {
    console.warn("[student-chat] notification not confirmed");
  }
}

// admin resolves authoritative metadata only. The signed-in student's RLS governs the message itself.
export async function routeStudentMessage(admin: AccessDb, signed: AccessDb, userId: string | null, body: Body,
  attachment: boolean, deliver: Deliver = deliverTelegramDomainNotification) {
  if (!userId) throw denied();
  const id = requireUuid(attachment ? body.messageId : body.requestId, "идентификатор сообщения");
  if (!attachment && (typeof body.message !== "string" || !body.message.trim() || body.message.length > 3000)) {
    throw new AccessError(400, "Введите сообщение до 3000 символов.");
  }
  const context = await studentContext(admin, userId, body);
  const scope = { organization_id: context.org.id, student_user_id: userId, sender_user_id: userId };
  const existing = async () => checked<Saved | null>(await signed.from("org_student_messages")
    .select("*").match({ id, ...scope }).maybeSingle());
  let saved: Saved | null;
  if (attachment) {
    saved = await existing();
    if (!saved?.attachment_url || !saved.attachment_url.startsWith(scope.organization_id + "/" + userId + "/")
        || Math.abs(Date.now() - Date.parse(saved.created_at)) > 300000) throw denied();
  } else {
    const content = [
      ...(context.selected && context.course ? ["Курс: " + label(context.course.title)] : []),
      ...(context.lesson ? ["Урок: " + context.lesson] : []),
      (body.message as string).trim(),
    ].join("\n");
    const inserted = await signed.from("org_student_messages").insert({ id, ...scope, content }).select("*").single();
    if (inserted.error?.code === "23505") {
      saved = await existing();
      if (!saved || saved.content !== content || saved.attachment_url) throw new AccessError(409, "Повторите отправку с новым номером.");
    } else {
      saved = checked<Saved | null>(inserted);
      if (!saved) throw denied();
    }
  }
  // Delivery is secondary. A failed Telegram call cannot undo or duplicate a saved chat message.
  try { await notify(admin, context, userId, id, deliver); }
  catch { console.warn("[student-chat] notification unavailable"); }
  return { message: saved };
}
