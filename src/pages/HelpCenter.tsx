import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowDown, ArrowLeft, ArrowUpRight, BookOpen, Building2, ChevronRight, CircleHelp, FileText,
  Files, GraduationCap, KeyRound, ListChecks, Mail, Menu, MessageCircle, Newspaper,
  ReceiptText, Search, Send, Sparkles, UserRoundPlus, UsersRound, Wifi, X,
} from "lucide-react";
import { PLATFORM_CONTACTS } from "../../supabase/functions/_shared/platform-support-contacts";
import { STUDENT_MONTHLY_QUOTA_DESCRIPTION, STUDENT_RECORDS_STORAGE_DESCRIPTION } from "@/lib/studentQuotaRules";
import { openPrivateSupport, SUPPORT_CHAT_PATH } from "@/components/support/privateSupport";
import { JourneyPageFooter } from "@/components/journey/JourneyFooter";
import { HelpReader } from "@/components/help/HelpReader";
import { indexHelp, normalizeHelp, type HelpItem } from "@/components/help/helpSearch";
import {
  documents, guides, newAnswers, quickActions, related, resources, roles, sections,
  type HelpRole, type HelpSection,
} from "@/components/help/helpTopics";
import "@/components/help/center.css";

const faqs: { id: string; q: string; a: string }[] = [
  { id: "limits", q: "Как считается лимит учеников в месяц?", a: STUDENT_MONTHLY_QUOTA_DESCRIPTION },
  { id: "storage", q: "Ограничено ли количество учеников и личных дел в базе?", a: STUDENT_RECORDS_STORAGE_DESCRIPTION },
  { id: "faq-package", q: "Как сформировать пакет документов учебной группы?", a: "Проверьте программу, часы, даты, преподавателя и слушателей. Затем откройте группу → «Документы группы» и выберите доступный вашей организации маршрут: пакет компании создаёт один договор с приложением, а пакет физического лица — отдельные договоры слушателей. После успешного сохранения договора Синтагма запускает формирование документов группы." },
  { id: "faq-contract", q: "Что делать, если договор сохранился, а документы группы не обновились?", a: "Не создавайте договор повторно. Если в карточке группы появилось предупреждение с действием повторного формирования, используйте его: оно повторно запускает только пакет группы. Если такого действия нет, сохраните текст ошибки и обратитесь к администратору." },
  { id: "faq-draft", q: "Почему документ остался черновиком?", a: "Итоговый статус доступен только при достаточных исходных данных. Например, расписанию нужны структурированные занятия, а ведомостям — результаты обучения. Откройте блок «Источники и готовность данных», заполните недостающие сведения и повторите формирование." },
  { id: "faq-beta", q: "Что означает Beta в документах группы?", a: "Beta обозначает функцию, которая продолжает проходить проверку. Ориентируйтесь на статус и предупреждения у конкретного документа: доступный формат и состав файлов зависят от шаблонов вашей организации и готовности исходных данных." },
  { id: "faq-course", q: "Как создать курс?", a: "Перейдите в раздел «Курсы» → нажмите «Создать курс». Новый курс создаётся как черновик. Добавьте уроки и материалы, сохраните изменения, проверьте предпросмотр и затем нажмите «Опубликовать курс»." },
  { id: "faq-enroll", q: "Как зачислить ученика на курс?", a: "Откройте нужный курс → вкладка «Ученики» → «Зачислить ученика». Отметьте существующих учеников и нажмите «Зачислить (N)». Для саморегистрации используется отдельный раздел «Ссылки»." },
  { id: "faq-verification", q: "Как работает видеоидентификация?", a: "Слушатель делает и подтверждает фото, после чего запись сохраняется в журнале идентификации. Организация может просмотреть статус и историю проверки. Платформа не заявляет автоматическое биометрическое сравнение фото." },
  { id: "issued", q: "Где работать с документами об обучении?", a: "Откройте общий раздел «Документы» и нужный журнал, создайте запись и проверьте доступные действия печати или экспорта. Вкладка «Документы» в карточке ученика предназначена для загрузки исходных документов: паспорта, СНИЛС и документа об образовании." },
  { id: "frdo", q: "Как подготовить данные для ФИС ФРДО?", a: "Заполните обязательные ФРДО-поля, затем используйте экспорт ДПО или ПО. Платформа формирует XLSX-файл для последующей загрузки в ФИС ФРДО; прямую отправку в реестр этот раздел не заявляет." },
  { id: "faq-cost", q: "Сколько стоит платформа?", a: "Платформа работает по подписке. Актуальные тарифы можно узнать в разделе «Тарифы» или уточнить в чате поддержки." },
  { id: "faq-brand", q: "Как настроить брендирование?", a: "Откройте меню профиля организации → «Профиль» → вкладку «Брендирование» или «Бренд. страницы входа». Загрузите логотип и настройте доступные параметры оформления." },
  { id: "faq-excel", q: "Можно ли импортировать учеников из Excel?", a: "Да. В разделе «Ученики» выберите действие «Импорт учеников» и загрузите подготовленный файл Excel или CSV. Перед подтверждением проверьте сопоставление данных в мастере импорта." },
  { id: "course-access", q: "Как ученик получает доступ к курсу?", a: "Если при создании нового аккаунта указаны email, логин и пароль, платформа пытается отправить учётные данные и показывает результат отправки. Доступ также можно передать через отдельную пригласительную ссылку либо контролируемым способом сообщить логин и пароль." },
  { id: "support", q: "Как связаться с поддержкой?", a: `Нажмите «Написать в поддержку» или напишите на ${PLATFORM_CONTACTS.supportEmail}. Срок и объём поддержки зависят от тарифа или заказа.` },
  { id: "faq-store", q: "Что такое магазин курсов?", a: "В магазине учебный центр выбирает готовые курсы. Собственные курсы СИНТАГМЫ можно получить бесплатно в пределах тарифа. Для курсов других авторов действуют условия карточки." },
  { id: "faq-promo", q: "Как работают промокоды?", a: "Откройте карточку курса → «Страница курса» → «Промокоды». Там можно создать и настроить доступные для страницы курса промокоды." },
];

const questions: HelpItem[] = [
  ...newAnswers,
  ...faqs.map(({ id, q, a }) => ({
    id, kind: "Ответ" as const, title: q, answer: a,
    action: id === "faq-cost" ? { label: "Посмотреть тарифы", href: "/#pricing" }
      : id === "faq-store" ? { label: "Открыть магазин", href: "/rostechnadzor-courses#catalog" }
      : undefined,
  })),
];
const content = { guides, faq: questions, docs: documents };
const items = [...guides, ...questions, ...documents, ...resources];
const searchHelp = indexHelp(items);
const byId = Object.fromEntries(items.map(item => [item.id, item]));
const icons: Record<string, typeof BookOpen> = {
  "register-organization": Building2, "create-course": BookOpen, "student-enrollment": UserRoundPlus,
  "create-group": UsersRound, "document-exchange": ReceiptText, "group-document-package": Files,
  "student-personal-file": GraduationCap, access: KeyRound, invite: Mail, missing: BookOpen,
  ai: Sparkles, cycle: ListChecks, check: Wifi, news: Newspaper, price: ReceiptText,
  store: BookOpen, support: MessageCircle,
};
const sectionKeys = Object.keys(sections) as HelpSection[];
const roleKeys = Object.keys(roles) as HelpRole[];

interface HelpCenterProps {
  isModal?: boolean;
  onOpenSupport?: () => void;
  embeddedFor?: HelpRole;
}

export default function HelpCenter({ isModal = false, onOpenSupport, embeddedFor }: HelpCenterProps) {
  const embedded = isModal || !!embeddedFor;
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [section, setSection] = useState<HelpSection>("guides");
  const [role, setRole] = useState<HelpRole>(embeddedFor ?? (isModal ? "center" : "all"));
  const [stack, setStack] = useState<HelpItem[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const firstHit = useRef<HTMLDivElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const materials = useRef<HTMLHeadingElement>(null);
  const launcher = useRef<HTMLElement | null>(null);
  const active = stack[stack.length - 1];
  const navigate = useNavigate();
  const matches = useMemo(() => searchHelp(query), [query]);
  const searching = Boolean(query.trim());
  const openSupport = () => {
    setStack([]);
    setMenu(false);
    onOpenSupport?.();
    if (!openPrivateSupport()) navigate(SUPPORT_CHAT_PATH);
  };
  const show = (item: HelpItem) => {
    if (!active) launcher.current = document.activeElement as HTMLElement | null;
    setStack(history => {
      const earlier = history.findIndex(other => other.id === item.id);
      return earlier < 0 ? [...history, item] : history.slice(0, earlier + 1);
    });
  };
  const closeReader = () => {
    setStack([]);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: !embedded }));
  };
  const clear = () => {
    setQuery("");
    input.current?.focus();
  };
  const browse = (key: HelpSection) => {
    setMenu(false);
    setQuery("");
    setSection(key);
    requestAnimationFrame(() => {
      materials.current?.focus({ preventScroll: true });
      materials.current?.scrollIntoView?.({ block: "start" });
    });
  };

  useEffect(() => {
    if (embedded || active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape" && menu) {
        setMenu(false);
        menuToggle.current?.focus();
      }
      if (event.key !== "/" || document.querySelector("dialog[open], [role=dialog][data-state=open]")) return;
      if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest("input,textarea,select,[role=textbox]"))) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, embedded, menu]);

  function row(item: HelpItem, short?: string, result = false) {
    const Icon = icons[item.id] ?? (item.kind === "Документ" ? FileText : CircleHelp);
    const label = short || item.title;
    const children = (
      <>
        {(result || !!short || item.kind !== "Ответ") && <span className="bigicon"><Icon aria-hidden /></span>}
        <span>
          {result && <span className="cap">{item.kind}</span>}
          {label}
          {!short && item.summary && <small>{item.summary}</small>}
        </span>
        <span className="arrow">{item.href ? <ArrowUpRight aria-hidden /> : <ChevronRight aria-hidden />}</span>
      </>
    );
    return item.href ? (
      <a key={item.id} className="row" href={item.href} target={embedded ? "_blank" : undefined} rel="noreferrer">{children}</a>
    ) : (
      <button key={item.id} className="row" type="button" aria-label={label}
        aria-haspopup={embedded ? undefined : "dialog"} onClick={() => show(item)}>{children}</button>
    );
  }

  return (
    <>
      <div className={["sg-help", embedded && "embedded", searching && "searching"].filter(Boolean).join(" ")}>
        <div hidden={embedded && !!active}>
          {!embedded && (
            <header className="hc-dark">
              <div className="bar wrap">
                <Link className="brand" to="/" aria-label="СИНТАГМА, на главную"><span className="mark" aria-hidden>Σ</span>СИНТАГМА</Link>
                <nav aria-label="Разделы справки" id="help-sections" className={menu ? "expanded" : ""}>
                  {sectionKeys.map(key => <button key={key} type="button" onClick={() => browse(key)}>{sections[key]}</button>)}
                  <button type="button" onClick={openSupport}>Поддержка</button>
                </nav>
                <aside>
                  <Link to="/login" className="pill">Войти <ArrowUpRight aria-hidden /></Link>
                  <button type="button" ref={menuToggle} className="compact menu" aria-controls="help-sections"
                    aria-label={menu ? "Закрыть меню" : "Открыть меню"} aria-expanded={menu} onClick={() => setMenu(!menu)}>
                    {menu ? <X aria-hidden /> : <Menu aria-hidden />}
                  </button>
                </aside>
              </div>
            </header>
          )}
          <section aria-label="Справочный центр" className="hc-dark hero">
            <div className="wrap stage">
              <div className="intro">
                <p className="eyebrow">
                  {!embedded && window.history.state?.idx > 0 && (
                    <button className="return-link" type="button" onClick={() => navigate(-1)}>
                      <ArrowLeft aria-hidden /> Назад
                    </button>
                  )}
                  Справочный центр
                </p>
                {embedded
                  ? <h2 className="page-title">Чем <span className="accent">помочь?</span></h2>
                  : <h1 className="page-title">Чем <span className="accent">помочь?</span></h1>}
                <form role="search" className="search" onSubmit={event => {
                  event.preventDefault();
                  if (searching) firstHit.current?.querySelector<HTMLElement>("button,a,h2")?.focus();
                  else input.current?.focus();
                }}>
                  <button type="submit" className="go" aria-label="Найти"><Search aria-hidden /></button>
                  <input ref={input} type="search" autoComplete="off" autoCapitalize="off" enterKeyHint="search" maxLength={160}
                    aria-label="Поиск по инструкциям и вопросам" placeholder="Например, как создать курс"
                    value={query} onChange={event => setQuery(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Escape" && query) {
                        event.preventDefault();
                        event.stopPropagation();
                        clear();
                      }
                    }} />
                  {!query && !embedded && <kbd aria-hidden>/</kbd>}
                  {query && <button className="clear" type="button" aria-label="Очистить поиск" onClick={clear}><X aria-hidden /></button>}
                </form>
                <div className="suggest" role="group" aria-label="Быстрый поиск">
                  {["Вход", "Курсы", "Документы", "Тарифы"].map(text => (
                    <button key={text} type="button" aria-pressed={normalizeHelp(query) === normalizeHelp(text)}
                      onClick={() => setQuery(text)}>{text}</button>
                  ))}
                </div>
              </div>
              {!embedded && !searching && <div className="art"><img src="/journey/sigma.png" width={1254} height={1254} alt="" /></div>}
            </div>
          </section>
          <div className="bodywrap">
            <p className="sr-only" role="status">{searching ? "Найдено материалов " + matches.length : ""}</p>
            {searching ? (
              <section className="result" aria-label="Результаты поиска">
                <div className="center between result-head">
                  <h2>{matches.length ? "Найдено · " + matches.length : "Ничего не нашли"}</h2>
                  <button type="button" className="text-link" onClick={clear}>Сбросить <X aria-hidden /></button>
                </div>
                <div ref={firstHit} className="rows">
                  {matches.length ? matches.map(item => row(item, undefined, true)) : (
                    <div className="empty" data-testid="help-empty">
                      <p>Попробуйте «вход», «курс» или «документы». Если вопрос срочный, напишите в поддержку.</p>
                      <button type="button" className="text-link" onClick={openSupport}>Задать вопрос в личном чате <ChevronRight aria-hidden /></button>
                    </div>
                  )}
                </div>
                <div className="center after">
                  <button type="button" className="btn" onClick={openSupport}><MessageCircle aria-hidden /> Написать в поддержку</button>
                  <button type="button" className="text-link" onClick={() => browse("guides")}>Ко всем материалам <ArrowDown aria-hidden /></button>
                </div>
              </section>
            ) : (
              <>
                <section className="fastwrap">
                  <div className="quick">
                    <h2>Частые задачи</h2>
                    <div className="roles" role="group" aria-label="Кому нужна помощь">
                      {roleKeys.map(key => <button key={key} type="button" aria-pressed={role === key} onClick={() => setRole(key)}>{roles[key]}</button>)}
                    </div>
                    <div className="rows">{quickActions[role].map(([id, title]) => row(byId[id], title))}</div>
                  </div>
                  <aside className="assist">
                    <div className="talk-icon"><MessageCircle aria-hidden /></div>
                    <h3 className="display">Нужна помощь?</h3>
                    <p>Напишите, на каком шаге возник вопрос. Поддержка ответит в том же чате.</p>
                    <button type="button" className="btn cyan" onClick={openSupport}>Написать в поддержку <ChevronRight aria-hidden /></button>
                    <a className="txt" href="https://t.me/ZXCRU24_bot?start=sintagma_support" target="_blank" rel="noopener noreferrer">
                      <Send aria-hidden /> В личный чат Telegram <ArrowUpRight aria-hidden />
                    </a>
                  </aside>
                </section>
                <section className="library">
                  <h2 tabIndex={-1} ref={materials}>Все материалы</h2>
                  <div className="sections" role="group" aria-label="Вид материалов">
                    {sectionKeys.map(key => <button key={key} type="button" aria-pressed={section === key}
                      onClick={() => setSection(key)}>{sections[key]}</button>)}
                  </div>
                  <div className="liblist">{content[section].map(item => row(item))}</div>
                  <div className="utility">
                    <Link to="/whats-new" target={embedded ? "_blank" : undefined} rel="noreferrer" className="text-link">Что нового <ArrowUpRight aria-hidden /></Link>
                    <Link to="/connection-check" target={embedded ? "_blank" : undefined} rel="noreferrer" className="text-link">Проверить подключение <Wifi aria-hidden /></Link>
                    <a className="text-link" href={"mailto:" + PLATFORM_CONTACTS.supportEmail}>{PLATFORM_CONTACTS.supportEmail}</a>
                    {!embedded && <button type="button" className="text-link" onClick={openSupport}>Написать в поддержку <MessageCircle aria-hidden /></button>}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
        {active && <HelpReader item={active} next={byId[related[active.id]]} embedded={embedded}
          canReturn={stack.length > 1} onBack={() => setStack(s => s.slice(0, -1))} onClose={closeReader}
          onOpen={show} onSupport={openSupport} />}
      </div>
      {!embedded && <JourneyPageFooter />}
    </>
  );
}
