import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";

interface ConversationSummary {
  studentUserId: string;
  studentName: string;
  lastMessage: string | null;
  lastMessageAt: string;
  unreadCount: number;
  lastSenderIsOrg: boolean;
  latestUnread: string | null;
}

interface ChatSnapshot {
  organizationId: string;
  currentUserId: string;
  conversations: ConversationSummary[];
  totalUnread: number;
}

export function useOrgUnreadChats(requestedOrg: string | null, currentUserId: string | null) {
  const permissions = useStaffPermissions();
  const organizationId = requestedOrg && currentUserId && isCurrentOrganizationAccess(permissions, requestedOrg)
    && permissions.canSeeOrgTab("chats") && permissions.can("chats.read") ? requestedOrg : null;
  const [snapshot, setSnapshot] = useState<ChatSnapshot | null>(null);
  const current = snapshot?.organizationId === organizationId && snapshot.currentUserId === currentUserId ? snapshot : null;
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);

  const fetchConversations = useCallback(async () => {
    if (!organizationId || !currentUserId) return;
    const request = ++sequence.current;
    setLoading(true);
    try {
      const recent = () => supabase.from("org_student_messages")
        .select("id, student_user_id, sender_user_id, content, created_at, is_read, attachment_name")
        .eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).order("id", { ascending: false });
      const [history, admin] = await Promise.all([
        recent().limit(1000),
        supabase.from("admin_org_messages").select("*", { count: "exact", head: true })
          .eq("organization_id", organizationId).eq("sender_role", "admin").eq("is_read", false),
      ]);
      if (request !== sequence.current) return;
      if (history.error) throw history.error;
      const messages = history.data ?? [];
      // Include unanswered questions older than the recent history window.
      if (messages.length === 1000) {
        const seen = new Set(messages.map(m => m.id));
        for (let offset = 0; ; offset += 500) {
          const { data, error } = await recent().eq("is_read", false)
            .lte("created_at", messages[999].created_at).range(offset, offset + 499);
          if (request !== sequence.current) return;
          if (error) throw error;
          for (const m of data) if (m.sender_user_id === m.student_user_id && !seen.has(m.id)) {
            seen.add(m.id);
            messages.push(m);
          }
          if (data.length < 500) break;
        }
      }

      const grouped = new Map<string, typeof messages>();
      for (const msg of messages) {
        const key = msg.student_user_id;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(msg);
      }

      const studentIds = Array.from(grouped.keys());
      const nameMap = new Map<string, string>();
      for (let start = 0; start < studentIds.length; start += 100) {
        const { data: profiles } = await supabase
          .from("profiles").select("user_id, full_name")
          .eq("organization_id", organizationId).in("user_id", studentIds.slice(start, start + 100));
        if (request !== sequence.current) return;
        profiles?.forEach((p) => nameMap.set(p.user_id, p.full_name || "Без имени"));
      }

      let totalUnread = admin.count || 0;
      const conversations: ConversationSummary[] = [];
      for (const [studentId, msgs] of grouped) {
        const last = msgs[0];
        const unread = msgs.filter(m => !m.is_read && m.sender_user_id === studentId);
        totalUnread += unread.length;
        conversations.push({
          studentUserId: studentId,
          studentName: nameMap.get(studentId) || "Без имени",
          lastMessage: last.content || (last.attachment_name ? "📎 " + last.attachment_name : null),
          lastMessageAt: last.created_at,
          unreadCount: unread.length,
          latestUnread: unread[0]?.content || (unread[0]?.attachment_name ? "Вложение" : null),
          lastSenderIsOrg: last.sender_user_id !== studentId,
        });
      }
      setSnapshot({ organizationId, currentUserId, conversations, totalUnread });
    } catch {
      if (request === sequence.current) setSnapshot(null);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }, [organizationId, currentUserId]);

  useEffect(() => {
    setSnapshot(null);
    if (!organizationId) return;
    void fetchConversations();
    // Coalesce the UPDATE event for each receipt and the synchronous chat refresh.
    let timer: number | undefined;
    const refresh = () => {
      if (timer !== undefined || document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => { timer = undefined; void fetchConversations(); }, 180);
    };
    const channel = supabase.channel("org-chats-" + organizationId + "-" + crypto.randomUUID());
    for (const table of ["org_student_messages", "admin_org_messages"]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table, filter: "organization_id=eq." + organizationId }, refresh);
    }
    channel.subscribe();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("student-chat-read", refresh);
    return () => {
      sequence.current++;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("student-chat-read", refresh);
      void supabase.removeChannel(channel);
    };
  }, [organizationId, fetchConversations]);

  return {
    organizationId, currentUserId,
    conversations: current?.conversations ?? [],
    totalUnread: current?.totalUnread ?? 0,
    isLoading: !!organizationId && !current && loading,
    refresh: fetchConversations,
  };
}
