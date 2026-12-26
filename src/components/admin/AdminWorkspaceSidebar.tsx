import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Activity, Bot, Briefcase, Building2, ChevronDown, Code2, Database, Ellipsis,
  FileText, Handshake, LifeBuoy, LogOut, Mail, MessageSquare, Newspaper,
  Radio, Receipt, Settings, Store, TriangleAlert, Users, Wallet,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import type { AdminSection } from "@/constants/rolePermissions";
import { useAdminUnreadChats } from "@/hooks/useAdminUnreadChats";
import { useSupportUnread } from "@/hooks/useSupportUnread";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { cn } from "@/lib/utils";
import type { AdminSidebarProps } from "./AdminSidebar";

// Only routable ordinary admin sections. The director workspace owns its navigation.
type Tab = Exclude<AdminSection, "staff" | "support-chats">;
const sections: Record<Tab, [typeof Activity, string, string]> = {
  analytics: [Activity, "Статистика", "Обзор"],
  organizations: [Building2, "Организации", "Центры"],
  users: [Users, "Пользователи", "Люди"],
  chats: [MessageSquare, "Чаты", "Чаты"],
  sales: [Briefcase, "Продажи", "Продажи"],
  marketplace: [Store, "Маркетплейс", "Магазин"],
  billing: [Receipt, "Биллинг", "Счета"],
  finance: [Wallet, "Финансы", "Финансы"],
  companies: [Database, "База компаний", "Компании"],
  documents: [FileText, "Документы", "Документы"],
  "webinars-admin": [Radio, "Вебинары", "Вебинары"],
  support: [LifeBuoy, "Поддержка", "Помощь"],
  broadcast: [Mail, "Рассылка", "Рассылка"],
  referrals: [Handshake, "Партнёры", "Партнёры"],
  content: [Newspaper, "Контент", "Контент"],
  ai: [Bot, "ИИ-провайдеры", "ИИ"],
  updates: [Newspaper, "Обновления", "Новости"],
  "client-errors": [TriangleAlert, "Ошибки клиентов", "Ошибки"],
  devtools: [Code2, "Инструменты разработки", "Разработка"],
  settings: [Settings, "Настройки", "Настройки"],
};
const tabs = Object.keys(sections) as Tab[];
const hiddenKey = "admin-sidebar-hidden";

function readHidden(): string[] {
  try {
    const raw = localStorage.getItem(hiddenKey);
    const value = raw && JSON.parse(raw);
    if (Array.isArray(value)) return value.filter(id => typeof id === "string");
  } catch { /* Use the same defaults as the personalisation panel. */ }
  return ["webinars-admin", "companies", "documents"];
}

const desktopQuery = "(min-width: 1024px)";
function listenForResize(notify: () => void) {
  const media = window.matchMedia(desktopQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

// Mount the two existing subscriptions once, only while Chats is available.
// Switching between the mobile dock and the drawer must not re-subscribe.
function WithUnreadChats({ children }: { children: (unread: number) => ReactNode }) {
  const chats = useAdminUnreadChats();
  const support = useSupportUnread();
  return <>{children(chats + support)}</>;
}

export function AdminWorkspaceSidebar(props: AdminSidebarProps) {
  const { canSeeAdminTab, loading, error } = useStaffPermissions();
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => {
    const refresh = () => setHidden(readHidden());
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === hiddenKey) refresh();
    };
    window.addEventListener("admin-sidebar-visibility-change", refresh);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("admin-sidebar-visibility-change", refresh);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const allowed = loading || error ? [] : tabs.filter(tab => !hidden.includes(tab) && canSeeAdminTab(tab));
  const menu = (unread: number) => <AdminMenu {...props} allowed={allowed} unread={unread} />;
  return allowed.includes("chats") ? <WithUnreadChats>{menu}</WithUnreadChats> : menu(0);
}

function AdminMenu({
  activeTab, setActiveTab, isMobileSidebarOpen, setIsMobileSidebarOpen, onLogout, allowed, unread,
}: AdminSidebarProps & { allowed: Tab[]; unread: number }) {
  const desktop = useSyncExternalStore(listenForResize, () => window.matchMedia(desktopQuery).matches, () => false);
  const { theme, setTheme } = useTheme();
  const primary = allowed.slice(0, 4);
  const others = allowed.slice(4);
  const secondarySelected = others.some(id => id === activeTab);
  const [expanded, setExpanded] = useState(secondarySelected);

  useEffect(() => {
    if (desktop && isMobileSidebarOpen) setIsMobileSidebarOpen(false);
  }, [desktop, isMobileSidebarOpen, setIsMobileSidebarOpen]);
  useEffect(() => {
    if (secondarySelected) setExpanded(true);
  }, [activeTab, secondarySelected]);

  const open = (id: Tab) => {
    setActiveTab(id);
    setIsMobileSidebarOpen(false);
  };
  const logout = () => {
    setIsMobileSidebarOpen(false);
    onLogout();
  };
  const badge = unread > 0 && (
    <span className="shrink-0 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-destructive-foreground"
      aria-label={"Непрочитанных сообщений " + unread}>{unread > 99 ? "99+" : unread}</span>
  );
  const row = (id: Tab) => {
    const [Icon, label] = sections[id];
    const current = activeTab === id;
    return (
      <button key={id} type="button" onClick={() => open(id)} aria-current={current ? "page" : undefined}
        className={cn("flex min-h-[46px] w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm font-medium",
          current ? "bg-[#111519] text-white dark:bg-white dark:text-black" : "hover:bg-foreground/5")}>
        <Icon aria-hidden className={cn("size-[18px] shrink-0", current && "text-cyan-300 dark:text-teal-700")} />
        <span className="min-w-0 flex-1 break-words">{label}</span>
        {id === "chats" && badge}
      </button>
    );
  };
  const themeToggle = (
    <button type="button" className="ml-2 self-start rounded-lg" aria-label="Сменить тему"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}><SigmaLogo size="sm" /></button>
  );
  const exit = (
    <button type="button" onClick={logout}
      className="mt-4 flex min-h-11 w-full shrink-0 items-center gap-3 rounded-xl px-2.5 text-sm font-medium text-destructive hover:bg-destructive/10">
      <LogOut aria-hidden className="size-[18px]" />Выйти
    </button>
  );

  if (desktop) return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-[220px] flex-col overflow-y-auto overscroll-contain border-r border-border/60 bg-[#f6f7f8] px-3 py-6 dark:bg-background">
      {themeToggle}
      <p className="mb-2 mt-9 px-2.5 text-xs text-muted-foreground">Платформа</p>
      <nav aria-label="Разделы администратора" className="flex grow flex-col gap-0.5">
        {primary.map(row)}
        {others.length > 0 && (
          <>
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(current => !current)}
              className={cn("flex min-h-[46px] items-center gap-3 rounded-xl px-2.5 text-sm font-medium hover:bg-foreground/5",
                !expanded && secondarySelected && "bg-foreground/5")}>
              <Ellipsis aria-hidden className="size-[18px]" />Ещё
              <ChevronDown aria-hidden className={cn("ml-auto size-4", expanded && "rotate-180")} />
            </button>
            {expanded && others.map(row)}
          </>
        )}
      </nav>
      {exit}
    </aside>
  );

  return (
    <>
      {!isMobileSidebarOpen && (
        <nav aria-label="Главное меню администратора" className="admin-dock fixed inset-x-0 bottom-0 z-[35] flex border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
          {primary.map(id => {
            const [Icon, label, short] = sections[id];
            const current = activeTab === id;
            return (
              <button key={id} type="button" aria-label={label} aria-current={current ? "page" : undefined} onClick={() => open(id)}
                className={cn("flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1",
                  current ? "text-[#006e7a] dark:text-cyan-300" : "text-muted-foreground")}>
                <span className="relative">
                  <Icon aria-hidden className="size-5" />
                  {id === "chats" && badge && <span className="absolute -right-3 -top-2 flex">{badge}</span>}
                </span>
                <span className="max-w-full truncate text-[clamp(9px,2.7vw,11px)] font-semibold leading-tight">{short}</span>
              </button>
            );
          })}
          <button type="button" aria-haspopup="dialog" aria-current={secondarySelected ? "page" : undefined}
            className={cn("flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold",
              secondarySelected ? "text-[#006e7a] dark:text-cyan-300" : "text-muted-foreground")}
            onClick={() => setIsMobileSidebarOpen(true)}>
            <Ellipsis aria-hidden className="size-5" />Ещё
          </button>
        </nav>
      )}
      <Sheet open={isMobileSidebarOpen} onOpenChange={setIsMobileSidebarOpen}>
        <SheetContent side="left" aria-describedby={undefined}
          className="flex w-[min(320px,90vw)] flex-col gap-3 overflow-y-auto overscroll-contain bg-[#f6f7f8] p-4 pb-[calc(16px+env(safe-area-inset-bottom))] dark:bg-background">
          <SheetTitle className="sr-only">Меню администратора</SheetTitle>
          {themeToggle}
          <nav aria-label="Разделы администратора" className="mt-3 flex grow flex-col gap-0.5">{allowed.map(row)}</nav>
          {exit}
        </SheetContent>
      </Sheet>
    </>
  );
}
