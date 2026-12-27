// S-06. Parse only private user messages and authenticated forum replies.
// The existing notification bot has a separate, explicit support entry point.
export type Source = "telegram" | "max";
export type RecordKind = "start" | "stop" | "silent-stop" | "input" | "hint" | "operator";
export interface RecordIn {
  source: Source;
  event: string;
  peer: string;
  kind: RecordKind;
  time: number;
  text: string;
  topic?: number;
  name?: string;
}
export interface Input {
  type: "private" | "group" | "settings";
  record: RecordIn;
}
type Dict = Record<string, unknown>;
export const dict = (v: unknown): Dict => v && typeof v === "object" && !Array.isArray(v) ? v as Dict : {};
export const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const maxUser = (v: unknown) =>
  positive(v)
    ? String(v)
    : (typeof v === "string" && /^[1-9]\d{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n ? v : null);
export const validRoom = (v: string) => /^-[1-9]\d{1,15}$/.test(v) && positive(-Number(v));
export const clean = (v: unknown) => typeof v === "string" ? v.replaceAll("\u0000", "").trim() : "";
const site = "https://синтагма.рф/help?chat=support";
export const hello =
  "Поддержка СИНТАГМЫ. Напишите вопрос здесь. Его увидит команда поддержки, ответ придёт в этот диалог. Не присылайте пароли и коды входа. Для выхода отправьте /stop.";
export const bye = "Диалог с поддержкой закрыт. Чтобы снова задать вопрос, отправьте /support.";
export const files =
  "Сюда можно отправить вопрос текстом. Вложение не передано. Приложите его к заявке на сайте или опишите проблему в сообщении. " +
  site;
export const tooLong =
  "Текст слишком длинный. Разделите его на сообщения до 3900 символов и отправьте ещё раз.";
export const missingText = "Сформулируйте вопрос текстом. Для выхода отправьте /stop.";
export const inactive = "Поддержка отключена. Чтобы снова написать, отправьте /support.";
export const unsupportedReply =
  "⚠️ Ответ не отправлен. Поддержка в мессенджерах принимает текст до 3900 символов. Отправьте его отдельно.";
export const failedReply =
  "⚠️ Не удалось подтвердить отправку ответа клиенту. Проверьте доставку перед повтором.";
export const failedQuestion = "Не удалось подтвердить доставку вопроса. Напишите через чат на сайте " + site;
export const stoppedReply = "⚠️ Сообщение не отправлено. Клиент остановил диалог с ботом.";
export const memberReply =
  "⚠️ Сообщение не отправлено. Для ответа в мессенджер напишите от своего имени как администратор группы.";
export const mediaKeys = [
  "photo",
  "document",
  "audio",
  "video",
  "video_note",
  "voice",
  "sticker",
  "animation",
  "contact",
  "location",
  "poll",
  "dice",
  "paid_media",
  "venue",
  "story",
  "checklist",
  "game",
];
function direct(
  source: Source,
  peer: string,
  event: string,
  time: number,
  body: unknown,
  media = false,
): Input {
  const txt = clean(body);
  const rec = (kind: RecordKind, text: string) => ({
    type: "private" as const,
    record: { source, peer, event, time, kind, text },
  });
  if (
    !media &&
    (txt === "/support" || txt === "/start sintagma_support" || (source === "max" && txt === "/start"))
  ) return rec("start", hello);
  if (!media && ["/stop", "/cancel"].includes(txt)) return rec("stop", bye);
  if (media || !txt) return rec("hint", media ? files : missingText);
  if (Array.from(txt).length > 3900) return rec("hint", tooLong);
  return rec("input", txt);
}
export function fromTelegram(update: unknown, room: string): Input | null {
  const u = dict(update), m = dict(u.message), sender = dict(m.from), chat = dict(m.chat);
  if (!positive(m.message_id) || sender.is_bot !== false || !positive(sender.id)) return null;
  const peer = String(sender.id), event = String(m.message_id);
  const time = positive(m.date) && positive(m.date * 1000) ? m.date * 1000 : 0;
  const forwarded = m.forward_origin != null || m.is_automatic_forward === true ||
    m.forward_from != null || m.forward_from_chat != null || m.forward_date != null;
  const text = clean(m.text), media = forwarded || mediaKeys.some((k) => m[k] != null);
  if (!text && !media) return null;
  if (chat.type === "private" && chat.id === sender.id && !m.sender_chat) {
    if (!media && /^\/start(?: sintagma)?$/.test(text)) {
      return {
        type: "settings",
        record: {
          source: "telegram",
          peer,
          event,
          time,
          kind: "hint",
          text: "Ваш Chat ID: <code>" + peer +
            "</code>\nСкопируйте число в настройках Telegram в СИНТАГМЕ, включите уведомления и нажмите «Сохранить».\n\nЧтобы обратиться в поддержку СИНТАГМЫ, отправьте /support.",
        },
      };
    }
    if (text.startsWith("/") && !["/start sintagma_support", "/support", "/stop", "/cancel"].includes(text)) {
      return null;
    }
    return direct("telegram", peer, event, time, text, media);
  }
  if (
    !validRoom(room) || String(chat.id) !== room || chat.type !== "supergroup" ||
    !positive(m.message_thread_id) || m.message_thread_id === 1 || m.is_topic_message === false || chat.is_forum === false ||
    m.sender_chat || forwarded || /^(👤 |🤖 )/.test(text)
  ) return null;
  const name = [clean(sender.first_name), clean(sender.last_name)].filter(Boolean).join(" ").slice(0, 128) ||
    "Оператор";
  return {
    type: "group",
    record: {
      source: "telegram",
      peer,
      event,
      time,
      kind: "operator",
      topic: m.message_thread_id,
      name,
      text: media ? "" : text,
    },
  };
}
// Parse native int64 MAX IDs losslessly on runtimes implementing JSON.parse source.
// On older V8, reject numbers that were rounded. Never guess a recipient.
export function parseMaxPayload(raw: string): unknown {
  return JSON.parse(
    raw,
    (key: string, v: unknown, ctx?: { source?: string }) =>
      key === "user_id" && typeof v === "number" && !Number.isSafeInteger(v)
        ? (ctx?.source && /^[1-9]\d{0,18}$/.test(ctx.source) ? ctx.source : null)
        : v,
  );
}
export function fromMax(value: unknown): Input | null {
  const u = dict(value), m = dict(u.message), who = dict(u.user);
  if (!positive(u.timestamp)) return null;
  if (u.update_type === "bot_started" || u.update_type === "bot_stopped") {
    const peer = maxUser(who.user_id);
    if (!peer || who.is_bot !== false) return null;
    const event = u.update_type + ":" + String(u.timestamp);
    if (u.update_type === "bot_stopped") {
      return {
        type: "private",
        record: {
          source: "max",
          peer,
          event,
          time: u.timestamp,
          kind: "silent-stop",
          text: "",
        },
      };
    }
    return direct("max", peer, event, u.timestamp, "/support");
  }
  const sender = dict(m.sender), recipient = dict(m.recipient), body = dict(m.body);
  const peer = maxUser(sender.user_id);
  if (
    u.update_type !== "message_created" || recipient.chat_type !== "dialog" ||
    sender.is_bot !== false || !peer || typeof body.mid !== "string" || !body.mid.length ||
    body.mid.length > 255 || [...body.mid].some((c) => c.charCodeAt(0) < 32)
  ) return null;
  // MAX can add a share preview to an ordinary URL. Only send the user's text,
  // never a preview's title, URL, or any quoted or forwarded message.
  const media = dict(m.link).type === "forward" || (body.attachments != null &&
    (!Array.isArray(body.attachments) || body.attachments.some((a) => {
      const type = dict(a).type;
      return type !== "link" && type !== "share";
    })));
  return direct("max", peer, "mid:" + body.mid, u.timestamp, body.text, media);
}
