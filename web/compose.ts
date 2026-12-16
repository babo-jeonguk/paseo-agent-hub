/**
 * Putting text into a chat's message box from somewhere else on the page (a menu on a sent message,
 * for one). The message box listens for its own chat; the draft is kept the way typing keeps it.
 */
const EVENT = "agent-hub:compose";

type Request = { hostId: string; agentId: string; text: string };

/** Adds `text` to the box of this chat (after what is already there) and puts the cursor there. */
export function fillComposer(hostId: string, agentId: string, text: string): void {
  window.dispatchEvent(new CustomEvent<Request>(EVENT, { detail: { hostId, agentId, text } }));
}

/** Runs `fn` for each request made for this chat; returns how to stop. */
export function onComposeRequest(hostId: string, agentId: string, fn: (text: string) => void): () => void {
  const listener = (e: Event) => {
    const d = (e as CustomEvent<Request>).detail;
    if (d.hostId === hostId && d.agentId === agentId) fn(d.text);
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** What the box holds after adding text: the draft first, then the new text after a blank line. */
export const withAdded = (draft: string, text: string): string => (draft.trim() ? `${draft.replace(/\s+$/, "")}\n\n${text}` : text);
