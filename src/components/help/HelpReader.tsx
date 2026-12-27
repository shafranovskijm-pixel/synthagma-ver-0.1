import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowUpRight, ChevronRight, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import type { HelpItem } from "./helpSearch";

interface ReaderProps {
  item: HelpItem;
  next?: HelpItem;
  embedded: boolean;
  canReturn: boolean;
  onClose: () => void;
  onBack: () => void;
  onOpen: (item: HelpItem) => void;
  onSupport: () => void;
}

export function HelpReader({ item, next, embedded, canReturn, onClose, onBack, onOpen, onSupport }: ReaderProps) {
  const { user, userRole } = useAuth();
  // Both entry forms redirect an existing session back to its dashboard, even in a new tab.
  const guestAction = item.id === "access" || item.id === "register-organization";
  const needsSeparateProfile = guestAction && !!user;
  const panel = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const modal = panel.current;
    if (modal && !modal.open) modal.showModal();
    close.current?.focus({ preventScroll: true });
    if (modal) modal.scrollTop = 0;
    else close.current?.closest(".sheet")?.scrollIntoView?.({ block: "start" });
    return () => modal?.close();
  }, [item, embedded]);

  const content = (
    <div className="sheet">
      <div className="sheetbar">
        <span>{item.kind}</span>
        <button type="button" className="compact" ref={close} aria-label="Закрыть материал" onClick={onClose}>
          {embedded ? <ArrowLeft aria-hidden /> : <X aria-hidden />}
        </button>
      </div>
      <div className="panel">
        <h2>{item.title}</h2>
        {item.answer && <p>{item.answer}</p>}
        {needsSeparateProfile && (
          <p className="note">
            {item.id === "access" && userRole === "student" && "Свой пароль можно изменить в разделе «Профиль» → «Смена пароля». "}
            {item.id === "access"
              ? "Чтобы восстановить доступ по почте, откройте синтагма.рф/login в другом профиле браузера без входа и нажмите «Забыли пароль?»."
              : "Чтобы зарегистрировать другую организацию, откройте синтагма.рф/register-organization в другом профиле браузера без входа."}
          </p>
        )}
        {item.id === "access" && !user && <a className="text-link" href="/login" target={embedded ? "_blank" : undefined} rel="noreferrer">Перейти ко входу <ArrowUpRight aria-hidden /></a>}
        {item.steps && (
          <ol className="steps">
            {item.steps.map(step => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
                {step.note && <p className="note">{step.note}</p>}
                {step.screenshots?.map(image => {
                  const registration = item.id === "register-organization";
                  const figure = (
                    <figure key={image.src}>
                      <img alt={image.alt} src={image.src} loading="lazy" />
                      {image.caption && <figcaption>{registration ? "Прежний вид формы, август 2026 года. При регистрации введите реквизиты вручную." : image.caption}</figcaption>}
                    </figure>
                  );
                  return registration ? (
                    <details key={image.src} className="mt-3">
                      <summary className="cursor-pointer text-sm">Посмотреть прежний вид формы</summary>
                      {figure}
                    </details>
                  ) : figure;
                })}
              </li>
            ))}
          </ol>
        )}
        {item.action && !needsSeparateProfile && (
          <a className="btn" href={item.action.href} target={embedded ? "_blank" : undefined} rel="noreferrer">
            {item.action.label} <ArrowUpRight aria-hidden />
          </a>
        )}
        {next && <button className="text-link" type="button" onClick={() => onOpen(next)}>{next.title} <ChevronRight aria-hidden /></button>}
        <div className="sub">
          <button type="button" className="text-link" onClick={canReturn ? onBack : onClose}>
            <ArrowLeft aria-hidden /> {canReturn ? "Назад" : "К списку"}
          </button>
          <button type="button" className="text-link" onClick={onSupport}>Написать в поддержку <ChevronRight aria-hidden /></button>
        </div>
      </div>
    </div>
  );

  // The host may already be a modal. Never open a second focus trap inside it.
  if (embedded) return <section aria-label={item.title}>{content}</section>;
  return (
    <dialog
      ref={panel} aria-label={item.title}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      {content}
    </dialog>
  );
}
