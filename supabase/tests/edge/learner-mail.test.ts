import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { withLearnerSupport } from "../../functions/_shared/learner-mail";
import { buildRawEmail, htmlToPlainText } from "../../functions/_shared/smtp-protocol";
import { PLATFORM_CONTACTS } from "../../functions/_shared/platform-support-contacts";

const recipient = "learner@example.invalid";
const sender = "outgoing@example.invalid";
const contact = "sintagma@dotmail.com";
const entry = (name: string) => readFileSync(`supabase/functions/${name}/index.ts`, "utf8");

describe("Learner support mail", () => {
  it("sets exactly one Reply-To without replacing From, To or the real delivery options", () => {
    const original = { to: recipient, subject: "Обучение", html: "<p>Уведомление</p>", skipRateLimit: true };
    const message = withLearnerSupport(original);
    expect(message).toMatchObject({ to: recipient, replyTo: contact, skipRateLimit: true });
    expect(original).not.toHaveProperty("replyTo");
    const { raw } = buildRawEmail({ ...message, from: `Platform <${sender}>`, fromEmail: sender });
    expect(raw.match(/^Reply-To: .+$/gm)).toEqual([`Reply-To: ${contact}`]);
    expect(raw).toMatch(/^From: .*outgoing@example\.invalid/m);
    expect(raw).toMatch(/^To: .*learner@example\.invalid/m);
    expect(htmlToPlainText(message.html)).toContain(contact);
  });

  it("offers a blank, unquoted mailto inside the body and warns against sharing credentials", () => {
    const html = "<html><body><p>İ Учебный пример</p></body>\n</html>";
    const mail = withLearnerSupport({ html });
    expect(mail.html).toContain(`href="mailto:${contact}"`);
    expect(mail.html).toContain("Не отправляйте пароли");
    expect(mail.html).toMatch(/Учебный пример.*mailto:.*<\/body>\s*<\/html>$/s);
  });

  it("uses the live learner routes and keeps organization reminders separate", () => {
    expect(PLATFORM_CONTACTS.website).toBe("https://xn--80aaiswd0ak.xn--p1ai");
    expect(entry("send-student-login-link")).toContain("${PLATFORM_CONTACTS.website}/auto-login?token=");
    expect(entry("send-student-login-link")).toContain("${PLATFORM_CONTACTS.website}/login");
    expect(entry("student-auto-login")).toContain("${PLATFORM_CONTACTS.website}/student");
    const completion = entry("notify-course-completion");
    expect(completion).toContain("${PLATFORM_CONTACTS.website}/student?tab=profile&amp;section=documents");
    expect(completion).toMatch(/withLearnerSupport\(\{\s*to: studentEmail,/);
    expect(completion.match(/withLearnerSupport\(/g)).toHaveLength(1);
    expect(entry("process-reminders")).toContain('recipientType === "student" ? withLearnerSupport(message) : message');
    for (const name of ["send-student-login-link", "notify-homework-graded", "send-documents-reminder", "send-credentials"]) {
      expect(entry(name)).toContain("withLearnerSupport(");
    }
  });
});
