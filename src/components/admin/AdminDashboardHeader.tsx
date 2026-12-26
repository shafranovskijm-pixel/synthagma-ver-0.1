import { Menu, Bell, User, LogOut, Settings, FileText, Sparkles, HelpCircle, SunMoon, MessageSquare, Check, Gift, RefreshCw } from "lucide-react";
import { RadioPlayerButton, RestoreRadio } from "@/components/radio/RadioPlayerButton";
import { WorkspaceSwitch, type WorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { Button } from "@/components/ui/button";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useTheme } from "next-themes";
import { formatDistanceToNow } from "date-fns";
import { ru } from "date-fns/locale";
import type { AdminTabType } from "./AdminSidebar";
import { HelpCenterDialog, useHelpCenterDialog } from "@/components/shared/HelpCenterDialog";
import { HeroBannerSwiper } from "@/components/shared/HeroBannerSwiper";
import { AccountSettingsMenuItem } from "@/components/account/AccountSettingsLink";
import { directorTitles } from "./director/directorWorkspace";

interface AdminDashboardHeaderProps {
  mode?: WorkspaceMode;
  canSeeAdminTab?: (tab: AdminTabType) => boolean;
  compact?: boolean;
  activeTab: AdminTabType;
  setActiveTab: (tab: AdminTabType) => void;
  userEmail?: string;
  onLogout: () => void;
  onMobileMenuOpen: () => void;
  notifications: any[];
  unreadCount: number;
  onMarkAllRead: () => void;
  onNotificationClick?: (notification: any) => void;
  onNotificationRetry?: (notification: any, action?: "retry" | "confirm") => void;
  retryingNotificationId?: string | null;
  branding: {
    coverUrl: string | null;
    logoUrl: string | null;
    customName: string;
    customSubtitle: string;
    coverPosition: string;
  };
  onCoverUpload?: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const TAB_TITLES: Record<AdminTabType, string> = {
  ...directorTitles,
  analytics: "Аналитика",
  organizations: "Организации",
  marketplace: "Маркетплейс",
  sales: "Продажи",
  billing: "Биллинг",
  finance: "Финансы",
  ai: "ИИ-провайдеры",
  broadcast: "Рассылка",
  chats: "Чаты",
  "support-chats": "Чаты",
  referrals: "Партнёры",
  users: "Пользователи",
  content: "Контент",
  support: "Поддержка",
  devtools: "Developer Tools",
  updates: "Обновления",
  settings: "Настройки",
  "webinars-admin": "Вебинары",
  staff: "Сотрудники",
  "client-errors": "Ошибки клиентов",
  companies: "База компаний",
  documents: "Документы Синтагмы" };

function getInitials(email?: string): string {
  return (email || "A")[0].toUpperCase();
}

export function AdminDashboardHeader({
  mode,
  canSeeAdminTab = () => true,
  compact = false,
  activeTab,
  setActiveTab,
  userEmail,
  onLogout,
  onMobileMenuOpen,
  notifications,
  unreadCount,
  onMarkAllRead,
  onNotificationClick,
  onNotificationRetry,
  retryingNotificationId,
  branding,
}: AdminDashboardHeaderProps) {
  const { theme, setTheme } = useTheme();
  const toggleTheme = () => setTheme(theme === "dark" ? "light" : "dark");
  const helpDialog = useHelpCenterDialog();

  const displayName = branding.customName || "СИНТАГМА";
  const initials = getInitials(userEmail);

  return (
    <>
    <header className={`sticky top-0 z-30 bg-card border-b border-border ${compact ? "ds-header" : ""}`}>
      {/* Top bar */}
      <div className="flex items-center justify-between gap-1 px-2 sm:px-4 lg:px-6 h-14">
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <button aria-label="Открыть меню" onClick={onMobileMenuOpen} className="lg:hidden p-2 rounded-lg hover:bg-secondary">
            <Menu className="w-5 h-5" />
          </button>
          {compact ? <h1 className="ds-headline truncate" title={TAB_TITLES[activeTab]}>{TAB_TITLES[activeTab]}</h1> : <div className="flex min-w-0 items-center gap-2.5">
            {branding.logoUrl ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button aria-label="Сменить тему" onClick={toggleTheme} className="shrink-0 hover:opacity-80 transition-opacity">
                    <img src={branding.logoUrl} alt="Logo" className="w-8 h-8 object-contain rounded-lg" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Сменить тему</TooltipContent>
              </Tooltip>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button aria-label="Сменить тему" onClick={toggleTheme} className="shrink-0 hover:opacity-80 transition-opacity">
                    <SigmaLogo size="sm" showText={false} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Сменить тему</TooltipContent>
              </Tooltip>
            )}
            <div className="hidden min-w-0 sm:block">
              <span className="block truncate font-display font-bold text-sm">{displayName}</span>
              <span className="text-[11px] text-muted-foreground block truncate -mt-0.5">{mode?.modern ? TAB_TITLES[activeTab] : "Администратор"}</span>
            </div>
          </div>}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2.5">
          {mode?.modern && canSeeAdminTab("chats") && (
            <button type="button" aria-label="Открыть чаты" className="p-2 rounded-lg hover:bg-secondary" onClick={() => setActiveTab("chats")}>
              <MessageSquare aria-hidden className="size-5" />
            </button>
          )}
          {/* Radio */}
          {(!compact || mode?.modern) && <RadioPlayerButton />}

          {/* Notifications */}
          <Popover>
            <PopoverTrigger asChild>
              <button className="p-2 rounded-lg hover:bg-secondary relative" title="Уведомления">
                <Bell className="w-5 h-5 text-muted-foreground" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 bg-destructive text-destructive-foreground text-[10px] font-bold rounded-full flex items-center justify-center min-w-[18px] h-[18px]">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1rem)] p-0">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <p className="text-sm font-semibold">Уведомления</p>
                {unreadCount > 0 && (
                  <Button variant="ghost" size="sm" className="text-xs h-7" onClick={onMarkAllRead}>
                    <Check className="w-3 h-3 mr-1" />
                    Прочитать все
                  </Button>
                )}
              </div>
              <ScrollArea className="max-h-80">
                {notifications.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">Нет уведомлений</p>
                ) : (
                  notifications.map(n => (
                    <div
                      key={n.id}
                      className={`px-4 py-3 border-b border-border last:border-0 ${!n.is_read ? "bg-primary/5" : ""} ${onNotificationClick ? "cursor-pointer hover:bg-muted/50 transition-colors" : ""}`}
                      onClick={() => onNotificationClick?.(n)}
                    >
                      <p className="text-sm font-medium">{n.title}</p>
                      {n.message && <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{n.message}</p>}
                      {n.type === "demo_request_delivery" &&
                        ["failed", "pending", "sending"].includes(n.metadata?.telegram_status) &&
                        onNotificationRetry && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {n.metadata?.telegram_status !== "failed" && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                disabled={retryingNotificationId === n.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onNotificationRetry(n, "confirm");
                                }}
                              >
                                Уже доставлено
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              disabled={retryingNotificationId === n.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                onNotificationRetry(n, "retry");
                              }}
                            >
                              <RefreshCw className={`mr-1 h-3 w-3 ${retryingNotificationId === n.id ? "animate-spin" : ""}`} />
                              {n.metadata?.telegram_status === "failed"
                                ? "Повторить Telegram"
                                : "Не найдено — повторить"}
                            </Button>
                          </div>
                        )}
                      <p className="text-[10px] text-muted-foreground mt-1">
                        {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ru })}
                      </p>
                    </div>
                  ))
                )}
              </ScrollArea>
            </PopoverContent>
          </Popover>

          {/* Profile avatar */}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button aria-label="Меню профиля" className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/15 text-primary hover:bg-primary/25 hover:scale-105 transition-all font-bold text-sm">
                    {initials}
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>Профиль</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-60 max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto rounded-xl">
              {mode && <WorkspaceSwitch mode={mode} menu />}
              <DropdownMenuItem onSelect={toggleTheme} className="gap-2 py-2.5">
                <SunMoon className="size-4" />Сменить тему
              </DropdownMenuItem>
              {(!compact || mode?.modern) && <RestoreRadio menu />}
              <AccountSettingsMenuItem />
              {canSeeAdminTab("settings") && <>
              <DropdownMenuItem onClick={() => setActiveTab("settings")} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <User className="w-4 h-4" />
                Профиль
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab("settings")} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <Settings className="w-4 h-4" />
                Настройки
              </DropdownMenuItem>
              </>}
              {canSeeAdminTab("billing") && <DropdownMenuItem onClick={() => setActiveTab("billing")} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <FileText className="w-4 h-4" />
                Документооборот
              </DropdownMenuItem>}
              {canSeeAdminTab("referrals") && <DropdownMenuItem onClick={() => setActiveTab("referrals")} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <Gift className="w-4 h-4" />
                Партнёры
              </DropdownMenuItem>}
              {canSeeAdminTab("updates") && <DropdownMenuItem onClick={() => setActiveTab("updates")} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <Sparkles className="w-4 h-4" />
                Что нового?
              </DropdownMenuItem>}
              <DropdownMenuItem onClick={() => helpDialog.setOpen(true)} className="rounded-lg gap-2.5 py-2.5 focus:bg-primary/10 focus:text-primary">
                <HelpCircle className="w-4 h-4" />
                Помощь
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout} className="rounded-lg gap-2.5 py-2.5 text-destructive focus:bg-destructive/10 focus:text-destructive">
                <LogOut className="w-4 h-4" />
                Выйти
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Hero banner with theme swiper */}
      {!compact && !mode?.modern && <><HeroBannerSwiper>
        <div className="absolute bottom-4 left-6 flex items-end gap-3 z-10">
          {branding.logoUrl && (
            <img src={branding.logoUrl} alt="" className="w-12 h-12 rounded-xl object-contain bg-white/90 p-1 shadow-md" />
          )}
          <div className="text-white">
            <h2 className="text-lg lg:text-2xl font-bold drop-shadow-md leading-tight">{displayName}</h2>
            {branding.customSubtitle && <p className="text-xs lg:text-sm opacity-80 mt-0.5">{branding.customSubtitle}</p>}
          </div>
        </div>
      </HeroBannerSwiper>

      {/* Sub-header: page title */}
      <div className="flex items-center px-4 lg:px-6 h-12 border-t border-border/50 bg-card/95 backdrop-blur-sm">
        <h1 className="font-display text-base font-semibold text-foreground/80">
          {TAB_TITLES[activeTab] || ""}
        </h1>
      </div></>}
    </header>
    <HelpCenterDialog open={helpDialog.open} onOpenChange={helpDialog.setOpen} />
    </>
  );
}
