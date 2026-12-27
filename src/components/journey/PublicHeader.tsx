import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import "./journey.css";
import "./publicPages.css";

const sections = [
  ["/features", "Возможности"],
  ["/rostechnadzor-courses#catalog", "Курсы"],
  ["/#pricing", "Стоимость"],
  ["/help", "Справка"],
] as const;
const more = [
  ["/about", "О нас"],
  ["/blog", "Блог"],
  ["/presentation", "Презентация"],
  ["/demonstration", "Демонстрация"],
  ["/documents", "Документы"],
  ["/install", "Установить приложение"],
  ["/whats-new", "Что нового"],
  ["/help?chat=support", "Написать в поддержку"],
] as const;

export function JourneyBrand() {
  return (
    <Link to="/" className="sj-sign" aria-label="СИНТАГМА, на главную">
      <span aria-hidden="true">Σ</span>СИНТАГМА
    </Link>
  );
}

interface PublicHeaderProps {
  controls?: ReactNode;
  backToBlog?: boolean;
  feature?: boolean;
}

/** Lightweight even on static pages. Radio and theme controls are supplied by their existing hosts. */
export function PublicHeader({ controls, backToBlog, feature }: PublicHeaderProps) {
  const { pathname, search, hash } = useLocation();
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const menu = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [pathname, search, hash]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!bar.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menu.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const link = ([to, label]: readonly [string, string]) => to === "/#pricing"
    ? <a key={to} href={to} onClick={() => setOpen(false)}>{feature && to === "/#pricing" ? "К тарифам" : label}</a>
    : <Link key={to} to={to} aria-current={to === pathname ? "page" : undefined} onClick={() => setOpen(false)}>{label}</Link>;
  return (
    <header className="sj-bar" ref={bar}>
      <div className="sj-bar-inner">
        <JourneyBrand />
        <nav className="sj-links" aria-label="Разделы сайта">
          {sections.map(link)}
        </nav>
        <button ref={menu} className="sj-more" type="button" aria-expanded={open} aria-controls="sj-site-links"
          aria-label={open ? "Закрыть меню" : "Открыть меню"} onClick={() => setOpen(value => !value)}>
          <span>Ещё <ChevronDown size={14} aria-hidden /></span>
          {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
        </button>
        <nav className="sj-drawer" id="sj-site-links" aria-label="Дополнительные разделы" hidden={!open}>
          <div className="sj-narrow-links">{sections.map(link)}</div>
          {more.map(link)}
          <Link className="sj-narrow-start" to="/register-organization">Регистрация организации <ArrowUpRight size={17} aria-hidden /></Link>
        </nav>
        <div className="sj-actions">
          {controls}
          <Link className="sj-signin" to="/login">Войти <ArrowUpRight size={15} aria-hidden /></Link>
          <Link className="sj-register" to="/register-organization">{feature ? "Попробовать" : "Начать"}</Link>
        </div>
      </div>
      {backToBlog && <div className="sj-return"><Link to="/blog">← Назад к блогу</Link></div>}
    </header>
  );
}
