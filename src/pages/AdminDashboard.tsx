import { invoiceOutputNotificationHref } from '@/lib/invoices/invoiceOutput';
import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { ArrowDown } from "lucide-react";
import { WorkspaceHero } from "@/components/workspace/WorkspaceHero";
import { useWorkspaceMode } from "@/components/workspace/WorkspaceMode";
import "@/components/workspace/navigation.css";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useUrlQueryState } from "@/hooks/useUrlNavigation";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { AdminSidebar, type AdminTabType } from "@/components/admin/AdminSidebar";
import { AdminDashboardHeader } from "@/components/admin/AdminDashboardHeader";
import { AdminDashboardFooter } from "@/components/admin/AdminDashboardFooter";
import { OrganizationsManager } from "@/components/admin/OrganizationsManager";
import { UsersManager } from "@/components/admin/UsersManager";
import { lazyWithRetry } from "@/utils/lazyWithRetry";
import { LazyLoadFallback } from "@/components/LazyLoadFallback";
import { directorTitles, isDirectorTab, useDirectorWorkspace, type DirectorTab } from "@/components/admin/director/directorWorkspace";
import { DirectorSidebar, OverviewMetrics } from "@/components/admin/director/DirectorShell";

const DirectorReport = lazyWithRetry(() => import("@/components/admin/director/DirectorReport").then(m => ({ default: m.DirectorReport })));
const DirectorActivity = lazyWithRetry(() => import("@/components/admin/director/DirectorActivity").then(m => ({ default: m.DirectorActivity })));

// Tяжёлые редко открываемые вкладки — грузим динамически
const AdminAnalytics = lazyWithRetry(() => import("@/components/admin/AdminAnalytics").then(m => ({ default: m.AdminAnalytics })));
const AdminMarketplaceManager = lazyWithRetry(() => import("@/components/admin/AdminMarketplaceManager").then(m => ({ default: m.AdminMarketplaceManager })));
const SupportRequestsManager = lazyWithRetry(() => import("@/components/admin/SupportRequestsManager").then(m => ({ default: m.SupportRequestsManager })));
const AdminSettings = lazyWithRetry(() => import("@/components/admin/AdminSettings").then(m => ({ default: m.AdminSettings })));
const BlogManager = lazyWithRetry(() => import("@/components/admin/BlogManager").then(m => ({ default: m.BlogManager })));
const DevToolsPanel = lazyWithRetry(() => import("@/components/admin/DevToolsPanel").then(m => ({ default: m.DevToolsPanel })));
const SalesAdminView = lazyWithRetry(() => import("@/components/admin/SalesManager").then(m => ({ default: m.SalesManager })));
const AISettingsManager = lazyWithRetry(() => import("@/components/admin/AISettingsManager").then(m => ({ default: m.AISettingsManager })));
const BroadcastManager = lazyWithRetry(() => import("@/components/admin/BroadcastManager").then(m => ({ default: m.BroadcastManager })));
const AdminChatsManager = lazyWithRetry(() => import("@/components/admin/AdminChatsManager").then(m => ({ default: m.AdminChatsManager })));
const ReferralsManager = lazyWithRetry(() => import("@/components/admin/ReferralsManager").then(m => ({ default: m.ReferralsManager })));
const PlatformUpdatesManager = lazyWithRetry(() => import("@/components/admin/PlatformUpdatesManager").then(m => ({ default: m.PlatformUpdatesManager })));
const AdminBillingOverview = lazyWithRetry(() => import("@/components/admin/AdminBillingOverview").then(m => ({ default: m.AdminBillingOverview })));
const AdminFinanceOverview = lazyWithRetry(() => import("@/components/admin/AdminFinanceOverview").then(m => ({ default: m.AdminFinanceOverview })));
const AdminWebinarsOverview = lazyWithRetry(() => import("@/components/admin/AdminWebinarsOverview").then(m => ({ default: m.AdminWebinarsOverview })));
const AdminClientErrorsTab = lazyWithRetry(() => import("@/components/admin/AdminClientErrorsTab").then(m => ({ default: m.AdminClientErrorsTab })));
const AdminCompaniesTab = lazyWithRetry(() => import("@/components/admin/AdminCompaniesTab").then(m => ({ default: m.AdminCompaniesTab })));
const AdminDocumentsManager = lazyWithRetry(() => import("@/components/admin/AdminDocumentsManager").then(m => ({ default: m.AdminDocumentsManager })));

import { useAdminBranding } from "@/hooks/useAdminBranding";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { clearAdminSalesView } from "@/utils/adminViewMode";

import { getStoredThemeId, getThemeById, type AdminTheme } from "@/constants/admin-themes";
import { ThemeAnimations, getStoredAnimationLevel, type AnimationLevel } from "@/components/ui/ThemeAnimations";
import { AtmosphericBleed } from "@/components/ui/AtmosphericBleed";

import { GlobalCommandPalette } from "@/components/shared/GlobalCommandPalette";

const DEMO_FORCE_RETRY_CONFIRMATION = "telegram_delivery_may_duplicate";
const ADMIN_NOTIFICATION_POLL_MS = 30_000;

const AdminDashboard = () => {
  const { user, signOut } = useAuth();
  const mode = useWorkspaceMode("admin", user?.id);
  const listAnchor = useRef<HTMLDivElement>(null);
  const { loading: permissionsLoading, canSeeAdminTab, adminRole } = useStaffPermissions();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const eligible = !permissionsLoading && (!adminRole || adminRole === "super_admin")
    && canSeeAdminTab("users") && canSeeAdminTab("organizations");
  const office = useDirectorWorkspace(eligible ? user?.id : undefined);
  const workspace = office.data;
  const defaultTab = workspace ? "director"
    : !permissionsLoading && !canSeeAdminTab("organizations") && canSeeAdminTab("sales") ? "sales" : "organizations";
  const [tab, setActiveTab] = useUrlQueryState<AdminTabType>("tab", defaultTab, [
    ...Object.keys(directorTitles) as DirectorTab[],
    "analytics", "organizations", "users", "companies", "content", "marketplace", "sales", "billing", "finance", "ai", "broadcast", "chats", "referrals", "support", "devtools", "client-errors", "updates", "webinars-admin", "documents", "settings",
  ], { clear: ["organizationId", "organizationSection", "marketplaceSection", "chatSection", "chatTab", "chatId", "visits"] });
  const activeTab = !params.has("tab") && params.has("organizationId") ? "organizations" : tab;
  const privateTab = isDirectorTab(activeTab);
  const visits = params.get("visits");
  const goToDirector = (target: string) => {
    if (isDirectorTab(target)) {
      setActiveTab(target);
      window.scrollTo(0,0);
    }
  };
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [openOrgId, setOpenOrgId] = useState<string | null>(null);
  const [pendingExpandContractId, setPendingExpandContractId] = useState<string | null>(null);
  const [retryingNotificationId, setRetryingNotificationId] = useState<string | null>(null);
  const adminBranding = useAdminBranding();

  // Visual theme
  const [activeTheme, setActiveTheme] = useState<AdminTheme | null>(() => {
    const id = getStoredThemeId();
    return id ? getThemeById(id) || null : null;
  });
  const [animLevel, setAnimLevel] = useState<AnimationLevel>(getStoredAnimationLevel);

  // Убираем зависший флаг «Войти как менеджер», чтобы админ всегда видел
  // свою админку, а не shift-экран продажника.
  useEffect(() => { clearAdminSalesView(); }, []);

  useEffect(() => {

    const handler = (e: Event) => {
      const id = (e as CustomEvent).detail;
      setActiveTheme(id ? getThemeById(id) || null : null);
    };
    const animHandler = (e: Event) => setAnimLevel((e as CustomEvent).detail);
    window.addEventListener("visual-theme-change", handler);
    window.addEventListener("visual-animation-change", animHandler);
    return () => {
      window.removeEventListener("visual-theme-change", handler);
      window.removeEventListener("visual-animation-change", animHandler);
    };
  }, []);

  const fetchNotifications = useCallback(async () => {
    const { data } = await supabase
      .from("admin_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(20);
    setNotifications(data || []);
    setUnreadCount((data || []).filter((n: any) => !n.is_read).length);
  }, []);

  useEffect(() => {
    fetchNotifications();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void fetchNotifications();
    };
    const channel = supabase
      .channel(`admin-notifications-bell-${Date.now()}-${Math.random().toString(36).slice(2,8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "admin_notifications" }, () => fetchNotifications())
      .subscribe();
    const pollId = window.setInterval(refreshWhenVisible, ADMIN_NOTIFICATION_POLL_MS);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(pollId);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      supabase.removeChannel(channel);
    };
  }, [fetchNotifications]);

  const markAllRead = async () => {
    const unreadIds = notifications.filter(n => !n.is_read).map(n => n.id);
    if (unreadIds.length === 0) return;
    await supabase.from("admin_notifications").update({ is_read: true }).in("id", unreadIds);
    fetchNotifications();
  };

  const handleSignOut = async () => {
    await signOut();
    navigate("/login");
  };

  const handleNotificationClick = async (n: any) => {
    if (!n.is_read) {
      await supabase.from("admin_notifications").update({ is_read: true }).eq("id", n.id);
      fetchNotifications();
    }
    const invoiceOutputHref = invoiceOutputNotificationHref(n);
    if (invoiceOutputHref) {
      navigate(invoiceOutputHref);
      return;
    }
    if (n.type === "demo_request_delivery") {
      setActiveTab("sales");
    } else if (n.type === "invoice" && n.related_entity_id) {
      navigate(`/admin?tab=organizations&organizationId=${encodeURIComponent(n.related_entity_id)}`);
    } else if (n.type === "signature") {
      // Открываем нужный договор инлайн внутри вкладки "Биллинг"
      if (n.related_entity_id) {
        setActiveTab("billing");
        // Сбрасываем, чтобы повторный клик по тому же уведомлению снова сработал
        setPendingExpandContractId(null);
        setTimeout(() => setPendingExpandContractId(n.related_entity_id), 50);
        return;
      }
      setActiveTab("billing");
    }
  };

  const retryDemoNotification = async (
    notification: any,
    action: "retry" | "confirm" = "retry",
  ) => {
    if (!notification?.id || retryingNotificationId) return;
    const telegramStatus = notification.metadata?.telegram_status;
    const failureCode = notification.metadata?.failure_code;
    const uncertainDelivery = telegramStatus === "pending" ||
      telegramStatus === "sending" ||
      failureCode === "telegram_invoke_failed" ||
      failureCode === "telegram_delivery_outcome_unknown";
    if (action === "confirm") {
      const confirmed = window.confirm(
        "Подтвердить, что заявка уже найдена в Telegram? После подтверждения повторная отправка будет заблокирована.",
      );
      if (!confirmed) return;
    } else if (uncertainDelivery) {
      const confirmed = window.confirm(
        "Сначала проверьте чат Telegram. Статус предыдущей отправки неизвестен: " +
        "принудительный повтор может отправить заявку второй раз. Всё равно повторить?",
      );
      if (!confirmed) return;
    }
    setRetryingNotificationId(notification.id);
    try {
      const { data, error } = await supabase.functions.invoke(
        "retry-demo-request-notification",
        {
          body: {
            notification_id: notification.id,
            confirm_delivered: action === "confirm",
            force_retry: action === "retry" && uncertainDelivery,
            confirm_duplicate_risk: action === "retry" && uncertainDelivery
              ? DEMO_FORCE_RETRY_CONFIRMATION
              : undefined,
          },
        },
      );
      if (error || !data?.ok) throw new Error("retry_failed");
      if (data.status === "sent") {
        toast.success("Telegram-уведомление доставлено");
      } else if (data.refresh_required === true) {
        toast.info("Эта попытка уже обрабатывалась. Список обновлён — проверьте Telegram и новый статус.");
      } else {
        toast.info("Статус доставки не подтверждён. Проверьте чат Telegram перед повтором.");
      }
      await fetchNotifications();
    } catch {
      toast.error("Telegram пока не принял уведомление. Лид сохранён в «Продажах».");
      await fetchNotifications();
    } finally {
      setRetryingNotificationId(null);
    }
  };

  if (permissionsLoading || office.loading) return <LazyLoadFallback />;
  const showWelcome = mode.modern && !workspace && !openOrgId && !params.has("organizationId") &&
    (activeTab === "organizations" || (activeTab === "sales" && defaultTab === "sales"));
  return (
    <div
      data-workspace-dock={mode.modern ? "admin" : undefined}
      className={`min-h-screen bg-background flex flex-col relative ${workspace ? 'ds-wrap' : activeTheme?.bgClass || ''}`}
      style={!workspace && activeTheme?.id === 'turquoise' ? {
        background: 'linear-gradient(to bottom, #d4f5ef 0%, #8fd8ca 12%, #4db8a8 25%, #2a8a80 40%, #1a5a58 55%, #0f3a3e 70%, #0c2a30 85%, #050e12 100%)',
      } : undefined}
    >
      {/* Theme animations */}
      {!workspace && activeTheme && <ThemeAnimations animation={activeTheme.animation} level={animLevel} />}
      {!workspace && activeTheme && (
        <AtmosphericBleed
          bannerUrl={activeTheme.bannerUrl}
          blur={activeTheme.atmosphereBlur}
          opacity={activeTheme.atmosphereOpacity}
          sharp={activeTheme.atmosphereSharp}
        />
      )}
      {/* Mobile overlay */}
      {isMobileSidebarOpen && workspace && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      {workspace ? <DirectorSidebar
        mode={mode}
        workspace={workspace}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isMobileSidebarOpen={isMobileSidebarOpen}
        setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        onLogout={handleSignOut}
      /> : <AdminSidebar
        modern={mode.modern}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        userEmail={user?.email}
        isMobileSidebarOpen={isMobileSidebarOpen}
        setIsMobileSidebarOpen={setIsMobileSidebarOpen}
        onLogout={handleSignOut}
      />}

      {/* Main Content */}
      <main className={`flex-1 flex flex-col min-h-screen min-w-0 ${workspace ? "ds-content" : mode.modern
        ? "lg:pl-[220px] pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0" : "lg:pl-[88px]"}`}>
        {/* Header with hero banner */}
        <AdminDashboardHeader
          mode={mode}
          canSeeAdminTab={canSeeAdminTab}
          compact={!!workspace}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          userEmail={user?.email}
          onLogout={handleSignOut}
          onMobileMenuOpen={() => setIsMobileSidebarOpen(true)}
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkAllRead={markAllRead}
          onNotificationClick={handleNotificationClick}
          onNotificationRetry={retryDemoNotification}
          retryingNotificationId={retryingNotificationId}
          branding={adminBranding.branding}
          onCoverUpload={adminBranding.handleCoverUpload}
        />

        {/* Content */}
        <div className={workspace ? "ds-main" + (privateTab ? "" : " ds-legacy") : "p-4 lg:p-8 flex-1"}>
          {office.failed && <p role="alert" className="p-4">Не удалось загрузить сводку. <button className="underline" onClick={office.refresh}>Повторить</button></p>}
          {privateTab && workspace ? <Suspense fallback={<LazyLoadFallback />}>
            {activeTab === "activity" ?
              <DirectorActivity initialFilter={visits === "recent" || visits === "day" || visits === "week" ? visits : "all"}
                openOrg={id => navigate(`/admin?tab=organizations&organizationId=${encodeURIComponent(id)}`)} /> :
              <DirectorReport key={workspace.report.asOf + activeTab} tab={activeTab} data={workspace.report}
                mode={mode} coverUrl={adminBranding.branding.coverUrl} coverPosition={adminBranding.branding.coverPosition}
                navigate={goToDirector} metrics={<OverviewMetrics workspace={workspace}
                  onSelect={target => { navigate("/admin?tab=" + target); window.scrollTo(0,0); }} />} />}
          </Suspense> : privateTab || !canSeeAdminTab(activeTab) ? (
            <p role="alert">Нет доступа к этому разделу. Выберите доступный раздел в меню.</p>
          ) : <>
          {showWelcome && <div className="mb-6">
            <WorkspaceHero workspaceKey={mode.workspaceKey}
              eyebrow={adminBranding.branding.customName || "СИНТАГМА"}
              title={activeTab === "organizations" ? "Организации" : "Продажи"}
              description={adminBranding.branding.customSubtitle || undefined}
              coverUrl={adminBranding.branding.coverUrl} coverPosition={adminBranding.branding.coverPosition}>
              <button type="button" onClick={() => {
                listAnchor.current?.focus({ preventScroll: true });
                listAnchor.current?.scrollIntoView({ block: "start" });
              }}>{activeTab === "organizations" ? "К списку" : "К продажам"} <ArrowDown aria-hidden size={17} /></button>
            </WorkspaceHero>
          </div>}
          {showWelcome && <div ref={listAnchor} tabIndex={-1} className="scroll-mt-16" />}
          {/* Eager: дефолтные «Организации» и «Пользователи» — открываются часто */}
          {activeTab === "organizations" && <OrganizationsManager openOrgId={openOrgId} onOpenOrgHandled={() => setOpenOrgId(null)} />}
          {activeTab === "users" && <UsersManager director={!!workspace} />}
          {activeTab === "companies" && (
            <Suspense fallback={<LazyLoadFallback />}><AdminCompaniesTab /></Suspense>
          )}

          {/* Lazy-вкладки: грузим JS только при открытии */}
          <Suspense fallback={<LazyLoadFallback />}>
            {activeTab === "analytics" && <AdminAnalytics />}
            {activeTab === "marketplace" && <AdminMarketplaceManager />}
            {activeTab === "sales" && <SalesAdminView />}
            {activeTab === "billing" && <AdminBillingOverview pendingExpandContractId={pendingExpandContractId} />}
            {activeTab === "finance" && <AdminFinanceOverview />}
            {activeTab === "ai" && <AISettingsManager />}
            {activeTab === "content" && <BlogManager />}
            {activeTab === "support" && <SupportRequestsManager />}
            {activeTab === "broadcast" && <BroadcastManager />}
            {activeTab === "chats" && <AdminChatsManager />}
            {activeTab === "referrals" && <ReferralsManager />}
            {activeTab === "devtools" && <DevToolsPanel />}
            {activeTab === "updates" && <PlatformUpdatesManager />}
            {activeTab === "webinars-admin" && <AdminWebinarsOverview />}
            {activeTab === "client-errors" && <AdminClientErrorsTab />}
            {activeTab === "settings" && <AdminSettings />}
            {activeTab === "documents" && <AdminDocumentsManager />}
          </Suspense>
          </>}
        </div>

        {/* Footer */}
        {!workspace && <AdminDashboardFooter />}
      </main>

      {/* Global Cmd+K palette */}
      <GlobalCommandPalette scope="admin" />
    </div>
  );
};

export default AdminDashboard;
