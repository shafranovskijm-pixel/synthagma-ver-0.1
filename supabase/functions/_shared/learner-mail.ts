import { PLATFORM_CONTACTS } from "./platform-support-contacts.ts";

// Set this only on learner messages. SMTP identity and envelope recipient stay unchanged.
export function withLearnerSupport<T extends { html: string }>(message: T) {
  const replyTo = PLATFORM_CONTACTS.supportEmail;
  const footer = `<p style="max-width:560px;margin:16px auto;padding:0 16px 16px;font:14px/1.5 Arial,sans-serif;color:#475569">
    Техническая поддержка СИНТАГМЫ — <a href="mailto:${replyTo}" style="color:#0369a1">${replyTo}</a>.<br>
    Напишите новое письмо или удалите исходный текст из ответа. Не отправляйте пароли, ссылки для входа и документы.
  </p>`;
  const end = message.html.search(/<\/body\s*>\s*(?:<\/html\s*>)?\s*$/i);
  const html = end < 0
    ? message.html + footer
    : message.html.slice(0, end) + footer + message.html.slice(end);
  return { ...message, html, replyTo };
}
