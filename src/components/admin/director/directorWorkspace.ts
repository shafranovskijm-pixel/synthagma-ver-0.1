import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { DirectorData } from "./DirectorReport";

export const directorTitles = {
  director: "Обзор компании", decisions: "Решения", team: "Команда",
  roadmap: "Цели и дорожная карта", tasks: "Задачи", activity: "Активность пользователей",
} as const;
export type DirectorTab = keyof typeof directorTitles;
export function isDirectorTab(tab: string): tab is DirectorTab {
  return Object.prototype.hasOwnProperty.call(directorTitles, tab);
}
export type DirectorMetrics = Record<"organizations" | "profiles" | "day" | "week" | "recent", number>;
export type Workspace = { report: DirectorData; metrics: DirectorMetrics; asOf: string };
type State = { key: string; data: Workspace | null; failed: boolean };

export function validWorkspace(value: unknown): value is Workspace {
  const v = value as Workspace | null;
  const r = v?.report;
  return !!v && !!r && Number.isFinite(Date.parse(v.asOf)) && Number.isFinite(Date.parse(r.asOf))
    && !!r.roles?.["00"] && typeof r.goal === "string"
    && [r.tasks,r.short,r.long,r.focus,r.priorities,r.log].every(Array.isArray)
    && !!v.metrics && (["organizations","profiles","day","week","recent"] as const)
      .every(k => Number.isSafeInteger(v.metrics[k]) && v.metrics[k] >= 0);
}

// Access is granted per authenticated account by the RPC. No persisted client copy.
export function useDirectorWorkspace(userId?: string) {
  const [state, setState] = useState<State>();
  const [generation, setGeneration] = useState(0);
  const refresh = useCallback(() => setGeneration(n => n + 1), []);
  useEffect(() => {
    setState(undefined);
    if (!userId) return;
    let active = true;
    let pending: AbortController | null = null;
    const load = async () => {
      if (pending) return;
      const controller = new AbortController();
      pending = controller;
      const fail = () => {
        if (active) setState({ key: userId, data: null, failed: true });
      };
      const timeout = window.setTimeout(() => { controller.abort(); fail(); }, 12000);
      try {
        const client = supabase as unknown as {
          rpc(name: "director_workspace"): { abortSignal(signal: AbortSignal): PromiseLike<{data: unknown; error: unknown}> }
        };
        const {data,error} = await client.rpc("director_workspace").abortSignal(controller.signal);
        if (active && !controller.signal.aborted) {
          if (error || (data !== null && !validWorkspace(data))) fail();
          else setState({ key: userId, data: validWorkspace(data) ? data : null, failed: false });
        }
      } catch {
        fail();
      } finally {
        window.clearTimeout(timeout);
        pending = null;
      }
    };
    const visible = () => { if (!document.hidden) void load(); };
    void load();
    const interval = window.setInterval(visible, 60000);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      pending?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
    };
  }, [userId, generation]);
  const result = userId && state?.key === userId ? state : undefined;
  return { data: result?.data ?? null, loading: !!userId && !result, failed: result?.failed, refresh };
}
