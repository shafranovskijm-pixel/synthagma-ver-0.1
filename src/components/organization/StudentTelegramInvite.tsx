import { Link } from "react-router-dom";
import { Send } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";

export const telegramStatusKey = (org: string, actor: string) => ["org-student-telegram", org, actor] as const;

export function canConfigureTelegram(permissions: ReturnType<typeof useStaffPermissions>, org: string) {
  return isCurrentOrganizationAccess(permissions, org) && permissions.canSeeOrgTab("profile")
    && permissions.can("settings.write") && permissions.adminRole !== "viewer"
    && permissions.adminRole !== "sales_manager";
}

type InviteProps = { organizationId: string; actorId: string; onOpen?: () => void };

export function StudentTelegramInvite(props: InviteProps) {
  const permissions = useStaffPermissions();
  if (!canConfigureTelegram(permissions, props.organizationId)
    || !permissions.canSeeOrgTab("chats") || !permissions.can("chats.read")) return null;
  return <TelegramStatus {...props} />;
}

function TelegramStatus({ organizationId, actorId, onOpen }: InviteProps) {
  const status = useQuery({
    queryKey: telegramStatusKey(organizationId, actorId),
    queryFn: async () => {
      const { data, error } = await supabase.from("organizations")
        .select("telegram_notify_enabled, telegram_notify_chat_id").eq("id", organizationId).single();
      if (error) throw error;
      return !!(data.telegram_notify_enabled && data.telegram_notify_chat_id?.trim());
    },
    staleTime: 30_000, retry: false,
  });
  if (status.isError || status.data !== false) return null;
  return (
    <Link to="/organization?tab=profile&section=showcase" onClick={onOpen}
      className="flex flex-wrap gap-x-2 gap-y-0.5 items-center rounded-xl bg-primary/10 text-sm px-3 py-2 min-h-11 hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-primary">
      <span>Есть сообщение ученика</span>
      <span className="inline-flex items-center gap-1.5 font-semibold text-primary"><Send className="h-4 w-4" />Подключить Telegram</span>
    </Link>
  );
}
