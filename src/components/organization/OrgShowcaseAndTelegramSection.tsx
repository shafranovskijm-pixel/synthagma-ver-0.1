import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ExternalLink, Copy, Check, Send, ShoppingBag, Info } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { canConfigureTelegram, telegramStatusKey } from "./StudentTelegramInvite";
import { OrgCourseOffer } from "./OrgCourseOffer";
import { getBaseUrl } from "@/utils/getBaseUrl";

interface Props {
  organizationId: string;
}

/**
 * Раздел «Витрина и Telegram» в настройках организации:
 *  - Публичная ссылка /o/<slug> со всеми опубликованными курсами школы
 *  - Чат-ID для Telegram-уведомлений о вопросах учеников, заявках и регистрациях
 */
export function OrgShowcaseAndTelegramSection({ organizationId }: Props) {
  const permissions = useStaffPermissions();
  const { user } = useAuth();
  const writable = !!user && canConfigureTelegram(permissions, organizationId);
  return <Showcase key={organizationId + ":" + user?.id + ":" + writable} organizationId={organizationId} actor={writable ? user.id : null} />;
}

function Showcase({ organizationId, actor }: Props & { actor: string | null }) {
  const queryClient = useQueryClient();
  const bot = useQuery({
    queryKey: ["organization-telegram-bot", organizationId, actor],
    enabled: !!actor,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("support-chat", {
        body: { action: "telegram_info", organizationId },
      });
      const username = data?.username;
      if (error || typeof username !== "string" || !/^[A-Za-z0-9_]{5,32}$/.test(username))
        throw new Error("telegram_bot_unavailable");
      return username;
    },
    retry: false,
    staleTime: 60_000,
  });
  const [saved, setSaved] = useState<{ enabled: boolean; id: string } | null>(null);
  const [slug, setSlug] = useState<string>("");
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgChatId, setTgChatId] = useState("");
  const [coursesCount, setCoursesCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testing, setTesting] = useState(false);
  const testRequestIdRef = useRef(crypto.randomUUID());

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    (async () => {
      setLoading(true);
      const publicOrg = supabase.from("organizations");
      const { data: org } = actor
        ? await publicOrg.select("public_slug, telegram_notify_enabled, telegram_notify_chat_id").eq("id", organizationId).maybeSingle()
        : await publicOrg.select("public_slug").eq("id", organizationId).maybeSingle();
      if (!active) return;
      if (org) {
        setSlug(org.public_slug || "");
        if (actor && "telegram_notify_enabled" in org && "telegram_notify_chat_id" in org) {
          const enabled = org.telegram_notify_enabled === true;
          const id = typeof org.telegram_notify_chat_id === "string" ? org.telegram_notify_chat_id.trim() : "";
          setTgEnabled(enabled);
          setTgChatId(id);
          setSaved({ enabled, id });
        }
      }
      const { count } = await supabase
        .from("courses")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("is_published", true)
        .eq("hidden_from_catalog", false);
      if (!active) return;
      setCoursesCount(count || 0);
      setLoading(false);
    })().catch(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, actor]);

  const showcaseUrl = slug ? `${getBaseUrl()}/o/${slug}` : "";

  const copyUrl = () => {
    if (!showcaseUrl) return;
    navigator.clipboard.writeText(showcaseUrl);
    setCopied(true);
    toast.success("Ссылка скопирована");
    setTimeout(() => setCopied(false), 1500);
  };

  const chatId = tgChatId.trim();
  const validId = /^-?\d{5,20}$/.test(chatId);
  const dirty = saved?.enabled !== tgEnabled || saved?.id !== chatId;
  const saveTelegram = async () => {
    if (!actor || !saved || saving || testing || !dirty || (tgEnabled && !validId)) return;
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from("organizations")
        .update({ telegram_notify_enabled: tgEnabled, telegram_notify_chat_id: chatId || null })
        .eq("id", organizationId)
        .select("id, telegram_notify_enabled, telegram_notify_chat_id").single();
      if (error || !data || data.id !== organizationId || data.telegram_notify_enabled !== tgEnabled ||
        (data.telegram_notify_chat_id ?? "") !== chatId) throw new Error();
      setSaved({ enabled: tgEnabled, id: chatId });
      queryClient.setQueryData(telegramStatusKey(organizationId, actor), tgEnabled && validId);
      testRequestIdRef.current = crypto.randomUUID();
      toast.success("Настройки Telegram сохранены");
    } catch {
      toast.error("Не удалось сохранить настройки Telegram. Проверьте доступ и повторите.");
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    if (!actor || !saved || dirty || !validId || !tgEnabled || saving || testing) return;
    setTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("test-organization-telegram", {
        body: {
          organization_id: organizationId,
          request_id: testRequestIdRef.current,
        },
      });
      if (error || (data as any)?.error) throw new Error((data as any)?.error || error?.message);
      const delivery = (data as any)?.delivery;
      if (delivery === "sent") {
        toast.success("Сообщение отправлено в Telegram");
        testRequestIdRef.current = crypto.randomUUID();
      } else if (delivery === "duplicate") {
        toast.info("Тест уже обработан — проверьте Telegram");
        testRequestIdRef.current = crypto.randomUUID();
      } else {
        throw new Error("Статус доставки не подтверждён — проверьте Telegram перед повтором");
      }
    } catch (e: any) {
      toast.error("Не отправлено: " + (e?.message || "проверьте chat ID и подключение бота"));
    } finally {
      setTesting(false);
    }
  };

  if (loading) return <div className="text-center py-8 text-muted-foreground text-sm">Загрузка...</div>;

  return (
    <div className="space-y-6">
      {actor && (!saved ? <p role="alert">Не удалось загрузить настройки Telegram. Обновите страницу.</p> : (
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Send className="w-5 h-5 text-sky-500" />
            Сообщения учеников и заявки в Telegram
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            В Telegram придёт уведомление без имени ученика и текста вопроса. По ссылке откройте «Чаты» в СИНТАГМЕ и ответьте ученику. На этот же адрес приходят уведомления о заявках и регистрациях.
          </p>

          <div className="rounded-xl border border-border p-4 bg-muted/30 text-sm space-y-2">
            <p className="font-medium">Как подключить Telegram</p>
            <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
              <li>{bot.isFetching ? "Проверяем бота Telegram…" : bot.isError || !bot.data ? (
                <span role="alert">Не удалось проверить бота.{" "}
                  <button type="button" className="text-primary underline" onClick={() => void bot.refetch()}>Повторить</button>
                </span>
              ) : (
                <>Откройте <a href={"https://t.me/" + bot.data + "?start=sintagma"} target="_blank" rel="noopener noreferrer"
                  className="text-primary underline break-all">@{bot.data}</a> и нажмите «Запустить»</>
              )}</li>
              <li>Бот пришлёт в личный чат ваш <b>Chat ID</b>. Ответ может занять до минуты.</li>
              <li>Вставьте ID ниже, включите уведомления и нажмите «Сохранить»</li>
              <li>Нажмите «Тестовое сообщение» — должно прийти в Telegram</li>
            </ol>
          </div>

          <label className="flex items-center justify-between gap-3 p-3 border rounded-xl">
            <div>
              <div className="text-sm font-medium">Включить уведомления</div>
              <div className="text-xs text-muted-foreground">Сообщения видны в колокольчике и разделе «Чаты» даже без Telegram</div>
            </div>
            <Switch disabled={saving || testing} checked={tgEnabled} onCheckedChange={setTgEnabled} />
          </label>

          <div>
            <label htmlFor="telegram-chat-id" className="text-xs font-medium text-muted-foreground mb-1.5 block">Chat ID</label>
            <Input
              id="telegram-chat-id" disabled={saving || testing} aria-invalid={tgEnabled && !validId}
              placeholder="например, 123456789"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              inputMode="numeric"
              className="rounded-xl font-mono"
            />
          </div>

          {tgEnabled && !validId && <p role="status" className="text-sm text-muted-foreground">Введите числовой ID чата, полученный от бота.</p>}
          {dirty && tgEnabled && validId && <p className="text-sm text-primary">Перед проверкой сохраните настройки.</p>}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button onClick={saveTelegram} disabled={saving || testing || !dirty || (tgEnabled && !validId)} className="rounded-xl">
              {saving ? "Сохранение..." : "Сохранить"}
            </Button>
            <Button
              variant="outline"
              onClick={sendTest}
              disabled={testing || saving || !tgEnabled || !validId || dirty}
              className="rounded-xl gap-2"
            >
              <Send className="w-3.5 h-3.5" /> {testing ? "Отправка..." : "Тестовое сообщение"}
            </Button>
          </div>
        </CardContent>
      </Card>
      ))}

      {/* Витрина */}
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-fuchsia-500" />
            Публичная витрина школы
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Это страница со всеми вашими опубликованными курсами. Поделитесь ссылкой в соцсетях, рекламе или в подписи письма — посетители увидят каталог и смогут перейти к интересующему курсу.
          </p>
          {slug ? (
            <>
              <div className="flex flex-col sm:flex-row items-stretch gap-2">
                <div className="flex-1 px-3 py-2.5 rounded-xl bg-muted/40 border border-border text-sm font-mono break-all">
                  {showcaseUrl}
                </div>
                <Button variant="outline" onClick={copyUrl} className="rounded-xl gap-2 shrink-0">
                  {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  {copied ? "Скопировано" : "Копировать"}
                </Button>
                <Button onClick={() => window.open(showcaseUrl, "_blank")} className="rounded-xl gap-2 shrink-0">
                  <ExternalLink className="w-4 h-4" /> Открыть
                </Button>
              </div>
              <div className="text-xs text-muted-foreground flex items-start gap-2">
                <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  В каталоге сейчас <b>{coursesCount}</b>{" "}
                  {coursesCount === 1 ? "курс" : coursesCount >= 2 && coursesCount <= 4 ? "курса" : "курсов"}.
                  Чтобы убрать конкретный курс из витрины — включите «Скрыть из каталога» в настройках курса.
                </span>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Ссылка появится после ближайшего сохранения профиля школы — сейчас идёт автогенерация slug.
            </div>
          )}
        </CardContent>
      </Card>
      {actor && slug && <OrgCourseOffer organizationId={organizationId} actor={actor} slug={slug} />}
    </div>
  );
}
