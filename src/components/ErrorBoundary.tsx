import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { presentApplicationRecoveryUpdates } from "@/utils/applicationUpdatePrompt";
import { isModuleLoadFailure } from "@/utils/lazyWithRetry";
import { Capacitor } from "@capacitor/core";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  updateAction: (() => void) | null;
  updateFailed?: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false, error: null, updateAction: null };
  private stopUpdateNotice?: () => void;

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, updateAction: null, updateFailed: false };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary] Uncaught error:", error, errorInfo);
    // Log to database for production monitoring
    this.logErrorToDb(error, errorInfo);
    // The outer boundary unmounts Sonner. Keep its existing manual action
    // connected to the same exact waiting worker without relying on a toast.
    this.stopUpdateNotice?.();
    this.stopUpdateNotice = presentApplicationRecoveryUpdates(({ update, failed }) => {
      this.setState({ updateAction: update, updateFailed: failed });
    });
  }

  public componentWillUnmount() { this.stopUpdateNotice?.(); }

  private async logErrorToDb(error: Error, errorInfo: ErrorInfo) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("organization_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (!profile?.organization_id) return;
      await supabase.from("system_diagnostics").insert({
        organization_id: profile.organization_id,
        check_type: "error_boundary",
        check_name: error.name || "Runtime Error",
        status: "error",
        message: `${error.message}\n${errorInfo.componentStack?.slice(0, 300) || ""}`.slice(0, 500),
        executed_by: user.id,
        details: { url: window.location.href, stack: error.stack?.slice(0, 500) },
      });
    } catch { /* silent */ }
  }

  private handleReset = () => {
    this.stopUpdateNotice?.(); this.stopUpdateNotice = undefined;
    this.setState({ hasError: false, error: null, updateAction: null });
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      const missingModule = isModuleLoadFailure(this.state.error);

      return (
        <div className="min-h-screen flex items-center justify-center bg-background p-6">
          <div className="max-w-md w-full rounded-2xl border border-destructive/30 bg-card p-8 text-center space-y-4">
            <div className="mx-auto w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center">
              <AlertTriangle className="w-7 h-7 text-destructive" />
            </div>
            <h2 className="text-xl font-bold">{missingModule ? "Не удалось загрузить раздел" : "Произошла ошибка"}</h2>
            <p className="text-sm text-muted-foreground">
              {missingModule
                ? "Возможно, сайт обновился или прервалось соединение. Проверьте интернет и перезагрузите страницу."
                : this.state.error?.message || "Неизвестная ошибка в приложении"}
            </p>
            {missingModule && this.state.updateFailed && (
              <p role="status" className="text-sm">Обновление не завершилось. Попробуйте ещё раз.</p>
            )}
            <div className="flex gap-3 justify-center pt-2">
              {!missingModule && <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                Попробовать снова
              </button>}
              <button
                onClick={this.state.updateAction || undefined}
                disabled={!this.state.updateAction}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${missingModule ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border hover:bg-secondary"}`}
              >
                {missingModule && <RefreshCw className="w-4 h-4" />}
                Перезагрузить
              </button>
            </div>
            {missingModule && !Capacitor.isNativePlatform() && (
              <a href="/?__sintagma_home=1" target="_blank" rel="noopener noreferrer"
                className="block text-sm underline underline-offset-4">
                Открыть главную в новой вкладке
              </a>
            )}
            {this.state.error && (
              <details className="text-left mt-4">
                <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
                  Технические детали
                </summary>
                <pre className="mt-2 p-3 rounded-lg bg-secondary text-xs font-mono whitespace-pre-wrap [overflow-wrap:anywhere] overflow-auto max-h-32 text-muted-foreground">
                  {this.state.error.stack}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
