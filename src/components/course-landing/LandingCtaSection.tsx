import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CheckCircle2 } from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { useLandingTheme, useTemplateStyle } from "./LandingThemeProvider";
import { CtaTerminalPanel } from "./variants/CtaTerminalPanel";
import { CtaBeautyBanner } from "./variants/CtaBeautyBanner";
import { CtaEditorialTravel } from "./variants/CtaEditorialTravel";
import { CtaStampedForm } from "./variants/CtaStampedForm";
import { CtaShimmerPanel } from "./variants/CtaShimmerPanel";
import { DynamicEnrollmentForm } from "./DynamicEnrollmentForm";
import { DEFAULT_ENROLLMENT_CONFIG, visibleEnrollmentFields, type EnrollmentConfig, type EnrollmentSubmission, type MaterialNotice } from "@/lib/landing-enrollment";

interface Props {
  title: string;
  subtitle: string;
  accentColor: string | null;
  isEditing?: boolean;
  onTitleChange?: (v: string) => void;
  onSubtitleChange?: (v: string) => void;
  formSlot?: React.ReactNode;
  material?: MaterialNotice;
  existingEnrollment?: boolean;
  onSubmit?: (data: EnrollmentSubmission) => Promise<void>;
  isEnrolled?: boolean;
  price?: number;
  /** Конфиг самоонбординга (поля, режим, сообщение). */
  enrollmentConfig?: EnrollmentConfig;
  /** Сабмит уже произведён — показывать «Спасибо». */
  submitted?: boolean;
  requestPending?: boolean;
  requestJustSubmitted?: boolean;
  requestDate?: string | null;
  requestNotificationWarning?: boolean;
  selectedPricingLabel?: string;
}

function MaterialFeedback({ notice }: { notice?: MaterialNotice }) {
  if (!notice) return null;
  return <div className="space-y-2 text-sm text-muted-foreground">
    <p>{notice.message}</p>
    {notice.url && <a className="font-medium underline text-primary" href={notice.url} target="_blank" rel="noopener noreferrer">Открыть материал</a>}
  </div>;
}

export function LandingCtaSection(props: Props) {
  const { theme } = useLandingTheme();

  if (props.requestPending && !props.isEditing && !props.isEnrolled) {
    return <section className="py-20 px-6 landing-bg-cta">
      <div role="status" className="max-w-md mx-auto text-center bg-card border border-border rounded-2xl p-8 space-y-3">
        <CheckCircle2 aria-hidden="true" className="w-10 h-10 mx-auto text-primary" />
        <h3 className="text-xl font-bold">{props.requestJustSubmitted ? "Заявка принята" : "Заявка уже отправлена"}</h3>
        {props.requestJustSubmitted && props.selectedPricingLabel && <p className="font-medium">Тариф в заявке: {props.selectedPricingLabel}</p>}
        <p className="text-sm text-muted-foreground">{props.requestJustSubmitted
          ? "Учебный центр рассмотрит заявку. Повторно отправлять форму не нужно."
          : props.requestDate
            ? `Заявка от ${props.requestDate} ожидает рассмотрения. Новая заявка не создавалась.`
            : "Заявка по этому курсу уже сохранена. Повторно отправлять форму не нужно."}</p>
        {props.requestJustSubmitted && <MaterialFeedback notice={props.material} />}
        {props.requestNotificationWarning && <p role="alert" className="text-sm text-muted-foreground">Заявка сохранена. Доставка уведомления учебному центру требует проверки; повторно отправлять заявку не нужно.</p>}
        {!props.requestJustSubmitted && <p className="text-sm text-muted-foreground">Чтобы уточнить тариф или контактные данные в существующей заявке, свяжитесь с учебным центром.</p>}
      </div>
    </section>;
  }

  // Success state — общий для всех вариантов
  if (props.submitted) {
    return <CtaSuccess {...props} />;
  }

  // Keep the template and its decoration, but use one actual submission form across all skins.
  const cfg = props.enrollmentConfig;
  const instant = cfg?.mode === "instant";
  const themed = ["terminal", "shimmer-panel"].includes(theme.cta_layout ?? "");
  const formSlot = cfg && !props.isEditing && !props.isEnrolled ? (
    <div className="space-y-3 text-left">
      <p className="text-sm">{instant
        ? "После отправки вы запишетесь на курс сразу, без рассмотрения заявки менеджером."
        : "Учебный центр рассмотрит заявку. Отправка формы не зачисляет вас на курс."}</p>
      {cfg.mode === "request" && cfg.lead_magnet_url && <p className="text-sm">Для отправки материала используется подтверждённая почта аккаунта. Адрес в форме нужен для связи с менеджером.</p>}
      <DynamicEnrollmentForm fields={visibleEnrollmentFields(cfg)}
        consentRequired={instant || cfg.consent_required} consentUrl={cfg.consent_url}
        submitLabel={instant ? "Записаться на курс" : "Оставить заявку"}
        buttonStyle={!themed && props.accentColor ? { backgroundColor: props.accentColor } : undefined}
        onSubmit={async (values, consent) => {
          const { name, full_name, email, phone, ...extra } = values;
          await props.onSubmit?.({ name: name || full_name || "", email: email || "", phone: phone || "", extra, consent });
        }} />
    </div>
  ) : undefined;
  const View = (() => {
    switch (theme.cta_layout) {
      case "terminal": return CtaTerminalPanel;
      case "beauty-banner": return CtaBeautyBanner;
      case "editorial-travel": return CtaEditorialTravel;
      case "stamped-form": return CtaStampedForm;
      case "shimmer-panel": return CtaShimmerPanel;
      default: return CtaDefault;
    }
  })();
  const content = <View {...props} formSlot={formSlot} />;
  return <>{props.selectedPricingLabel && !props.isEditing && !props.isEnrolled && <p className="mx-auto max-w-md px-6 pt-6 text-center text-sm font-medium">Тариф для заявки: {props.selectedPricingLabel}</p>}{content}</>;
}

function CtaSuccess({ enrollmentConfig, accentColor, material, existingEnrollment }: Props) {
  const message = enrollmentConfig?.success_message;
  const accent = accentColor || undefined;
  return (
    <section className="py-20 px-6 landing-bg-cta" style={{ backgroundColor: accent ? `${accent}10` : undefined }}>
      <div role="status" className="max-w-md mx-auto text-center bg-card border border-border rounded-2xl p-10 shadow-lg space-y-3">
        <div className="w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center"
          style={{ backgroundColor: accent ? `${accent}20` : "hsl(var(--primary)/.1)" }}>
          <CheckCircle2 className="w-8 h-8" style={{ color: accent || "hsl(var(--primary))" }} />
        </div>
        <h3 className="text-xl font-bold mb-2">{existingEnrollment ? "Вы уже записаны на курс" : "Вы зачислены на курс"}</h3>
        <p className="text-muted-foreground">Откройте «Мои курсы» в кабинете ученика. Если данных для входа нет, обратитесь в учебный центр.</p>
        {!existingEnrollment && message && message !== DEFAULT_ENROLLMENT_CONFIG.success_message && <p>{message}</p>}
        <MaterialFeedback notice={material} />
      </div>
    </section>
  );
}

function CtaDefault({
  formSlot, title, subtitle, accentColor, isEditing, onTitleChange, onSubtitleChange, onSubmit, isEnrolled, price = 0,
}: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const accent = accentColor || undefined;
  const skin = useTemplateStyle();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSubmit) return;
    setSubmitting(true);
    try { await onSubmit({ name, email, phone }); } finally { setSubmitting(false); }
  };

  return (
    <section className="py-20 px-6 landing-bg-cta" style={{ backgroundColor: accent ? `${accent}10` : undefined }}>
      <div className="max-w-xl mx-auto text-center">
        {isEditing ? (
          <h2 contentEditable suppressContentEditableWarning
            className={`text-2xl md:text-3xl font-bold mb-3 outline-none border-b-2 border-dashed border-muted-foreground/20 focus:border-primary/40 ${skin.sectionTitle}`}
            onBlur={(e) => onTitleChange?.(e.currentTarget.textContent || "")}>{title}</h2>
        ) : (
          <h2 className={`text-2xl md:text-3xl font-bold mb-3 ${skin.sectionTitle}`}>{title}</h2>
        )}

        {isEditing ? (
          <p contentEditable suppressContentEditableWarning
            className="text-muted-foreground mb-8 outline-none border-b border-dashed border-muted-foreground/10 focus:border-primary/30"
            onBlur={(e) => onSubtitleChange?.(e.currentTarget.textContent || "")}>{subtitle}</p>
        ) : (
          subtitle && <p className="text-muted-foreground mb-8">{subtitle}</p>
        )}

        {!isEditing && !isEnrolled && (formSlot ? <div className="mx-auto max-w-sm">{formSlot}</div> : (
          <form onSubmit={handleSubmit} className="space-y-3 max-w-sm mx-auto">
            <Input placeholder="Ваше имя" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Input placeholder="Телефон" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Button type="submit" size="lg" className={`w-full ${skin.button}`} disabled={submitting}
              style={accent && !skin.button ? { backgroundColor: accent } : undefined}>
              {submitting ? <SigmaSpinner /> : "Оставить заявку"}
            </Button>
          </form>
        ))}

        {isEditing && (
          <div className="space-y-3 max-w-sm mx-auto opacity-50 pointer-events-none">
            <Input placeholder="Ваше имя" disabled />
            <Input placeholder="Email" disabled />
            <Input placeholder="Телефон" disabled />
            <Button size="lg" className="w-full" disabled>Записаться</Button>
          </div>
        )}
      </div>
    </section>
  );
}
