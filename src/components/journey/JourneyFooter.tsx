import "./journey.css";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, Phone, Plus, Send } from "lucide-react";
import { PLATFORM_CONTACTS } from "../../../supabase/functions/_shared/platform-support-contacts";
import { Icon, Icons } from "./Icons";

const { primaryPhone, supportEmail, ownerEmail } = PLATFORM_CONTACTS;
const newsChannels = [
  { name: "Telegram", href: "https://t.me/sintagma_rf", icon: Send },
  { name: "MAX", href: "https://max.ru/channel_sintagma_rf", icon: MessageCircle },
] as const;

const moreLinks = [
  ["/proposal/platform", "Коммерческое предложение"],
  ["/register-organization", "Регистрация организации"],
  ["#product", "Возможности"],
  ["/presentation", "Презентация"],
  ["/install", "Установить приложение"],
  ["/partner", "Партнёрам"],
  ["/blog", "Блог"],
  ["/about", "О нас"],
  ["/auto-schools", "Автошколы — Beta"],
  ["/mailing", "Email-рассылки"],
  ["/documents/user-agreement", "Пользовательское соглашение"],
  ["/documents/cookie-policy", "Cookie"],
] as const;

function FooterPanel({ title, children }: { title: string; children: React.ReactNode }) {
  const panel = useRef<HTMLDialogElement>(null);
  const more = title === "Ещё";
  useEffect(() => {
    if (!more) return;
    // Keep incoming /#mobile-app links pointing at the installation action.
    const revealApp = () => {
      if (location.hash === "#mobile-app" && panel.current && !panel.current.open) {
        panel.current.showModal();
        panel.current.querySelector<HTMLAnchorElement>("#mobile-app")?.focus();
      }
    };
    revealApp();
    window.addEventListener("hashchange", revealApp);
    return () => window.removeEventListener("hashchange", revealApp);
  }, [more]);

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => panel.current?.showModal()}>
        {title}{more && <Plus size={16} aria-hidden="true" />}
      </button>
      <dialog ref={panel} className="footer-panel" aria-label={title} onClick={event => {
        if (event.target === event.currentTarget || (event.target as Element).closest("a")) {
          event.currentTarget.close();
        }
      }}>
        <div>
          <div className="footer-panel-head">
            <h2 className="font-display">{title}</h2>
            <button type="button" aria-label="Закрыть" onClick={() => panel.current?.close()}><Icon name="cross" /></button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}

export function JourneyFooter({ subpage = false }: { subpage?: boolean } = {}) {
  return (
    <footer className="wrap">
      <nav className="footer" aria-label="Ссылки в подвале">
        <a className="brand font-display" href={subpage ? "/" : "#home"}><span className="mark" aria-hidden="true">Σ</span>СИНТАГМА</a>
        <div className="news-links" role="group" aria-label="Новости СИНТАГМЫ">
          <span aria-hidden="true">Новости</span>
          {newsChannels.map(({ name, href, icon: ChannelIcon }) => (
            <a key={name} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Новости СИНТАГМЫ в ${name}`}>
              <ChannelIcon size={16} aria-hidden="true" />
              {name}
            </a>
          ))}
        </div>
        <Link to="/rostechnadzor-courses#catalog">Магазин курсов</Link>
        <a href={subpage ? "/#pricing" : "#pricing"}>{subpage ? "Стоимость" : "Тарифы"}</a>
        <FooterPanel title="Помощь">
          <Link to="/help">Инструкции и обучение <Icon name="right" /></Link>
          <Link to="/connection-check">Проверить соединение <Icon name="right" /></Link>
          <h3>Поддержка</h3>
          <Link to="/help?chat=support">Личный чат на сайте <Icon name="right" /></Link>
          <a href={primaryPhone.href}><span>{subpage ? "Позвонить в поддержку" : primaryPhone.display}</span> <Icon name="diagonal" /></a>
          <a href={`mailto:${supportEmail}`}>{subpage ? "Написать на почту" : supportEmail} <Icon name="diagonal" /></a>
        </FooterPanel>
        <FooterPanel title="Ещё">
          {moreLinks.map(([to, label]) => to === "#product"
            ? <a key={to} href={subpage ? "/features" : to}>{label} <Icon name="right" /></a>
            : <Link key={to} id={to === "/install" ? "mobile-app" : undefined} to={to}>{label} <Icon name="right" /></Link>)}
          <a href={`mailto:${ownerEmail}`}>Контакты <Icon name="diagonal" /></a>
          <a href="https://24zxc.ru" target="_blank" rel="noopener noreferrer">Создание сайтов — 24zxc.ru <Icon name="diagonal" /></a>
        </FooterPanel>
        <a className="footer-phone" href={primaryPhone.href}>
          <Phone size={16} aria-hidden="true" /><span>{primaryPhone.display}</span>
        </a>
      </nav>
      <div className="footer-legal">
        <span>© {new Date().getFullYear()} СИНТАГМА</span>
        <a className="footer-mail" href={`mailto:${supportEmail}`}>{supportEmail}</a>
        <Link to="/documents/paid-plan-offer">Оферта</Link>
        <Link to="/documents/personal-data-policy">Персональные данные</Link>
        <Link to="/documents">Все документы</Link>
        {subpage && <Link to="/help">Помощь и обучение</Link>}
        <a href="/login">Войти <Icon name="diagonal" /></a>
      </div>
    </footer>
  );
}

export function JourneyPageFooter() {
  return <div className="sj-home sj-page-footer"><Icons /><JourneyFooter subpage /></div>;
}
