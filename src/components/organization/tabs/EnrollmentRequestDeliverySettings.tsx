import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/useAuth";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { supabase } from "@/integrations/supabase/client";

const responseSchema = z.object({
  success: z.literal(true),
  settings: z.object({
    organization_id: z.string(),
    platform_enabled: z.boolean(),
    email_enabled: z.boolean(),
    recipient_email: z.string().nullable(),
    default_email: z.string().nullable(),
  }).strict(),
}).strict();
type Settings = z.infer<typeof responseSchema>["settings"];
type Changes = Pick<Settings, "platform_enabled" | "email_enabled" | "recipient_email">;
const email = z.string().trim().email().max(254);

async function deliverySettings(organizationId: string, changes?: Changes): Promise<Settings | null> {
  const { data, error } = await supabase.functions.invoke("notify-enrollment-request", {
    body: {
      action: changes ? "settings_set" : "settings_get",
      organization_id: organizationId,
      ...changes,
    },
  });
  // The previous endpoint only accepts a course id. Never simulate defaults
  // or invoke its delivery action to test whether settings are supported.
  const status = error?.context?.status;
  if (status === 403 || (!changes && (status === 400 || data?.error === "invalid_request"))) return null;
  const parsed = responseSchema.safeParse(data);
  if (error || !parsed.success || parsed.data.settings.organization_id !== organizationId) {
    throw new Error("Не удалось подтвердить настройки");
  }
  return parsed.data.settings;
}

export function EnrollmentRequestDeliverySettings({ organizationId }: { organizationId: string }) {
  const { user, loading } = useAuth();
  const permissions = useStaffPermissions();
  if (loading || !user?.id || !isCurrentOrganizationAccess(permissions, organizationId)
    || !permissions.can("settings.write")) return null;
  return <DeliveryForm key={`${user.id}:${organizationId}`} organizationId={organizationId} />;
}

function DeliveryForm({ organizationId }: { organizationId: string }) {
  const id = useId();
  const [reload, setReload] = useState(0);
  const [load, setLoad] = useState<"loading" | "unavailable" | "error" | "ready">("loading");
  const [draft, setDraft] = useState<Settings | null>(null);
  const [save, setSave] = useState<"idle" | "changed" | "saving" | "saved" | "error">("idle");
  const submitting = useRef(false);

  useEffect(() => {
    let current = true;
    setLoad("loading");
    void deliverySettings(organizationId).then(settings => {
      if (!current) return;
      setDraft(settings);
      setLoad(settings ? "ready" : "unavailable");
    }).catch(() => { if (current) setLoad("error"); });
    return () => { current = false; };
  }, [organizationId, reload]);

  const custom = draft?.recipient_email?.trim() || null;
  const destination = custom ?? draft?.default_email;
  const invalid = !email.safeParse(destination).success;
  const saving = save === "saving";
  const update = (changes: Partial<Changes>) => {
    setDraft(previous => previous && { ...previous, ...changes });
    setSave("changed");
  };

  const persist = async () => {
    if (!draft || submitting.current || (invalid && (custom || draft.email_enabled))) return;
    submitting.current = true;
    setSave("saving");
    try {
      const settings = await deliverySettings(organizationId, {
        platform_enabled: draft.platform_enabled,
        email_enabled: draft.email_enabled,
        recipient_email: custom,
      });
      if (!settings) {
        setDraft(null);
        setLoad("unavailable");
        return;
      }
      if (settings.platform_enabled !== draft.platform_enabled || settings.email_enabled !== draft.email_enabled
        || settings.recipient_email?.toLowerCase() !== custom?.toLowerCase()
        || (settings.email_enabled && !email.safeParse(settings.recipient_email ?? settings.default_email).success)) {
        setSave("error");
        return;
      }
      setDraft(settings);
      setSave("saved");
    } catch {
      setSave("error");
    } finally {
      submitting.current = false;
    }
  };

  return (
    <section className="mb-6 rounded-xl border bg-muted/20 p-4 space-y-3" aria-labelledby={id}>
      <div>
        <h3 id={id} className="font-medium">Заявки на курсы</h3>
        <p className="text-sm text-muted-foreground">
          В курсе откройте «Ученики» → «Заявки». Настройки центра не влияют на список заявок и сообщения в чате.
        </p>
      </div>
      {load === "loading" && <p role="status" className="text-sm">Загружаем настройки…</p>}
      {load === "unavailable" && <p className="text-sm text-muted-foreground">Настройка доставки пока недоступна.</p>}
      {load === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          Не удалось загрузить настройки доставки.
          <Button type="button" size="sm" variant="outline" onClick={() => setReload(value => value + 1)}>Повторить</Button>
        </div>
      )}
      {load === "ready" && draft && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={draft.platform_enabled} disabled={saving}
                onCheckedChange={platform_enabled => update({ platform_enabled })} />
              Колокольчик в кабинете
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={draft.email_enabled} disabled={saving || (!draft.email_enabled && invalid)}
                onCheckedChange={email_enabled => update({ email_enabled })} />
              Письмо на почту
            </label>
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium" htmlFor={id + "-email"}>Адрес для заявок</label>
            <Input id={id + "-email"} type="email" autoComplete="off" className="max-w-md" maxLength={254}
              value={draft.recipient_email ?? ""} disabled={saving} placeholder={draft.default_email || "Введите email"}
              onChange={event => update({ recipient_email: event.target.value })}
              aria-describedby={id + "-hint"} aria-invalid={invalid && !!(custom || draft.email_enabled)} />
            <p id={id + "-hint"} className="break-words text-xs text-muted-foreground">
              {draft.default_email
                ? `Оставьте поле пустым для доставки на общую почту центра ${draft.default_email}. `
                : "Чтобы включить письма, укажите адрес. "}
              Почта для входа не изменится.
            </p>
            {invalid && (custom || draft.email_enabled) && (
              <p role="alert" className="text-sm text-destructive">Укажите действующий адрес для заявок.</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" size="sm" onClick={persist}
              disabled={(save !== "changed" && save !== "error") || (invalid && !!(custom || draft.email_enabled))}>
              {saving ? "Сохраняем…" : "Сохранить доставку заявок"}
            </Button>
            {save === "saved" && <p role="status" className="text-sm">Настройки доставки заявок сохранены.</p>}
            {save === "error" && <p role="alert" className="text-sm text-destructive">Сохранение не подтверждено. Проверьте адрес и повторите.</p>}
          </div>
        </>
      )}
    </section>
  );
}
