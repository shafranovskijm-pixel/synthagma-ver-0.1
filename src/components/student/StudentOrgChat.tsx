import { useEffect, useState, useRef, useCallback } from "react";
import { Send, Paperclip, FileText, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { toast } from "sonner";
import { getSignedStorageUrl } from "@/utils/storageHelpers";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";

import { CourseSelector, useStudentRecipient, type LessonContext } from "@/components/support/studentCourseChoices";

interface Message {
  student_user_id: string;
  organization_id: string;
  id: string;
  sender_user_id: string;
  content: string | null;
  attachment_url: string | null;
  attachment_name: string | null;
  attachment_type: string | null;
  is_read: boolean;
  created_at: string;
}

interface StudentOrgChatProps {
  studentUserId: string;
  organizationId?: string;
  organizationName?: string;
  question?: boolean;
  lesson?: LessonContext;
}

function mergeMessages(existing: Message[], incoming: Message[]) {
  const unique = new Map(existing.map(item => [item.id, item]));
  for (const row of incoming) unique.set(row.id, row);
  return [...unique.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)).slice(-200);
}

export function StudentOrgChat({ studentUserId, organizationId, organizationName, question = false, lesson }: StudentOrgChatProps) {
  const { recipient, error, retry } = useStudentRecipient(studentUserId);
  const mismatch = recipient && ((organizationId && recipient.id !== organizationId) ||
    (lesson && (recipient.id !== lesson.organizationId || !recipient.courses.some(c => c.id === lesson.course.id))));
  if (error || mismatch) return (
    <div className="p-4 text-center text-sm">
      <p role="alert">{error || "Не удалось подтвердить доступ к этому курсу. Проверьте зачисление в учебном центре."}</p>
      <Button type="button" onClick={retry} size="sm" variant="outline" className="mt-2">Повторить</Button>
    </div>
  );
  if (!recipient) return <div className="flex justify-center py-12"><SigmaSpinner /></div>;
  return <Conversation key={[studentUserId, recipient.id, lesson?.lesson.id].join("/")} studentUserId={studentUserId}
    organizationId={recipient.id} organizationName={organizationName || recipient.name}
    question={question} lesson={lesson} courses={recipient.courses} />;
}

function Conversation({ studentUserId, organizationId, organizationName, question, lesson, courses }:
  Required<Omit<StudentOrgChatProps, "lesson">> & { lesson?: LessonContext; courses: LessonContext["course"][] }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [courseId, setCourseId] = useState(lesson?.course.id || (courses.length === 1 ? courses[0].id : ""));
  const needsCourse = question && courses.length > 0;
  const [loadingError, setLoadingError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Map<string, string>>(new Map());
  const list = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<{ identity: string; id: string }>();
  const sending = useRef(false);
  const active = useRef(false);

  const loadSignedUrl = useCallback(async (url: string) => {
    if (!url || url.startsWith("http")) return;
    const signed = await getSignedStorageUrl("chat-attachments", url);
    if (active.current && signed) setSignedUrls(prev => new Map(prev).set(url, signed));
  }, []);

  const receive = useCallback((rows: Message[]) => {
    if (!active.current) return;
    const ownChat = rows.filter(m => m.organization_id === organizationId && m.student_user_id === studentUserId);
    if (!ownChat.length) return;
    setMessages(prev => mergeMessages(prev, ownChat));
    for (const row of ownChat) if (row.attachment_url) void loadSignedUrl(row.attachment_url);
  }, [organizationId, studentUserId, loadSignedUrl]);

  const acknowledged = useRef(new Set<string>());
  useEffect(() => {
    if (isLoading || loadingError || document.hidden) return;
    const ids = messages.filter(m => !m.is_read && m.sender_user_id !== studentUserId && !acknowledged.current.has(m.id))
      .map(m => m.id);
    if (!ids.length) return;
    ids.forEach(id => acknowledged.current.add(id));
    void (async () => {
      try {
        const { error } = await supabase.from("org_student_messages").update({ is_read: true })
          .eq("organization_id", organizationId).eq("student_user_id", studentUserId)
          .neq("sender_user_id", studentUserId).in("id", ids);
        if (error) throw error;
        window.dispatchEvent(new Event("student-answers-read"));
      } catch {
        ids.forEach(id => acknowledged.current.delete(id));
      }
    })();
  }, [isLoading, loadingError, messages, organizationId, studentUserId]);

  const loadMessages = useCallback(async () => {
    try {
      const { data, error } = await supabase.from("org_student_messages").select("*")
        .eq("organization_id", organizationId).eq("student_user_id", studentUserId)
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      if (active.current) { receive(data ?? []); setLoadingError(false); }
    } catch {
      if (active.current) setLoadingError(true);
    } finally {
      if (active.current) setIsLoading(false);
    }
  }, [organizationId, studentUserId, receive]);

  useEffect(() => {
    active.current = true;
    void loadMessages();
    const channel = supabase
      .channel(`student-chat-${organizationId}-${studentUserId}-${crypto.randomUUID()}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "org_student_messages",
        filter: `student_user_id=eq.${studentUserId}`,
      }, payload => receive([payload.new as Message]))
      .subscribe();
    const refresh = () => { if (!document.hidden) void loadMessages(); };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active.current = false;
      document.removeEventListener("visibilitychange", refresh);
      void supabase.removeChannel(channel);
    };
  }, [studentUserId, organizationId, receive, loadMessages]);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, isLoading]);

  const handleSend = async () => {
    const text = newMessage.trim();
    if (!text || text.length > 3000 || sending.current || (needsCourse && !courseId)) return;
    const identity = JSON.stringify([courseId, lesson?.lesson.id, text]);
    if (pending.current?.identity !== identity) pending.current = { identity, id: crypto.randomUUID() };
    sending.current = true;
    setIsSending(true);
    try {
      const { data, error } = await supabase.functions.invoke("support-chat", {
        body: { action: "course_message", requestId: pending.current.id, message: text,
          courseId: courseId || undefined, lessonId: lesson?.lesson.id },
      });
      const row = data?.message as Message | undefined;
      if (error || !row?.id || row.sender_user_id !== studentUserId || row.student_user_id !== studentUserId ||
        row.organization_id !== organizationId) throw new Error();
      if (!active.current) return;
      receive([row]);
      pending.current = undefined;
      setNewMessage("");
    } catch {
      if (active.current) toast.error("Отправка не подтверждена. Повторите попытку.");
    } finally {
      sending.current = false;
      if (active.current) setIsSending(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast.error("Максимальный размер файла — 10 МБ"); return; }
    setIsUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${organizationId}/${studentUserId}/${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("chat-attachments").upload(path, file);
      if (uploadError) throw uploadError;
      const isImage = file.type.startsWith("image/");
      if (!active.current) return;
      const course = courses.find(item => item.id === courseId);
      const { error, data } = await supabase.from("org_student_messages").insert({
        organization_id: organizationId, student_user_id: studentUserId, sender_user_id: studentUserId,
        content: course ? `Курс «${course.title.slice(0, 350)}»` : null, attachment_url: path, attachment_name: file.name, attachment_type: isImage ? "image" : "file" })
        .select().single();
      if (error || !data?.id) throw new Error();
      receive([data]);
      // The attachment is already saved. A delivery failure must never cause a second upload.
      void supabase.functions.invoke("support-chat", { body: {
        action: "notify_student_attachment", messageId: data.id, courseId: courseId || undefined, lessonId: lesson?.lesson.id,
      } }).catch(() => {});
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
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleSend(); }
  };

  if (isLoading) return <div className="flex justify-center py-12"><SigmaSpinner /></div>;

  return (
    <div className={question ? "flex min-h-0 flex-1 flex-col" : "flex h-[65dvh] min-h-0 flex-col"}>
      <div className="shrink-0 space-y-2 border-b bg-primary/5 px-3 py-2">
        <p className="line-clamp-2 break-words text-sm font-semibold">{organizationName}</p>
        <p className="text-xs text-muted-foreground">Сообщение увидят сотрудники учебного центра. Ответ придёт в этот чат.</p>
        {lesson ? <p className="line-clamp-3 text-sm">{lesson.course.title} · {lesson.lesson.title}</p>
          : courses.length > 0 && <CourseSelector courses={courses} value={courseId} onChange={setCourseId}
              required={needsCourse} disabled={isSending || isUploading} />}
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3" role="log" aria-label="Чат с учебным центром">
        {loadingError && <p role="alert" className="text-sm">Не удалось загрузить переписку.{" "}
          <button className="underline" type="button" onClick={loadMessages}>Повторить</button></p>}
        {messages.length === 0 && !loadingError ? (
          <div className="text-center py-12 text-muted-foreground">
            <MessageCircle className="w-10 h-10 mx-auto mb-3 opacity-50" />
            <p>Задайте вопрос о занятии, презентации или тесте.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.sender_user_id === studentUserId;
            const attachUrl = getAttachmentUrl(msg.attachment_url);
            return (
              <div key={msg.id} className={`flex ${isOwn ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[75%] rounded-2xl px-4 py-2.5 ${isOwn ? "bg-primary text-primary-foreground rounded-br-md" : "bg-muted rounded-bl-md"}`}>
                  {msg.content && <p className="text-sm whitespace-pre-wrap break-words">{msg.content}</p>}
                  {msg.attachment_type === "image" && attachUrl && (
                    <img src={attachUrl} alt={msg.attachment_name || "Изображение"} className="max-w-full rounded-lg mt-1 cursor-pointer" onClick={() => window.open(attachUrl, "_blank")} />
                  )}
                  {msg.attachment_type === "file" && attachUrl && (
                    <a href={attachUrl} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-2 mt-1 text-sm underline ${isOwn ? "text-primary-foreground/80" : "text-primary"}`}>
                      <FileText className="w-4 h-4 shrink-0" />{msg.attachment_name || "Файл"}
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
      </div>
      <div className="shrink-0 border-t border-border p-3 flex items-end gap-2 bg-card">
        {!question && <><input ref={fileInputRef} type="file" className="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx" onChange={handleFileUpload} />
        <Button variant="ghost" size="icon" className="shrink-0 rounded-xl" type="button" aria-label="Прикрепить файл" onClick={() => fileInputRef.current?.click()} disabled={isUploading || isSending}>
          {isUploading ? <SigmaSpinner /> : <Paperclip className="w-5 h-5" />}
        </Button></>}
        <Textarea aria-label="Сообщение учебному центру" maxLength={3000} disabled={isSending} value={newMessage} onChange={(e) => setNewMessage(e.target.value)} onKeyDown={handleKeyDown} placeholder="Написать в учебный центр…" className="min-h-[40px] max-h-[120px] rounded-xl resize-none" rows={1} />
        <Button type="button" aria-label="Отправить в учебный центр" size="icon" className="shrink-0 rounded-xl" onClick={handleSend} disabled={isSending || !newMessage.trim() || (needsCourse && !courseId)}>
          {isSending ? <SigmaSpinner /> : <Send className="w-5 h-5" />}
        </Button>
      </div>
    </div>
  );
}
