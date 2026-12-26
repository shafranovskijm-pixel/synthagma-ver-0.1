import { useEffect, useId, useRef, useState } from "react";
import {
  Activity, ArrowUpRight, BarChart3, BookOpen, Briefcase, Building2, ChevronDown, CircleHelp,
  ClipboardCheck, Database, FileText, LayoutDashboard, ListChecks, LogOut, MessageSquare,
  PanelLeftClose, Radio, Route, Settings, ShoppingBag, Users, UsersRound, UserCheck, Clock3,
  Ellipsis, Wallet, Receipt, Sparkles, Megaphone, Gift, Wrench, Bug, Bell,
} from "lucide-react";
import type { AdminTabType } from "../AdminSidebar";
import type { WorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { useAdminUnreadChats } from "@/hooks/useAdminUnreadChats";
import { useSupportUnread } from "@/hooks/useSupportUnread";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isDirectorTab, type Workspace } from "./directorWorkspace";
import "./director-shell.css";

type MenuEntry = [AdminTabType, string, typeof Activity];
const main: MenuEntry[] = [
  ["director","Обзор", LayoutDashboard], ["decisions","Решения",ClipboardCheck],
  ["team","Команда", UsersRound], ["roadmap","Цели и план",Route], ["tasks","Задачи",ListChecks],
];
const platform: MenuEntry[] = [
  ["organizations","Организации",Building2], ["users","Пользователи",Users],
  ["activity","Активность", Activity], ["chats","Чаты",MessageSquare],
];
const other: MenuEntry[] = [
  ["analytics","Аналитика",BarChart3], ["marketplace","Маркетплейс",ShoppingBag],
  ["sales","Продажи",Briefcase], ["webinars-admin","Вебинары",Radio],
  ["companies","База компаний",Database], ["documents","Документы",FileText],
  ["support","Поддержка",CircleHelp], ["content","Контент",BookOpen], ["settings","Настройки",Settings],
];

// All targets already exist in AdminDashboard. The private menu only mounts
// after its RPC succeeds. The platform entries still go through canSeeAdminTab.
const additional: MenuEntry[] = [
  ["billing","Биллинг",Receipt], ["finance","Финансы",Wallet], ["ai","ИИ-провайдеры",Sparkles],
  ["broadcast","Рассылка",Megaphone], ["referrals","Партнёры",Gift], ["updates","Обновления",Bell],
  ["client-errors","Ошибки клиентов",Bug], ["devtools","Инструменты разработки",Wrench],
];
const primaryOrder: AdminTabType[] = ["director","organizations","users","decisions"];
const modernItems = [...main, ...platform, ...other, ...additional];
const shortLabel: Partial<Record<AdminTabType,string>> = { organizations: "Центры", users: "Люди" };

function hiddenShortcuts(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("admin-sidebar-hidden") || "[]");
    return Array.isArray(stored) ? stored : [];
  } catch { return []; }
}

type Props = {
  activeTab: AdminTabType; setActiveTab: (tab: AdminTabType) => void;
  isMobileSidebarOpen: boolean; setIsMobileSidebarOpen: (open: boolean) => void;
  onLogout: () => void; workspace: Workspace; mode?: WorkspaceMode;
};

export function DirectorSidebar({activeTab,setActiveTab,isMobileSidebarOpen,setIsMobileSidebarOpen,onLogout,workspace,mode}: Props) {
  const {canSeeAdminTab} = useStaffPermissions();
  const unread = useAdminUnreadChats() + useSupportUnread();
  const {report} = workspace;
  const modern = !!mode?.modern;
  const menuId = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const [hidden, setHidden] = useState(hiddenShortcuts);
  useEffect(() => {
    if (!modern) return;
    const sync = () => setHidden(hiddenShortcuts());
    sync();
    window.addEventListener("admin-sidebar-visibility-change", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("admin-sidebar-visibility-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, [modern]);
  // Hidden shortcuts move into More instead of becoming unreachable.
  const primary = primaryOrder.filter(id => isDirectorTab(id) || !hidden.includes(id));
  const shortcuts = modernItems.filter(([id]) => primary.includes(id))
    .sort(([a],[b]) => primary.indexOf(a) - primary.indexOf(b));
  const more = modern ? modernItems.filter(([id]) => !primary.includes(id)) : other;
  const inMore = more.some(([id]) => id === activeTab);
  const [expanded,setExpanded] = useState(inMore);
  useEffect(() => setExpanded(inMore), [inMore, modern, activeTab]);
  useEffect(() => {
    if (!isMobileSidebarOpen) return;
    if (modern) closeButton.current?.focus();
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setIsMobileSidebarOpen(false); };
    window.addEventListener("keydown",close);
    return () => window.removeEventListener("keydown",close);
  }, [isMobileSidebarOpen,setIsMobileSidebarOpen,modern]);
  const counts: Partial<Record<AdminTabType, number>> = {
    team: Object.keys(report.roles).length, decisions: report.decision ? 1 : 0, chats: unread,
  };
  const rows = (items: MenuEntry[], mobile = false) => items.map(([id,label,Icon]) => {
    if (!isDirectorTab(id) && !canSeeAdminTab(id)) return null;
    return <button key={id} type="button" aria-current={activeTab === id ? "page" : undefined}
      onClick={() => {setActiveTab(id);setIsMobileSidebarOpen(false);window.scrollTo(0,0);}}>
      <Icon size={18} strokeWidth={1.8} aria-hidden />{mobile ? shortLabel[id] ?? label : label}
      {!!counts[id] && <span className={id === "decisions" ? "ds-attention" : ""}>{counts[id]}</span>}
    </button>;
  });
  const chatCount = modern && canSeeAdminTab("chats") ? unread : 0;
  return <>
  <aside id={menuId} className={"ds-side " + (isMobileSidebarOpen ? "ds-open " : "") + (modern ? "ds-modern" : "")}>
    <div className="ds-brand"><b>Σ</b><div>СИНТАГМА<small>Кабинет руководителя</small></div>
      <button ref={closeButton} aria-label="Закрыть меню" className="lg:hidden ml-auto" onClick={() => setIsMobileSidebarOpen(false)}><PanelLeftClose size={20}/></button>
    </div>
    <nav aria-label="Кабинет руководителя">
      {modern ? <><h2>Платформа</h2>{rows(shortcuts)}</> : <>
        <h2>Управление</h2>{rows(main)}
        <h2>Платформа</h2>{rows(platform)}
      </>}
      <button aria-expanded={expanded} onClick={() => setExpanded(v=>!v)}>
        <ChevronDown className={expanded ? "rotate-180" : ""} size={18}/>Ещё
        {!expanded && chatCount > 0 && <span aria-label="Непрочитанные сообщения">{chatCount}</span>}
      </button>
      {expanded && <div className="ds-more">{rows(more)}</div>}
    </nav>
    <footer><div><Clock3 size={15}/>Сводка команды</div>
      <time dateTime={report.asOf}>{new Date(report.asOf).toLocaleString("ru-RU",{timeZone:"Asia/Vladivostok",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})} · ВЛАТ</time>
      <button onClick={onLogout}><LogOut size={16}/>Выйти</button>
    </footer>
  </aside>
  {modern && (
    <nav className="ds-dock" aria-label="Быстрые разделы" >
      {rows(shortcuts, true)}
      <button type="button" aria-expanded={isMobileSidebarOpen} aria-controls={menuId}
        aria-current={inMore ? "page" : undefined}
        onClick={() => { setExpanded(true); setIsMobileSidebarOpen(true); }}>
        <Ellipsis size={18} aria-hidden />Ещё
        {chatCount > 0 && <span aria-label="Непрочитанные сообщения">{chatCount}</span>}
      </button>
    </nav>
  )}
  </>;
}

export function OverviewMetrics({workspace,onSelect}: {workspace: Workspace;onSelect:(target:string)=>void}) {
  const {metrics:m} = workspace;
  const cards = [
    {label:"Организации",value:m.organizations,to:"organizations",icon:Building2,caption:"Открыть список"},
    {label:"Пользователи",value:m.profiles,to:"users",icon:Users,caption:"Профили на платформе"},
    {label:"Вход за 24 часа",value:m.day,to:"activity&visits=day",icon:UserCheck,caption:"За 7 суток · " + m.week.toLocaleString("ru-RU")},
    {label:"За 5 минут",value:m.recent,to:"activity&visits=recent",icon:Activity,caption:"Отмечено посещение"},
  ];
  return <section aria-label="Использование платформы" className="ds-metrics">
    <div className="ds-metatitle"><h2>Платформа</h2><small>Обновлено в {new Date(workspace.asOf).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</small></div>
    <div className="ds-cards">{cards.map(({label,to,value,icon:Icon,caption}) =>
      <button key={to} onClick={() => onSelect(to)}>
        <span><Icon size={17}/>{label}<ArrowUpRight size={16}/></span>
        <strong>{value.toLocaleString("ru-RU")}</strong>
        <small>{caption}</small>
      </button>)}</div>
  </section>;
}
