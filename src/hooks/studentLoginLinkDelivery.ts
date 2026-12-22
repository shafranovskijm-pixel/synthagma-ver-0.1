import { supabase } from "@/integrations/supabase/client";

type Result =
  | { state: "sent" }
  | { state: "denied" | "unknown"; message: string };

const unconfirmed: Result = {
  state: "unknown",
  message: "Отправка не подтверждена. Попросите ученика проверить почту. Повторить можно через минуту.",
};

export const missingLoginEmail = "Укажите действующий email в профиле ученика.";

async function failure(error: unknown): Promise<Result> {
  const response = (error as { context?: Response } | null)?.context;
  if (!response) return unconfirmed;
  const body = await response.clone().json().catch(() => null);
  const denied = (message: string): Result => ({ state: "denied", message });
  // Only display local messages. A gateway or SMTP error can contain private data.
  switch (response.status) {
    case 400: return denied(body?.code === "no_email" ? missingLoginEmail : "Обновите карточку ученика и проверьте данные.");
    case 401: return denied("Сессия истекла. Войдите в систему ещё раз.");
    case 403:
      if (body?.code === "archived") return denied("Нельзя отправить ссылку ученику в архиве.");
      if (body?.code === "revoked") return denied("Доступ к учётной записи отозван.");
      if (body?.code === "forbidden" || body?.error === "Forbidden") return denied("Недостаточно прав для отправки ссылки этому ученику.");
      return denied("Доступ ограничен. Проверьте статус ученика и организации.");
    case 404: return denied("Активный ученик в этой организации не найден.");
    case 503:
      if (body?.code === "check_failed") return denied("Не удалось проверить доступ. Повторите попытку позже.");
      return unconfirmed;
    // Includes a duplicate request, a recent delivery or an ambiguous SMTP result.
    default: return unconfirmed;
  }
}

export async function sendStudentLoginLink(userId: string, organizationId: string): Promise<Result> {
  try {
    // Unlike read operations, an email must never be retried on transport failure.
    const { data, error } = await supabase.functions.invoke("send-student-login-link", {
      body: { user_id: userId, organization_id: organizationId, request_id: crypto.randomUUID() },
      timeout: 60_000,
    });
    if (error) return await failure(error);
    return data?.ok === true && !data.error && data.user_id === userId && data.organization_id === organizationId
      ? { state: "sent" } : unconfirmed;
  } catch {
    return unconfirmed;
  }
}
