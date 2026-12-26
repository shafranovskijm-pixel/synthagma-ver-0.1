import { useMemo } from "react";
import { BookOpen, Building2, Ellipsis, FileText, Home, MessageCircle, ShoppingBag, Users, Menu } from "lucide-react";
import { useOrgDashboard } from "@/contexts/OrgDashboardContext";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { cn } from "@/lib/utils";
import type { TabType } from "./OrgSidebar";

interface NavItem {
  id: TabType | "__menu__";
  icon: typeof BookOpen;
  label: string;
}

export function OrgMobileBottomNav({ modern = false }: { modern?: boolean }) {
  const d = useOrgDashboard();
  const { canSeeOrgTab, loading: permissionsLoading } = useStaffPermissions();
  const activeTab = d.tabNavigation.activeTab;
  const unread = !permissionsLoading && canSeeOrgTab("chats") ? d.unreadChatsCount ?? 0 : 0;
  const menuSettings = d.dashboardSettings.menuSettings;

  const items = useMemo<NavItem[]>(() => {
    const allowed = (id: TabType) => permissionsLoading ? !modern : canSeeOrgTab(id);
    const candidates: Array<NavItem & { visible: boolean }> = [
      {
        id: "home",
        icon: Home,
        label: "Главная",
        visible: true,
      },
      {
        id: "courses",
        icon: BookOpen,
        label: "Курсы",
        visible: menuSettings.showCourses !== false && d.isEnabled("courses"),
      },
      {
        id: "students",
        icon: Users,
        label: modern ? "Группы" : "Ученики",
        visible: menuSettings.showStudents !== false && d.isEnabled("students"),
      },
      {
        id: "documents",
        icon: FileText,
        label: "Документы",
        visible: menuSettings.showDocuments === true && d.isEnabled("documents"),
      },
      {
        id: "organizations",
        icon: Building2,
        label: "Компании",
        visible: menuSettings.showCompanies === true && d.isEnabled("companies"),
      },
      { id: "chats", icon: MessageCircle, label: "Чаты", visible: true },
      {
        id: "services",
        icon: ShoppingBag,
        label: "Программы",
        visible: menuSettings.showServices !== false && d.isEnabled("services"),
      },
    ];

    // Keep unavailable shortcuts out of the bar. The full drawer retains all
    // existing workspace links, including feature checks and locked entries.
    const primary = (modern ? candidates.slice(0, 4) : candidates)
      .filter((item) => item.visible && allowed(item.id as TabType))
      .filter((item) => !modern || item.id === "home" || d.featureAccess?.ready !== false)
      .slice(0, 4)
      .map(({ visible: _visible, ...item }) => item);

    return [...primary, { id: "__menu__", icon: modern ? Ellipsis : Menu, label: modern ? "Ещё" : "Меню" }];
  }, [canSeeOrgTab, d, menuSettings, permissionsLoading, modern]);

  const activeIsInPrimary = items.some((item) => item.id !== "__menu__" && item.id === activeTab);

  const handleClick = (id: NavItem["id"]) => {
    if (id === "__menu__") {
      d.setIsMobileSidebarOpen(true);
      return;
    }
    d.tabNavigation.setActiveTab(id as TabType);
  };

  // The sidebar is the active mobile navigation surface. Hiding the bottom
  // bar prevents two competing menus from overlapping inside the same modal
  // layer and keeps the drawer visually solid and Windows-like.
  if (d.isMobileSidebarOpen) return null;

  return (
    <nav
      className={cn("lg:hidden fixed bottom-0 inset-x-0 z-40 bg-card/95 backdrop-blur-md border-t border-border shadow-[0_-4px_16px_rgba(0,0,0,0.06)]", modern && "bg-card shadow-none")}
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Главное меню"
    >
      <ul className={cn("grid h-14", modern && "h-16")} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const isActive = item.id === "__menu__" ? !activeIsInPrimary : activeTab === item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => handleClick(item.id)}
                className={cn(
                  "w-full h-full flex flex-col items-center justify-center gap-0.5 transition-colors",
                  modern && "gap-1",
                  isActive ? (modern ? "text-[#006e7a] dark:text-cyan-300" : "text-primary") : "text-muted-foreground hover:text-foreground"
                )}
                aria-current={isActive ? "page" : undefined}
                aria-label={item.label}
              >
                <span className="relative">
                  <item.icon className="w-5 h-5" strokeWidth={modern && isActive ? 2.25 : 2} />
                  {(item.id === "chats" || (modern && item.id === "__menu__")) && unread > 0 && (
                    <span className="absolute -top-1.5 -right-2 bg-destructive text-destructive-foreground text-[9px] font-bold rounded-full min-w-[16px] h-4 flex items-center justify-center px-1">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </span>
                <span className={cn("text-[10px] font-medium leading-none", modern && "text-[clamp(9px,2.7vw,11px)] font-semibold")}>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
