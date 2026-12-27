import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, MessageCircle, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { CourseSelector, useStudentRecipient } from "./studentCourseChoices";
import { useLocation, useNavigate } from "react-router-dom";
import { isSupportEntry, SUPPORT_CHAT_EVENT } from "./privateSupport";
import { supabase } from "@/integrations/supabase/client";
import { supportChatInvocationHeaders } from "./invokeSupportChat";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { useChatTheme } from "@/hooks/useChatTheme";
import { HomeView } from "@/components/support/HomeView";
import { ChatView } from "@/components/support/ChatView";
import {
  CONVERSATION_ID_KEY,
  detectSource,
  getGuestToken,
  type SupportMessage,
  type SupportStatus,
  type SupportView,
} from "@/components/support/utils";

const StudentOrgChat = lazy(() => import("@/components/student/StudentOrgChat")
  .then(({ StudentOrgChat }) => ({ default: StudentOrgChat })));

function SupportChatWidgetInner() {
  const { user, userRole, authError, loading: authLoading } = useAuth();
  const student = userRole === "student" && !authError && !Capacitor.isNativePlatform() ? user?.id : undefined;
  const location = useLocation();
  const navigate = useNavigate();
  const consumedEntry = useRef<string>();
  const [passiveEntry, setPassiveEntry] = useState(false);
  const sending = useRef(false);
  const [restore, setRestore] = useState<"loading" | "ready" | "failed">("loading");
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<SupportView | "course">("home");
  const [techCourse, setTechCourse] = useState("");
  const { recipient } = useStudentRecipient(open && view === "chat" ? student : undefined);
  const techCourseId = recipient?.courses.find(course => course.id === techCourse)?.id;
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [needsGuestInfo, setNeedsGuestInfo] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestContact, setGuestContact] = useState("");
  const [status, setStatus] = useState<SupportStatus>("ai");
  const [unread, setUnread] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(true);
  const historySequenceRef = useRef(0);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);

  const { theme } = useChatTheme();

  const closeChat = useCallback(() => {
    setTechCourse("");
    setPassiveEntry(false);
    setOpen(false);
    setNeedsGuestInfo(false);
  }, []);

  const hidden =
    location.pathname.startsWith("/auth") ||
    location.pathname === "/login" ||
    location.pathname.startsWith("/email-response") ||
    location.pathname.startsWith("/sign/") ||
    location.pathname.startsWith("/course-learning/") ||
    /^\/course\/[^/]+\/learn/.test(location.pathname);

  const [answers, setAnswers] = useState(0);
  useEffect(() => {
    if (!student || hidden) { setAnswers(0); return; }
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const { count, error } = await supabase.from("org_student_messages")
        .select("id", { count: "exact", head: true }).eq("student_user_id", student)
        .neq("sender_user_id", student).eq("is_read", false);
      if (current === revision && !error) setAnswers(count ?? 0);
    };
    // One read receipt may update many rows in Realtime. Recount only once per burst.
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => void refresh(), 250);
    };
    const channel = supabase.channel(`student-answers-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "org_student_messages",
        filter: `student_user_id=eq.${student}` }, schedule)
      .subscribe();
    window.addEventListener("student-answers-read", schedule);
    document.addEventListener("visibilitychange", schedule);
    void refresh();
    return () => {
      ++revision;
      window.clearTimeout(timer);
      window.removeEventListener("student-answers-read", schedule);
      document.removeEventListener("visibilitychange", schedule);
      void supabase.removeChannel(channel);
    };
  }, [student, hidden]);

  const openChat = useCallback(() => {
    setView(student || !messages.length ? "home" : "chat");
    setOpen(true);
  }, [student, messages.length]);

  const openPrivate = useCallback(() => {
    setView("chat");
    setOpen(true);
  }, []);

  useEffect(() => {
    if (hidden) return;
    const handler = (event: Event) => {
      if (!(event instanceof CustomEvent) || event.detail?.privateChat !== true) return openChat();
      if (authLoading) return;
      event.preventDefault();
      openPrivate();
    };
    window.addEventListener(SUPPORT_CHAT_EVENT, handler);
    return () => window.removeEventListener(SUPPORT_CHAT_EVENT, handler);
  }, [hidden, authLoading, openChat, openPrivate]);

  useEffect(() => {
    if (authLoading || authError || Capacitor.isNativePlatform() || consumedEntry.current === location.key ||
        !isSupportEntry(location.pathname, location.search)) return;
    consumedEntry.current = location.key;
    setPassiveEntry(true);
    openPrivate();
    // Consume only the action. Never accept a recipient, message or conversation ID from a link.
    const params = new URLSearchParams(location.search);
    params.delete("chat");
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash },
      { replace: true, state: location.state });
  }, [authLoading, authError, location, navigate, openPrivate]);

  const loadHistory = useCallback(async (convId: string): Promise<'loaded' | 'denied' | 'unavailable' | 'stale'> => {
    const sequence = ++historySequenceRef.current;
    const { data, error } = await supabase.functions.invoke('support-chat', {
      headers: supportChatInvocationHeaders(Boolean(user)),
      body: { action: 'history', conversationId: convId, guestToken: user ? undefined : getGuestToken() },
    });
    if (!activeRef.current || sequence !== historySequenceRef.current) return 'stale';
    if (error) {
      const statusCode = (error as { context?: { status?: number } }).context?.status;
      return statusCode && [401, 403, 404].includes(statusCode) ? 'denied' : 'unavailable';
    }
    if (data?.conversationId !== convId || !Array.isArray(data?.messages)) return 'unavailable';
    setMessages(data.messages as SupportMessage[]);
    setStatus(data.status as SupportStatus);
    setUnread(data.unread_for_user ?? 0);
    return 'loaded';
  }, [user?.id]);

  // A changed Auth identity remounts this inner scope; no guest/other-user pointer or pending reply is inherited.
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    (async () => {
      if (user) {
        const { data, error } = await supabase.from('support_conversations').select('id, status').eq('user_id', user.id).neq('status', 'closed').order('last_message_at', { ascending: false }).limit(1).maybeSingle();
        if (error) throw error;
        if (!cancelled && activeRef.current && data) {
          if (await loadHistory(data.id) !== "loaded") throw new Error("History unavailable");
          if (!cancelled && activeRef.current) setConversationId(data.id);
        }
      } else {
        const stored = localStorage.getItem(CONVERSATION_ID_KEY);
        if (stored && !cancelled && activeRef.current) {
          const outcome = await loadHistory(stored);
          if (cancelled || !activeRef.current) return;
          if (outcome === 'denied') {
            if (localStorage.getItem(CONVERSATION_ID_KEY) === stored) localStorage.removeItem(CONVERSATION_ID_KEY);
          } else if (outcome === 'loaded') setConversationId(stored);
          else throw new Error("History unavailable");
        }
      }
      if (!cancelled && activeRef.current) setRestore("ready");
    })().catch(() => {
      // Do not open a second conversation just because the previous one could not be read.
      if (!cancelled && activeRef.current) setRestore("failed");
    });
    return () => { cancelled = true; };
  }, [user?.id, authLoading, loadHistory, retry]);

  // Anonymous Postgres subscriptions have no guest-token authorization. Use the same protected history endpoint while visible.
  useEffect(() => {
    if (user || !open || view !== 'chat' || !conversationId) return;
    const timer = window.setInterval(() => {
      if (!document.hidden && activeRef.current) void loadHistory(conversationId).catch(() => {});
    }, 10000);
    return () => window.clearInterval(timer);
  }, [user, open, view, conversationId, loadHistory]);

  // Realtime subscriptions
  useEffect(() => {
    if (!conversationId || !user) return;
    const channel = supabase
      .channel(`support-msg-${conversationId}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "support_messages",
        filter: `conversation_id=eq.${conversationId}`,
      }, (payload) => {
        const newMsg = payload.new as SupportMessage;
        setMessages(prev => prev.find(m => m.id === newMsg.id) ? prev : [...prev, newMsg]);
        if ((!open || view !== "chat") && newMsg.role !== "user") setUnread(u => u + 1);
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "support_conversations",
        filter: `id=eq.${conversationId}`,
      }, (payload) => {
        const updated = payload.new as { status: string };
        setStatus(updated.status as SupportStatus);
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [conversationId, open, user, view]);

  // Auto-scroll on new message (только при изменении кол-ва сообщений)
  useEffect(() => {
    if (open && view === "chat") {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, open, view]);

  // Reset unread counter when chat is opened
  useEffect(() => {
    if (open && !passiveEntry && view === "chat" && conversationId && unread > 0) {
      setUnread(0);
      if (user) {
        supabase.from("support_conversations")
          .update({ unread_for_user: 0 })
          .eq("id", conversationId).then();
      }
    }
  }, [open, passiveEntry, view, conversationId, unread, user]);

  const handleSend = useCallback(async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || isLoading || sending.current || authLoading || restore !== "ready" || status === "closed") return;

    sending.current = true;
    setIsLoading(true);
    const optimistic: SupportMessage = {
      id: `tmp_${Date.now()}`,
      role: "user",
      content: text,
      created_at: new Date().toISOString(),
    };
    setMessages(prev => [...prev, optimistic]);
    if (!override) setInput("");
    setView("chat");

    try {
      const { data, error } = await supabase.functions.invoke("support-chat", {
        headers: supportChatInvocationHeaders(Boolean(user)),
        body: {
          conversationId,
          guestToken: user ? undefined : getGuestToken(),
          message: text,
          source: student ? "student" : detectSource(location.pathname),
          courseId: techCourseId,
          guestName: guestName || undefined,
          guestEmail: guestContact?.includes("@") ? guestContact : undefined,
          guestPhone: guestContact && !guestContact.includes("@") ? guestContact : undefined,
        },
      });
      if (error) throw error;
      if (!activeRef.current) return;
      if (data?.conversationId && !conversationId) {
        setConversationId(data.conversationId);
        if (!user) localStorage.setItem(CONVERSATION_ID_KEY, data.conversationId);
        void loadHistory(data.conversationId).catch(() => {});
      }
      if (data?.status) setStatus(data.status);
    } catch (e) {
      if (!activeRef.current) return;
      console.error("support-chat error:", e);
      setMessages(prev => [...prev, {
        id: `err_${Date.now()}`, role: "system",
        content: "Не удалось отправить. Попробуйте ещё раз.",
        created_at: new Date().toISOString(),
      }]);
    } finally {
      sending.current = false;
      if (activeRef.current) setIsLoading(false);
    }
  }, [input, isLoading, authLoading, restore, status, conversationId, user, location.pathname, guestName, guestContact, loadHistory, student, techCourseId]);

  const requestOperator = useCallback(() => {
    if (!user && (!guestName || !guestContact)) {
      setNeedsGuestInfo(true);
      return;
    }
    handleSend("Прошу связать с оператором поддержки.");
  }, [user, guestName, guestContact, handleSend]);

  if (hidden) return null;

  return (
    <>
      {/* Floating button */}
      {!open && (
        <button
          type="button"
          onClick={openChat}
          className={cn(
            "support-chat-scope",
            "fixed bottom-5 right-5 z-40 flex h-11 w-11 items-center justify-center rounded-full",
            "text-white shadow-lg",
            "hover:scale-105 transition-transform duration-200"
          )}
          style={{
            background: `linear-gradient(135deg, hsl(${theme.accent}), hsl(${theme.accentDark}))`,
            boxShadow: `0 8px 22px -8px hsl(${theme.accent} / 0.5)`,
          }}
          aria-label="Открыть чат поддержки"
        >
          <MessageCircle className="h-5 w-5" />
          {unread + answers > 0 && (
            <span className="absolute -top-1 -right-1 bg-destructive text-destructive-foreground text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1 shadow-md">
              {unread + answers > 9 ? "9+" : unread + answers}
            </span>
          )}
        </button>
      )}

      {/* Chat card */}
      {open && (
        <div
          onPointerDownCapture={() => setPassiveEntry(false)}
          onKeyDownCapture={() => setPassiveEntry(false)}
          className={cn(
            "support-chat-scope",
            "fixed flex flex-col overflow-hidden bg-card text-foreground animate-scale-in",
            location.pathname === "/help" ? "z-[49]" : "z-[100]",
            "inset-0 sm:inset-auto",
            "sm:bottom-6 sm:right-6 sm:w-[380px] sm:h-[580px] sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl sm:shadow-2xl"
          )}
          style={{
            boxShadow: `0 20px 60px -10px hsl(${theme.accent} / 0.3), 0 8px 24px -8px hsl(0 0% 0% / 0.15)`,
            ...({
              "--chat-accent": theme.accent,
              "--chat-accent-dark": theme.accentDark,
            } as React.CSSProperties),
          }}
        >
          {view === "course" && student ? (
            <>
              <div className="flex shrink-0 items-center justify-between bg-primary p-2 text-primary-foreground"
                style={{ paddingTop: "max(.5rem, env(safe-area-inset-top))" }}>
                <button type="button" className="rounded-full p-2 hover:bg-white/10" onClick={() => setView("home")} aria-label="Назад">
                  <ArrowLeft className="size-5"/>
                </button>
                <h2 className="text-sm font-semibold">Вопрос по курсу</h2>
                <button type="button" className="rounded-full p-2 hover:bg-white/10" onClick={closeChat} aria-label="Закрыть чат">
                  <X className="size-5"/>
                </button>
              </div>
              <Suspense fallback={<p role="status" className="p-4">Открываем чат…</p>}>
                <StudentOrgChat studentUserId={student} question />
              </Suspense>
            </>
          ) : view !== "chat" ? (
            <HomeView
              onClose={closeChat}
              onWrite={openPrivate}
              hasHistory={messages.length > 0}
              onQuestion={student ? () => setView("course") : undefined}
              unreadAnswers={answers}
              unreadSupport={unread}
              messages={messages}
              status={status}
            />
          ) : (
            <ChatView
              onClose={closeChat}
              onBack={() => setView("home")}
              contextPicker={restore === "failed" ? (
                <div role="alert" className="shrink-0 border-b p-3 text-sm">
                  Не удалось открыть переписку.{" "}
                  <button type="button" className="underline" onClick={() => {
                    setRestore("loading");
                    setRetry(value => value + 1);
                  }}>Повторить</button>
                </div>
              ) : !user && status === "closed" ? (
                <button type="button" className="shrink-0 border-b p-3 text-sm underline" onClick={() => {
                  // Leave the closed history intact. A new request exists only after an explicit send.
                  ++historySequenceRef.current;
                  setConversationId(null);
                  setMessages([]);
                  setStatus("ai");
                  setUnread(0);
                  setNeedsGuestInfo(false);
                }}>Начать новый диалог</button>
              ) : recipient && recipient.courses.length > 1 && (
                <div className="shrink-0 border-b px-3 py-2">
                  <CourseSelector courses={recipient.courses} value={techCourseId ?? ""} onChange={setTechCourse}
                    required={false} disabled={isLoading} />
                </div>
              )}
              messages={messages}
              isLoading={isLoading || authLoading || restore === "loading"}
              unavailable={restore === "failed"}
              status={status}
              input={input}
              setInput={setInput}
              handleSend={handleSend}
              requestOperator={requestOperator}
              needsGuestInfo={needsGuestInfo}
              setNeedsGuestInfo={setNeedsGuestInfo}
              guestName={guestName}
              setGuestName={setGuestName}
              guestContact={guestContact}
              setGuestContact={setGuestContact}
              endRef={endRef}
            />
          )}
        </div>
      )}
    </>
  );
}

/**
 * Виджет поддержки. Обёрнут в memo — чтобы пере-рендеры верхних провайдеров
 * (Auth, BackgroundUploads) не пересоздавали DOM-узлы кнопки и не теряли
 * click-events на «Свернуть».
 */
function SupportChatWidgetScope() {
  const { user } = useAuth();
  return <SupportChatWidgetInner key={user?.id ?? 'guest'} />;
}
export const SupportChatWidget = memo(SupportChatWidgetScope);
