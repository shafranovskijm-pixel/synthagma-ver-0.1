import { useEffect, useState, useRef, useCallback } from "react";
import { Send, Paperclip, Image as ImageIcon, FileText, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { toast } from "sonner";
import { getSignedStorageUrl } from "@/utils/storageHelpers";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { isCurrentOrganizationAccess } from "@/hooks/useDocumentActionPermissions";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

interface Message {
  id: string;
  organization_id: string;
  student_user_id: string;
  sender_user_id: string;
  content: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  is_read: boolean;
  created_at: string;
}

interface ChatTabProps {
  studentUserId: string;
  organizationId: string;
  currentUserId: string;
  studentName: string;
}

export function ChatTab(props: ChatTabProps) {
  const permissions = useStaffPermissions();
  if (!isCurrentOrganizationAccess(permissions, props.organizationId)
    || !permissions.canSeeOrgTab("chats") || !permissions.can("chats.read")) return null;
  return <StudentThread key={[props.organizationId, props.studentUserId, props.currentUserId].join(":")}
    {...props} writable={permissions.can("chats.write")} />;
}

function StudentThread({ studentUserId, organizationId, currentUserId, studentName, writable }: ChatTabProps & { writable: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [historyLimit, setHistoryLimit] = useState(200);
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Map<string, string>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    let active = true;
    setLoadFailed(false);
    setIsLoading(true);
    void loadMessages(() => active).catch(() => {
      if (active) { setLoadFailed(true); setIsLoading(false); }
    });

    // Subscribe to realtime
    const channel = supabase
      .channel(`chat-${organizationId}-${studentUserId}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "org_student_messages",
          filter: `student_user_id=eq.${studentUserId}` },
        (payload) => {
          const newMsg = payload.new as Message;
          if (!active || newMsg.organization_id !== organizationId || newMsg.student_user_id !== studentUserId) return;
          setMessages((prev) => prev.some(m => m.id === newMsg.id) ? prev : [...prev, newMsg]);
          if (newMsg.attachment_url) {
            loadSignedUrl(newMsg.attachment_url);
          }
          setTimeout(scrollToBottom, 100);
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [studentUserId, organizationId, historyLimit]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const loadSignedUrl = async (url: string) => {
    if (!url || url.startsWith("http")) return;
    const signed = await getSignedStorageUrl("chat-attachments", url);
    if (signed) {
      setSignedUrls((prev) => new Map(prev).set(url, signed));
    }
  };

  const loadMessages = async (active: () => boolean) => {
    const { data, error } = await supabase.from("org_student_messages")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("student_user_id", studentUserId)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(Math.max(0, historyLimit - 200), historyLimit - 1);
    if (!active()) return;
    if (error) throw error;
    const msgs = data.filter(m => m.organization_id === organizationId && m.student_user_id === studentUserId).reverse();
    setMessages(prev => {
      const seen = new Set(prev.map(m => m.id));
      return [...msgs.filter(m => !seen.has(m.id)), ...prev];
    });
    for (const msg of msgs) if (msg.attachment_url) void loadSignedUrl(msg.attachment_url);
    setIsLoading(false);
  };

  // Opening the bell never acknowledges the student's messages. A visible conversation does.
  const acknowledged = useRef(new Set<string>());
  useEffect(() => {
    const acknowledge = async () => {
      if (isLoading || loadFailed || document.visibilityState !== "visible") return;
      const ids = messages.filter(m => !m.is_read && m.sender_user_id === studentUserId
        && !acknowledged.current.has(m.id)).map(m => m.id);
      if (!ids.length) return;
      ids.forEach(id => acknowledged.current.add(id));
      try {
        const { error } = await supabase.from("org_student_messages").update({ is_read: true })
          .eq("organization_id", organizationId).eq("student_user_id", studentUserId)
          .eq("sender_user_id", studentUserId).in("id", ids);
        if (error) throw error;
        window.dispatchEvent(new Event("student-chat-read"));
      } catch {
        ids.forEach(id => acknowledged.current.delete(id));
        toast.error("Не удалось отметить сообщения прочитанными");
      }
    };
    void acknowledge();
    document.addEventListener("visibilitychange", acknowledge);
    return () => document.removeEventListener("visibilitychange", acknowledge);
  }, [isLoading, loadFailed, messages, organizationId, studentUserId]);

  const handleSend = async () => {
    const text = newMessage.trim();
    if (!writable || isSending || !text) return;
    setIsSending(true);
    try {
      const { data, error } = await supabase.from("org_student_messages").insert({
        organization_id: organizationId, student_user_id: studentUserId,
        sender_user_id: currentUserId, content: text,
      }).select().single();
      if (error || !data) throw error;
      setMessages(prev => prev.some(m => m.id === data.id) ? prev : [...prev, data]);
      setNewMessage("");
    } catch {
      toast.error("Ошибка отправки");
    } finally {
      setIsSending(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !writable) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Максимальный размер файла — 10 МБ");
      return;
    }
    setIsUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${organizationId}/${studentUserId}/${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("chat-attachments")
        .upload(path, file);
      if (uploadError) throw uploadError;

      const isImage = file.type.startsWith("image/");
      const { error } = await supabase.from("org_student_messages").insert({
        organization_id: organizationId,
        student_user_id: studentUserId,
        sender_user_id: currentUserId,
        content: null,
        attachment_url: path,
        attachment_name: file.name,
        attachment_type: isImage ? "image" : "file" });
      if (error) throw error;
    } catch {
      toast.error("Ошибка загрузки файла");
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const getAttachmentUrl = (url: string | null): string | null => {
    if (!url) return null;
    if (url.startsWith("http")) return url;
    return signedUrls.get(url) || null;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  if (loadFailed) return <p role="alert">Не удалось загрузить сообщения. Откройте чат ещё раз.</p>;
  if (isLoading) {
    return <div className="flex justify-center py-12"><SigmaSpinner /></div>;
  }

  return (
    <div className="flex flex-col h-full">
      {/* Messages area */}
      <div className="flex-1 overflow-y-auto space-y-3 mb-4 pr-1">
        {messages.length >= historyLimit && <Button type="button" variant="ghost" size="sm"
          onClick={() => setHistoryLimit(limit => limit + 200)}>Показать предыдущие сообщения</Button>}
        {messages.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            <MessageCircle className="w-10 h-10 mx-auto mb-3 opacity-50" />
            <p>Начните переписку с {studentName}</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.sender_user_id !== studentUserId;
            const attachUrl = getAttachmentUrl(msg.attachment_url);
            return (
              <div key={msg.id} className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[75%] rounded-2xl px-4 py-2.5 ${
                    isOwn
                      ? "bg-primary text-primary-foreground rounded-br-md"
                      : "bg-muted rounded-bl-md"
                  }`}
                >
                  {msg.content && <p className="text-sm whitespace-pre-wrap">{msg.content}</p>}
                  {msg.attachment_type === "image" && attachUrl && (
                    <img
                      src={attachUrl}
                      alt={msg.attachment_name || "Изображение"}
                      className="max-w-full rounded-lg mt-1 cursor-pointer"
                      onClick={() => window.open(attachUrl, "_blank")}
                    />
                  )}
                  {msg.attachment_type === "file" && attachUrl && (
                    <a
                      href={attachUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex items-center gap-2 mt-1 text-sm underline ${isOwn ? "text-primary-foreground/80" : "text-primary"}`}
                    >
                      <FileText className="w-4 h-4 shrink-0" />
                      {msg.attachment_name || "Файл"}
                    </a>
                  )}
                  <div className={`text-[10px] mt-1 ${isOwn ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                    {format(new Date(msg.created_at), "HH:mm", { locale: ru })}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      {!writable ? <p className="text-sm text-muted-foreground">У вас доступ только к чтению</p> : (
      <div className="border-t border-border pt-3 flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
          onChange={handleFileUpload}
        />
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 rounded-xl"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
        >
          {isUploading ? <SigmaSpinner /> : <Paperclip className="w-5 h-5" />}
        </Button>
        <Textarea
          disabled={isSending}
          value={newMessage}
          onChange={(e) => setNewMessage(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Написать сообщение..."
          className="min-h-[40px] max-h-[120px] rounded-xl resize-none"
          rows={1}
        />
        <Button
          size="icon"
          className="shrink-0 rounded-xl"
          onClick={handleSend}
          disabled={isSending || !newMessage.trim()}
        >
          <Send className="w-5 h-5" />
        </Button>
      </div>)}
    </div>
  );
}
