import { User, LogOut, Sparkles, HelpCircle, Car, MessageCircle } from "lucide-react";
import { WorkspaceSwitch, type WorkspaceMode } from "@/components/workspace/WorkspaceMode";
import { useThemeEnforcement } from "@/hooks/useThemeEnforcement";
import { isSharedThemeEnforced } from "@/lib/themePreferences";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SigmaLogo } from "@/components/ui/SigmaLogo";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { AccountSettingsMenuItem } from "@/components/account/AccountSettingsLink";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RadioPlayerButton, RestoreRadio } from "@/components/radio/RadioPlayerButton";
import { AnnouncementsBell } from "@/components/shared/AnnouncementsBell";
import { StudentNotifications } from "@/components/student/StudentNotifications";
import { useAuth } from "@/hooks/useAuth";
import { useTheme } from "next-themes";

interface StudentHeaderProps {
  mode?: WorkspaceMode;
  onChat?: () => void;
  fullName: string | null;
  orgName: string | null;
  organizationId?: string | null;
  notificationsEnabled?: boolean;
  logoUrl?: string;
  onLogout: () => void;
  setTheme: (t: string) => void;
  pendingCount: number;
  /** Human-readable list of pending actions, used in the badge tooltip. */
  pendingReasons?: string[];
  isVideoIdentified: boolean;
  showAchievements: boolean;
  showRadio?: boolean;
  showAnnouncements?: boolean;
  showDrivingSchool?: boolean;

  onShowVideoId: () => void;
  onShowConsent: () => void;
  onShowDocs: () => void;
  onShowAchievements: () => void;
  onProfileClick?: () => void;
}

export function StudentHeader({
  mode, onChat,
  fullName, orgName, organizationId, notificationsEnabled = true, logoUrl, onLogout, setTheme,
  pendingCount, pendingReasons, isVideoIdentified, showAchievements, showRadio = false, showAnnouncements = false,
  onShowVideoId, onShowConsent, onShowDocs, onShowAchievements,
  onProfileClick, showDrivingSchool = false,
}: StudentHeaderProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { theme: currentTheme, setTheme: setAppTheme } = useTheme();
  const enforced = useThemeEnforcement();
  const themeLabel = enforced ? "Оформление задаётся организацией" : "Сменить тему";
  const toggleTheme = () => { if (!isSharedThemeEnforced()) setAppTheme(currentTheme === "dark" ? "light" : "dark"); };
  const initials = fullName
    ? fullName.split(" ").slice(0, 2).map(n => n[0]).join("").toUpperCase()
    : "У";

  const goToProfile = () => {
    if (onProfileClick && pendingCount === 0) {
      onProfileClick();
      return;
    }
    if (pendingCount > 0) {
      navigate("/student/profile?section=documents");
    } else if (onProfileClick) {
      onProfileClick();
    } else {
      navigate("/student/profile");
    }
  };

  const reasonsTooltip = pendingCount > 0
    ? (pendingReasons && pendingReasons.length > 0
        ? `${pendingCount} ${pendingCount === 1 ? "действие требует" : "действия требуют"} внимания: ${pendingReasons.join(", ")}`
        : "Требуются документы")
    : null;

  return (
    <header className="h-16 bg-card border-b border-border flex items-center justify-between px-3 sm:px-6 lg:px-12 shrink-0 gap-1">
      <div className="flex items-center min-w-0 gap-3">
        {logoUrl ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={toggleTheme} aria-label={themeLabel} disabled={enforced} className="hover:opacity-80 transition-opacity">
                <img src={logoUrl} alt="Логотип" className="size-8 object-contain" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{themeLabel}</TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <button onClick={toggleTheme} aria-label={themeLabel} disabled={enforced} className="hover:opacity-80 transition-opacity">
                <SigmaLogo size="sm" showText={false} />
                <span className="sr-only">СИНТАГМА</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{themeLabel}</TooltipContent>
          </Tooltip>
        )}
        {orgName && <span className="text-sm font-medium text-muted-foreground hidden sm:block truncate">{orgName}</span>}
      </div>

      <div className="flex items-center gap-1 lg:gap-3 shrink-0">
        {mode?.modern && onChat && (
          <button type="button" aria-label="Открыть чат учебного центра" onClick={onChat}
            className="grid size-9 place-items-center rounded-full border border-border hover:bg-secondary">
            <MessageCircle className="size-4" />
          </button>
        )}
        {/* Radio */}
        {showRadio && <RadioPlayerButton />}


        {/* Новости платформы — скрыто по умолчанию */}
        {showAnnouncements && <AnnouncementsBell />}


        {/* Personal notifications */}
        {notificationsEnabled && user?.id && <StudentNotifications userId={user.id} organizationId={organizationId} />}

        {/* Profile dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button aria-label="Меню профиля" className="flex items-center gap-3 hover:bg-secondary rounded-lg px-1 lg:px-3 py-2 transition-colors relative">
              <Avatar className="w-10 h-10">
                <AvatarFallback className="bg-primary/10 text-primary text-sm font-semibold">{initials}</AvatarFallback>
              </Avatar>
              {pendingCount > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={reasonsTooltip || "Требуются документы"}
                      onClick={(e) => { e.stopPropagation(); navigate("/student/profile?section=documents"); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          e.stopPropagation();
                          navigate("/student/profile?section=documents");
                        }
                      }}
                      className="absolute top-0 left-7 w-5 h-5 rounded-full bg-destructive text-destructive-foreground text-[10px] flex items-center justify-center font-bold cursor-pointer hover:scale-110 transition-transform"
                    >
                      {pendingCount}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">{reasonsTooltip}</TooltipContent>
                </Tooltip>
              )}
              <span className="text-sm font-medium hidden lg:block max-w-[16vw] truncate">{fullName || "Ученик"}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <div className="px-3 py-2">
              <p className="text-sm font-medium break-words">{fullName || "Ученик"}</p>
              <p className="text-xs text-muted-foreground">Слушатель</p>
            </div>
            <DropdownMenuSeparator />

            <DropdownMenuItem onClick={goToProfile}>
              <User className="w-4 h-4 mr-2" />
              Мой профиль
              {pendingCount > 0 && (
                <span className="ml-auto w-5 h-5 rounded-full bg-amber-500 text-white text-[10px] flex items-center justify-center font-bold">
                  {pendingCount}
                </span>
              )}
            </DropdownMenuItem>

            {showDrivingSchool && (
              <DropdownMenuItem onClick={() => navigate("/driving-school")}>
                <Car className="w-4 h-4 mr-2" />
                Автошкола
              </DropdownMenuItem>
            )}

            {mode && <WorkspaceSwitch mode={mode} menu />}
            {showRadio && <RestoreRadio menu />}
            <AccountSettingsMenuItem />
            <DropdownMenuItem onClick={() => navigate("/student/whats-new")}>
              <Sparkles className="w-4 h-4 mr-2" />
              Что нового?
            </DropdownMenuItem>

            <DropdownMenuItem onClick={() => navigate("/help")}>
              <HelpCircle className="w-4 h-4 mr-2" />
              Помощь
            </DropdownMenuItem>

            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onLogout} className="text-destructive">
              <LogOut className="w-4 h-4 mr-2" />
              Выйти
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
