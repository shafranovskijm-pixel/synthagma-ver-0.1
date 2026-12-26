import { useMemo, useState } from "react";
import { PanelsTopLeft } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

type Role = "organization" | "student" | "admin";
export function useWorkspaceMode(role: Role, userId?: string | null, orgId?: string | null) {
  // Use the signed-in actor, including during preview. Never store a default for an unresolved identity.
  const key = userId && (orgId || role === "admin")
    ? ["sintagma.workspace.v1", role, userId, orgId || "platform"].join(":")
    : "";
  const initial = useMemo(() => {
    try { return !key || localStorage.getItem(key) !== "classic"; }
    catch { return true; }
  }, [key]);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const modern = choices[key] ?? initial;
  const toggle = () => {
    if (!key) return;
    try { localStorage.setItem(key, modern ? "classic" : "modern"); }
    catch { /* The in-memory choice is still usable in private browsing. */ }
    setChoices((prev) => ({ ...prev, [key]: !modern }));
  };
  return { modern, workspaceKey: key, toggle };
}
export type WorkspaceMode = ReturnType<typeof useWorkspaceMode>;

export function WorkspaceSwitch({ mode, menu = false }: { mode: WorkspaceMode; menu?: boolean }) {
  if (!mode.workspaceKey) return null;
  const label = mode.modern ? "Прежний интерфейс" : "Новый интерфейс";
  const content = <><PanelsTopLeft aria-hidden className="size-4 shrink-0" />{label}</>;
  return menu
    ? <DropdownMenuItem className="gap-2 py-2.5" onSelect={mode.toggle}>{content}</DropdownMenuItem>
    : <button type="button" className="w-full flex items-center gap-2 rounded-lg py-3 px-2 text-sm text-left hover:bg-muted" onClick={mode.toggle}>{content}</button>;
}
