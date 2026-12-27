import type { SupportMessage } from "./utils";

export const SUPPORT_CHAT_PATH = "/help?chat=support";
export const SUPPORT_CHAT_EVENT = "open-support-chat";

// An existing widget can accept the request without changing the page or losing a draft.
export function openPrivateSupport() {
  return !window.dispatchEvent(new CustomEvent(SUPPORT_CHAT_EVENT, {
    detail: { privateChat: true }, cancelable: true,
  }));
}

export function isSupportEntry(pathname: string, search: string) {
  const values = new URLSearchParams(search).getAll("chat");
  return pathname === "/help" && values.length === 1 && values[0] === "support";
}

// Old prompts and saved assistant replies may still advertise a private invite.
// Only change the rendered suggestion, never a stored message or a person's words.
const retiredInvite = /(?:t\.me|telegram\.me)\/(?:\+|%2b|joinchat\/)|tg:\/\/join\?/i;
const retiredChannel = /(?:телеграм|telegram)[- ](?:чат[ау]? |групп[ауые] )?(?:тех)?поддержки|(?:чат|групп[ауе]) (?:тех)?поддержки в (?:телеграм|telegram)/iu;

export function displayedSupportText({ role, content }: Pick<SupportMessage, "role" | "content">) {
  if (role !== "ai" && role !== "system") return content;
  let shown = false;
  return content.split("\n").map(line => {
    if (!retiredInvite.test(line) && !retiredChannel.test(line)) return line;
    if (shown) return "";
    shown = true;
    return "Вы уже в личном чате поддержки СИНТАГМЫ. Напишите свой вопрос здесь.";
  }).join("\n");
}
