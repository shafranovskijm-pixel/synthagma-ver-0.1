import type { SupportMessage } from "./utils";

type Preview = {
  row: SupportMessage;
  draft?: string;
  student: boolean;
  state: "sending" | "saved" | "unknown";
};

export type SupportThread = {
  conversationId: string | null;
  messages: SupportMessage[];
  input: string;
  preview?: Preview;
};

export const emptyThread: SupportThread = { conversationId: null, messages: [], input: "" };

// Only server IDs identify messages. A send response has no message ID, so
// the single in-flight preview must never enter the persisted timeline.
export function receiveMessages(
  thread: SupportThread,
  conversationId: string,
  incoming: SupportMessage[],
): SupportThread {
  const same = thread.conversationId === conversationId || !thread.conversationId;
  const rows = new Map((same ? thread.messages : []).map(row => [row.id, row]));
  let preview = same ? thread.preview : undefined;
  let input = thread.input;
  for (const row of incoming) {
    // Only a NEW user row in this thread can retire the preview. Student
    // questions may have a server-generated course heading before the body.
    if (preview && !rows.has(row.id) && row.role === "user" &&
        (row.content === preview.row.content || (preview.student && row.content.endsWith("\n\n" + preview.row.content)))) {
      if (preview.draft === input) input = "";
      preview = undefined;
    }
    rows.set(row.id, row);
  }
  const messages = [...rows.values()].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  return { conversationId, messages, input, preview };
}
