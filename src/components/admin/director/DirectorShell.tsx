import { useEffect, useState } from "react";
import {
  Activity, ArrowUpRight, BarChart3, BookOpen, Briefcase, Building2, ChevronDown, CircleHelp,
  ClipboardCheck, Database, FileText, LayoutDashboard, ListChecks, LogOut, MessageSquare,
  PanelLeftClose, Radio, Route, Settings, ShoppingBag, Users, UsersRound, UserCheck, Clock3,
} from "lucide-react";
import type { AdminTabType } from "../AdminSidebar";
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

type Props = {
  activeTab: AdminTabType; setActiveTab: (tab: AdminTabType) => void;
  isMobileSidebarOpen: boolean; setIsMobileSidebarOpen: (open: boolean) => void;
  onLogout: () => void; workspace: Workspace;
};

export function DirectorSidebar({activeTab,setActiveTab,isMobileSidebarOpen,setIsMobileSidebarOpen,onLogout,workspace}: Props) {
  const {canSeeAdminTab} = useStaffPermissions();
  const unread = useAdminUnreadChats() + useSupportUnread();
  const {report} = workspace;
  const inMore = other.some(([id]) => id === activeTab);
  const [expanded,setExpanded] = useState(inMore);
  useEffect(() => setExpanded(inMore), [inMore]);
  useEffect(() => {
    if (!isMobileSidebarOpen) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setIsMobileSidebarOpen(false); };
    window.addEventListener("keydown",close);
    return () => window.removeEventListener("keydown",close);
  }, [isMobileSidebarOpen,setIsMobileSidebarOpen]);
  const counts: Partial<Record<AdminTabType, number>> = {
    team: Object.keys(report.roles).length, decisions: report.decision ? 1 : 0, chats: unread,
  };
  const rows = (items: MenuEntry[]) => items.map(([id,label,Icon]) => {
    if (!isDirectorTab(id) && !canSeeAdminTab(id)) return null;
    return <button key={id} aria-current={activeTab === id ? "page" : undefined}
      onClick={() => {setActiveTab(id);setIsMobileSidebarOpen(false);window.scrollTo(0,0);}}>
      <Icon size={18} strokeWidth={1.8}/>{label}
      {!!counts[id] && <span className={id === "decisions" ? "ds-attention" : ""}>{counts[id]}</span>}
    </button>;
  });
  return <aside className={"ds-side " + (isMobileSidebarOpen ? "ds-open" : "")}>
    <div className="ds-brand"><b>Σ</b><div>СИНТАГМА<small>Кабинет руководителя</small></div>
      <button aria-label="Закрыть меню" className="lg:hidden ml-auto" onClick={() => setIsMobileSidebarOpen(false)}><PanelLeftClose size={20}/></button>
    </div>
    <nav aria-label="Кабинет руководителя">
      <h2>Управление</h2>{rows(main)}
      <h2>Платформа</h2>{rows(platform)}
      <button aria-expanded={expanded} onClick={() => setExpanded(v=>!v)}>
        <ChevronDown className={expanded ? "rotate-180" : ""} size={18}/>Ещё
      </button>
      {expanded && <div className="ds-more">{rows(other)}</div>}
    </nav>
    <footer><div><Clock3 size={15}/>Сводка команды</div>
      <time dateTime={report.asOf}>{new Date(report.asOf).toLocaleString("ru-RU",{timeZone:"Asia/Vladivostok",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})} · ВЛАТ</time>
      <button onClick={onLogout}><LogOut size={16}/>Выйти</button>
    </footer>
  </aside>;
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
