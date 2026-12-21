/** Sent messages, newest last, browsed with ↑/↓ in the message box. */
const MAX = 50;

export class MessageHistory {
  private readonly sent: string[] = [];
  /** -1 = the draft being written; 0 = the newest sent message. */
  private index = -1;
  private draft = "";

  push(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (this.sent[this.sent.length - 1] !== trimmed) this.sent.push(trimmed);
    if (this.sent.length > MAX) this.sent.shift();
    this.reset();
  }

  /** The older message to show, or null when there's none. */
  up(current: string): string | null {
    if (this.index + 1 >= this.sent.length) return null;
    if (this.index === -1) this.draft = current;
    this.index += 1;
    return this.sent[this.sent.length - 1 - this.index] ?? null;
  }

  /** The newer message (or the saved draft), or null when already at the draft. */
  down(): string | null {
    if (this.index === -1) return null;
    this.index -= 1;
    return this.index === -1 ? this.draft : (this.sent[this.sent.length - 1 - this.index] ?? null);
  }

  /** Typing leaves history browsing; the next ↑ starts from the newest again. */
  reset(): void {
    this.index = -1;
    this.draft = "";
  }
}

/** One history for the whole app, like a terminal: it follows you between channels. */
export const messageHistory = new MessageHistory();
