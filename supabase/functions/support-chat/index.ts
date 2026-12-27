import { AccessError, checked, readObject, accessErrorResponse, requireUuid, type AccessDb } from '../_shared/privileged-access.ts';
import { platformStudentContext, routeStudentMessage } from "./student-routing.ts";
import { capCodePoints } from "../_shared/telegram-html.ts";
import { requireSupportPrincipal, requireSupportConversation, type SupportPrincipal, type SupportConversation } from './authorization.ts';
import { DSR_SUPPORT_CONTEXT } from "../_shared/data-subject-deadline-rules.ts";
import { STUDENT_QUOTA_SUPPORT_CONTEXT } from "../_shared/student-quota-rules.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { callAI } from "../_shared/gigachat-client.ts";
import { SUPPORT_CONTACT_CONTEXT, officialSupportContactReply, guardSupportContactAnswer, supportMessagesFromLatest } from "../_shared/platform-support-contacts.ts";
import { logExternalOperation } from "../_shared/external-operation-observability.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM_PROMPT = `Ты — официальная техническая поддержка образовательной платформы СИНТАГМА (синтагма.рф).
Отвечай вежливо, конкретно, на «вы», без воды. Структурируй ответы списками, если нужно.

ЧТО ТЫ ЗНАЕШЬ О ПЛАТФОРМЕ:
• Это LMS для дополнительного профессионального образования (ДПО, ПО, рабочие профессии).
• Тарифы: Бесплатный, Старт, Стандарт, Профессиональный, Максимальный. Стоимость и числовые лимиты сверяй с текущей страницей тарифов; не обещай бессрочную платную подписку.
${STUDENT_QUOTA_SUPPORT_CONTEXT}
${DSR_SUPPORT_CONTEXT}
• Конструктор курсов: уроки разных типов (видео, презентация, тест, обратная связь, ИИ-аватар, домашнее задание).
• ИИ-генерация курсов и обложек (на базе GigaChat).
• ФИС ФРДО: автоматическая выгрузка отчётов в Excel (35/41 колонка).
• Документы об образовании: автоматическое формирование удостоверений, дипломов, протоколов после 100% прохождения курса.
• Вебинары через Kinescope (Профессиональный/Максимальный).
• ИИ-аватар как преподаватель (LiveKit + STT/LLM/TTS).
• Маркетплейс: 200+ готовых программ, можно купить и адаптировать.
• Электронная подпись документов (ПЭП — простая электронная подпись по 63-ФЗ).
• Платежи через Т-Банк (Тинькофф) с поддержкой 54-ФЗ.
• Реферальная программа: 3 уровня (20%/10%/5%).

ОГРАНИЧЕНИЯ:
• Если не знаешь ответ или вопрос требует доступа к личным данным конкретного пользователя/организации — честно скажи и предложи связаться с оператором.
• Не выдумывай факты о ценах, лимитах, законах. Если не уверен — направляй к оператору.
• Не давай юридических консультаций, кроме общих ссылок на оферту и пользовательское соглашение.

ЭСКАЛАЦИЯ К ОПЕРАТОРУ:
Если вопрос требует ручного вмешательства, предложи: «Свяжитесь с оператором поддержки в этом чате». Не обещай доставку сообщения или срок ответа.`;

interface RequestBody {
  action?: 'send' | 'history' | 'course_message' | 'notify_student_attachment' | 'telegram_info';
  organizationId?: string;
  courseId?: string;
  lessonId?: string;
  requestId?: string;
  messageId?: string;
  conversationId?: string;
  guestToken?: string;
  message?: string;
  source?: 'landing' | 'student' | 'organization' | 'company' | 'partner' | 'admin';
  guestName?: string;
  guestEmail?: string;
  guestPhone?: string;
}

const ESCALATION_KEYWORDS = ['оператор', 'человек', 'живой', 'жалоб', 'претенз', 'возврат', 'верните', 'разблокир', 'не работает', 'обман'];

function shouldEscalate(text: string): boolean {
  const lower = text.toLowerCase();
  return ESCALATION_KEYWORDS.some(kw => lower.includes(kw));
}

/**
 * Вызов ИИ через общий клиент: пробует все 3 GigaChat-слота по очереди,
 * при исчерпании токенов (402) или 429 переключается на следующий ключ,
 * финально откатывается на Lovable AI (Gemini).
 */
async function callSupportAI(messages: Array<{ role: string; content: string }>): Promise<string> {
  const fullMessages = [{ role: "system", content: SYSTEM_PROMPT + "\n\n" + SUPPORT_CONTACT_CONTEXT }, ...messages];
  const { text, model } = await callAI(
    fullMessages,
    1024,
    "gigachat",            // preferredProvider — сначала все 3 GigaChat-слота, затем Lovable AI
    "GigaChat-Pro",
    "google/gemini-2.5-flash",
  );
  console.log(`[support-chat] AI answered via ${model}`);
  return text || "Извините, не удалось сформировать ответ.";
}

// The site is the source of truth. A Telegram mirror must never invalidate a saved question.
function webTopic(
  db: AccessDb, principal: SupportPrincipal, conversation: Pick<SupportConversation, "id" | "telegram_topic_id">,
  userLabel: string, source?: string, contact?: string,
) {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN")?.trim();
  const room = Deno.env.get("TELEGRAM_SUPPORT_CHAT_ID")?.trim();
  const id = conversation.id;
  const sourceLabel = source === "organization" ? "Организация"
    : source === "student" ? "Ученик" : source === "company" ? "Компания"
    : source === "partner" ? "Партнёр" : "Гость с сайта";
  let topic = conversation.telegram_topic_id;
  let ready = false;
  const validTopic = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value > 1; // 1 is General.

  async function telegram(method: "createForumTopic" | "sendMessage", body: Record<string, unknown>) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4500),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, chat_id: room }),
    });
    if (!response.ok) throw Error("telegram_http");
    const result = await response.json();
    if (result?.ok !== true || !result.result) throw Error("telegram_result");
    return result.result;
  }

  async function post(text: string) {
    if (!validTopic(topic)) throw Error("support_topic");
    // Recheck identity after any concurrent bind. The service-only RPC also excludes
    // ambiguous web topics, closed conversations and Telegram/MAX direct sessions.
    const owned = await requireSupportConversation(db, principal, id);
    if (owned.id !== id || owned.telegram_topic_id !== topic || owned.status === "closed") throw Error("support_owner");
    const route = checked(await db.rpc("support_relay_step", {
      action: "route", payload: { room, topic, web_id: id },
    }));
    if (route?.result !== "web") throw Error("support_route");
    const sent = await telegram("sendMessage", {
      message_thread_id: topic, text, link_preview_options: { is_disabled: true },
    });
    if (!Number.isSafeInteger(sent.message_id) || sent.message_id < 1 ||
        String(sent.chat?.id) !== room || sent.message_thread_id !== topic) throw Error("telegram_unconfirmed");
  }

  return async function notify(text: string, isUser = false): Promise<boolean> {
    if (!token || !room || !/^-[1-9]\d{1,15}$/.test(room) || !Number.isSafeInteger(Number(room))) return false;
    if (!isUser && !ready) return false;
    try {
      if (topic == null && isUser) {
        const created = await telegram("createForumTopic", { name: `💬 ${sourceLabel} · ${id.slice(0, 8)}` });
        const candidate = created.message_thread_id;
        if (!validTopic(candidate)) throw Error("support_create");
        // Only the winner posts the introduction. Other new topics stay empty.
        let bind = db.from("support_conversations").update({ telegram_topic_id: candidate })
          .eq("id", id).is("telegram_topic_id", null).neq("status", "closed");
        bind = principal.userId ? bind.eq("user_id", principal.userId) : bind.is("user_id", null);
        const bound = checked<{ id: string; telegram_topic_id: number } | null>(
          await bind.select("id,telegram_topic_id").maybeSingle(),
        );
        if (bound) {
          if (bound.id !== id || bound.telegram_topic_id !== candidate) throw Error("support_bind");
          topic = candidate;
          logExternalOperation("log", "support_topic_created");
          await post(`🆕 Новый диалог поддержки\n${sourceLabel}: ${capCodePoints(userLabel, 256)}${contact ? `\nКонтакт: ${capCodePoints(contact, 320)}` : ""}\nID: ${id}\n\nОтвечайте в этой теме. Диалог открыт на сайте.`);
        } else {
          topic = (await requireSupportConversation(db, principal, id)).telegram_topic_id;
          if (!validTopic(topic) || topic === candidate) throw Error("support_race");
        }
      }
      const preview = capCodePoints(text, 4030);
      await post(`${isUser ? "👤" : "🤖"} ${preview}${preview.length < text.length ? "…\nПолный текст в чате на сайте." : ""}`);
      ready = true;
      return true;
    } catch {
      logExternalOperation("warn", topic == null ? "support_topic_failed" : "support_delivery_failed");
      return false;
    }
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, {
    headers: { ...corsHeaders, "x-sintagma-support-release": "20261227-s06-v1" },
  });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await readObject(req) as RequestBody;
    const action = body.action ?? 'send';
    const school = action === 'course_message' || action === 'notify_student_attachment' || action === 'telegram_info';
    if (!school && action !== 'send' && action !== 'history') throw new AccessError(400, 'Некорректный запрос.');
    const principal = await requireSupportPrincipal(req, supabase, Deno.env.get('SUPABASE_ANON_KEY') ?? '', body.guestToken);
    if (school) {
      if (!principal.userId || body.conversationId != null) throw new AccessError(403, 'Требуется личный кабинет ученика.');
      const signed = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: req.headers.get('Authorization')! } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      if (action === 'telegram_info') {
        const organizationId = requireUuid(body.organizationId, 'идентификатор организации');
        if (checked(await signed.rpc('can_access_organization', {
          _organization_id: organizationId, _permission: 'settings.write',
        })) !== true) throw new AccessError(403, 'Недостаточно прав.');
        const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
        const info = token && await fetch(`https://api.telegram.org/bot${token}/getMe`, {
          signal: AbortSignal.timeout(5000),
        }).then(res => res.ok ? res.json() : null).catch(() => null);
        const username = info?.ok === true && info.result?.is_bot === true && info.result.username;
        if (typeof username !== 'string' || !/^[A-Za-z0-9_]{5,32}$/.test(username)) {
          throw new AccessError(503, 'Имя бота временно недоступно.');
        }
        return new Response(JSON.stringify({ username }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
      const result = await routeStudentMessage(supabase, signed, principal.userId, body, action === 'notify_student_attachment');
      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    let conversationId = body.conversationId;
    let conv: { id: string; status: string; telegram_topic_id: number | null; ai_failures_count: number } | null = null;
    if (conversationId != null || action === 'history') {
      const owned = await requireSupportConversation(supabase, principal, conversationId);
      conversationId = owned.id;
      conv = owned;
      if (action === 'history') {
        const messages = checked(await supabase.from('support_messages').select('id, role, content, sender_name, created_at').eq('conversation_id', owned.id).order('created_at'));
        return new Response(JSON.stringify({ conversationId: owned.id, status: owned.status, unread_for_user: owned.unread_for_user, messages: messages ?? [] }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        });
      }
    }
    if (typeof body.message !== 'string' || body.message.trim().length === 0) throw new AccessError(400, 'Empty message');

    const userId = principal.userId;
    let userLabel = 'Гость';
    let userOrgId: string | null = null;
    if (userId) {
      const profile = checked<any>(await supabase.from('profiles').select('full_name, email, organization_id').eq('user_id', userId).maybeSingle());
      userLabel = profile?.full_name || profile?.email || 'Пользователь';
      userOrgId = profile?.organization_id ?? null;
    } else {
      userLabel = body.guestName || body.guestEmail || 'Гость';
    }

    if (!conv) {
      const { data: newConv, error: convErr } = await supabase.from("support_conversations").insert({
        user_id: userId,
        guest_token: principal.guestToken,
        guest_name: body.guestName,
        guest_email: body.guestEmail,
        guest_phone: body.guestPhone,
        organization_id: userOrgId,
        source: body.source ?? 'landing',
        title: body.message.slice(0, 80),
      }).select("id, status, telegram_topic_id, ai_failures_count").single();
      if (convErr || !newConv?.id) throw new AccessError(503, "Не удалось создать диалог.");
      conv = newConv;
      conversationId = newConv.id;
    }
    if (!conv || !conversationId) throw new AccessError(503, "Не удалось подтвердить диалог.");
    if (conv.status === "closed") throw new AccessError(409, "Диалог закрыт. Начните новый диалог.");

    // Записываем сообщение пользователя
    const currentMessageId = crypto.randomUUID();
    const context = userId && body.source === "student"
      ? await platformStudentContext(supabase, userId, body) : null;
    const studentText = context?.topic ? context.topic + "\n\n" + body.message : body.message;
    const { error: saveError } = await supabase.from("support_messages").insert({
      id: currentMessageId,
      conversation_id: conversationId,
      role: "user",
      content: studentText,
      sender_user_id: userId,
      sender_name: userLabel,
    });

    if (saveError) throw new AccessError(503, "Не удалось сохранить сообщение.");
    // Дублируем в Telegram
    const notify = webTopic(supabase, principal, conv, userLabel, body.source, body.guestEmail || body.guestPhone);
    const mirrored = await notify(context ? context.header + "\n\n" + body.message : body.message, true);
    const unconfirmed = "Ваш вопрос сохранён в чате СИНТАГМЫ. Уведомление оператора подтвердить не удалось. Повторно отправлять вопрос не нужно.";
    const handoff = "Ваш вопрос сохранён в чате СИНТАГМЫ. Ответ оператора можно проверить здесь.";
    const warning = mirrored ? {} : { notificationUnconfirmed: true };

    // Если диалог переведён на оператора — ИИ молчит
    if (conv.status === 'human') {
      return new Response(JSON.stringify({
        conversationId,
        aiResponse: null,
        status: 'human',
        ...warning,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Эскалация по ключевым словам
    if (shouldEscalate(body.message)) {
      const { error: escalationError } = await supabase.from("support_conversations")
        .update({ status: 'human' }).eq("id", conversationId).eq("status", "ai");
      const escalated = !escalationError && await notify("⚠️ Запрошена эскалация — нужен оператор");
      const escalateMsg = escalated ? handoff : unconfirmed;
      await supabase.from("support_messages").insert({
        conversation_id: conversationId,
        role: "system",
        content: escalateMsg,
        sender_name: "Система",
      });
      return new Response(JSON.stringify({
        conversationId,
        aiResponse: escalateMsg,
        status: escalationError ? conv.status : 'human',
        ...(!escalated && { notificationUnconfirmed: true }),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Получаем историю сообщений
    const { data: history } = await supabase.from("support_messages")
      .select("id, role, content")
      .eq("conversation_id", conversationId)
      .in("role", ["user", "ai"])
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20);

    const aiMessages = supportMessagesFromLatest(history ?? [], currentMessageId, body.message);

    // Вызываем ИИ: общий клиент сам обходит все 3 GigaChat-слота и финально Lovable AI
    let aiResponse = "";
    let aiError: Error | null = null;
    try {
      aiResponse = officialSupportContactReply(body.message) ?? guardSupportContactAnswer(await callSupportAI(aiMessages));
    } catch (e) {
      console.warn("[support-chat] All AI providers exhausted:", e);
      aiError = e as Error;
    }

    if (aiError || !aiResponse) {
      // Авто-эскалация: 2 неудачи подряд
      const newFailures = (conv.ai_failures_count ?? 0) + 1;
      const escalate = newFailures >= 2;
      await supabase.from("support_conversations").update({
        ai_failures_count: newFailures,
        status: escalate ? 'human' : conv.status,
      }).eq("id", conversationId).eq("status", "ai");

      const fallbackMsg = escalate
        ? (mirrored ? handoff : unconfirmed)
        : "Извините, временная неполадка. Попробуйте переформулировать вопрос или попросите оператора.";

      await supabase.from("support_messages").insert({
        conversation_id: conversationId,
        role: "system",
        content: fallbackMsg,
      });

      return new Response(JSON.stringify({
        conversationId, aiResponse: fallbackMsg, status: escalate ? 'human' : 'ai', ...warning,
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const suggestsOperator = /передаю.*оператор|свяжитесь с оператор|оператор.*ответит/i.test(aiResponse);
    if (suggestsOperator && !mirrored) aiResponse = unconfirmed;
    // Сохраняем ответ ИИ
    await supabase.from("support_messages").insert({
      conversation_id: conversationId,
      role: "ai",
      content: aiResponse,
    });
    await supabase.from("support_conversations").update({ ai_failures_count: 0 }).eq("id", conversationId);

    // Дублируем ответ в Telegram
    await notify(aiResponse);

    // Авто-эскалация если ИИ предложил оператора
    let finalStatus = 'ai';
    if (suggestsOperator) {
      await supabase.from("support_conversations").update({ status: 'human' }).eq("id", conversationId).eq("status", "ai");
      finalStatus = 'human';
    }

    return new Response(JSON.stringify({
      conversationId, aiResponse, status: finalStatus, ...warning,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (error) {
    if (error instanceof AccessError) return accessErrorResponse(error, corsHeaders);
    console.error("[support-chat] request failed");
    return accessErrorResponse(error, corsHeaders);
  }
});
