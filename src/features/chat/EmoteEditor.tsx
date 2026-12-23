import { forwardRef, useEffect, useImperativeHandle, useRef, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Emote } from "@/kick/emotes";
import { cn } from "@/lib/cn";
import { useSettings } from "@/features/settings/settings";
import { playKeystroke, typingKeyKind } from "./typingSounds";
import { runsToText, sameRuns, textToRuns, type InputRun } from "./emoteInput";
import type { CommandGhosts, CommandMark } from "./modCommands";
import { t } from "@/i18n";

export interface EmoteEditorHandle {
  focus(): void;
  /** The message as text (emote names as words). */
  getText(): string;
  /** Caret position in that text. */
  getCaret(): number;
  /** Replaces the content; the caret goes to `caret` when the editor has focus. */
  setValue(text: string, caret: number): void;
}

interface EmoteEditorProps {
  id: string;
  ariaLabel: string;
  placeholder: string;
  /** Drawn instead of the placeholder text (e.g. with an icon or a countdown). */
  placeholderContent?: ReactNode;
  /** Not editable: the box is locked. */
  disabled?: boolean;
  empty: boolean;
  lookup(name: string): Emote | undefined;
  onChange(text: string, caret: number): void;
  /** What in the text to set apart, as a command's name and arguments: each becomes a chip, a span with room around its text. */
  marks?(text: string): readonly CommandMark[];
  /** The arguments of a command still to come, shown after the text as empty pills; they are not part of the message. */
  ghosts?(text: string): CommandGhosts | null;
  onKeyDown(event: KeyboardEvent<HTMLDivElement>): void;
  onBlur(): void;
  /** An image was pasted; without this handler it is ignored like any non-text clipboard. */
  onPasteImage?(file: File): void;
}

/**
 * Single-line message editor that shows emote names as images once typed
 * (after the space). The DOM is left to the browser while
 * typing; it's rebuilt only when a word turns into an emote, keeping the caret.
 */
export const EmoteEditor = forwardRef<EmoteEditorHandle, EmoteEditorProps>(function EmoteEditor(props, ref) {
  const { lookup } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  /** Where the caret was last; the emote picker inserts there after taking focus. */
  const lastCaret = useRef(0);
  useEffect(() => {
    const onSelectionChange = () => {
      const root = rootRef.current;
      const focus = window.getSelection()?.focusNode;
      if (root && focus && root.contains(focus)) lastCaret.current = caretOffset(root);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);
  const isEmote = (name: string) => lookup(name) !== undefined;

  // The caret is drawn by us, not the browser: it glides between positions and fades instead of snapping on and off.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const smoothCaret = useSettings((s) => s.smoothCaret);
  useEffect(() => {
    if (!smoothCaret) return;
    const root = rootRef.current;
    const wrapper = wrapperRef.current;
    const caret = caretRef.current;
    if (!root || !wrapper || !caret) return;
    let typingTimer: ReturnType<typeof setTimeout> | undefined;
    let shown = false;
    const hide = () => {
      caret.style.visibility = "hidden";
      shown = false;
    };
    const place = (moved: boolean) => {
      const selection = window.getSelection();
      if (document.activeElement !== root || !selection?.rangeCount || !selection.isCollapsed || !root.contains(selection.focusNode)) {
        hide();
        return;
      }
      const rect = caretRect(root, selection.getRangeAt(0));
      if (!rect) {
        hide();
        return;
      }
      const box = wrapper.getBoundingClientRect();
      const height = Math.min(20, Math.max(14, rect.height));
      const x = rect.left - box.left;
      const y = rect.top - box.top + (rect.height - height) / 2;
      // The first placement jumps there; later ones glide.
      caret.style.transition = shown ? "" : "none";
      caret.style.height = `${height}px`;
      caret.style.transform = `translate(${x}px, ${y}px)`;
      caret.style.visibility = "visible";
      shown = true;
      if (moved) {
        // Solid while typing or moving; the pulse resumes when it rests.
        caret.dataset.resting = "false";
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => (caret.dataset.resting = "true"), 500);
      }
    };
    // Deleting the last emote changes the layout after the selection event, so the caret is placed again once it has settled.
    const onSelection = () => {
      place(true);
      requestAnimationFrame(() => place(false));
    };
    const onFocus = () => place(false);
    document.addEventListener("selectionchange", onSelection);
    root.addEventListener("focus", onFocus);
    root.addEventListener("blur", hide);
    root.addEventListener("scroll", onSelection);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(root);
    return () => {
      clearTimeout(typingTimer);
      document.removeEventListener("selectionchange", onSelection);
      root.removeEventListener("focus", onFocus);
      root.removeEventListener("blur", hide);
      root.removeEventListener("scroll", onSelection);
      observer.disconnect();
    };
  }, [smoothCaret]);

  const render = (
    root: HTMLElement,
    runs: readonly InputRun[],
    marks: readonly CommandMark[] = [],
    ghosts: CommandGhosts | null = null,
  ) => {
    // Chips and empty pills are for a text without emotes (offsets of one line up with the other only then).
    const plain = runs.every((run) => run.type === "text");
    const nodes =
      marks.length > 0 && plain
        ? chipNodes(runs.map((run) => (run.type === "text" ? run.text : "")).join(""), marks)
        : runs.map((run) => {
            if (run.type === "text") return document.createTextNode(run.text);
            const emote = lookup(run.name);
            const img = document.createElement("img");
            img.src = emote?.url ?? "";
            img.alt = run.name;
            img.title = run.name;
            img.draggable = false;
            img.dataset.emote = run.name;
            img.className = "mx-px inline-block h-6 w-auto align-middle";
            return img;
          });
    root.replaceChildren(...nodes, ...(plain ? ghostNodes(ghosts) : []));
  };

  /** Turns finished emote names into images; returns the text. */
  const sync = (): { text: string; caret: number } => {
    const root = rootRef.current;
    if (!root) return { text: "", caret: 0 };
    const current = readRuns(root);
    const { text, emoteStarts } = runsToText(current);
    const caret = caretOffset(root);
    const desired = textToRuns(text, isEmote, emoteStarts);
    const plain = desired.every((run) => run.type === "text");
    const marks = plain ? (props.marks?.(text) ?? []) : [];
    const ghosts = plain ? (props.ghosts?.(text) ?? null) : null;
    if (
      !sameRuns(current, desired) ||
      !sameMarks(readChips(root), marks) ||
      ghostSignature(root) !== signatureOf(ghosts) ||
      hasStrayMarkup(root)
    ) {
      render(root, desired, marks, ghosts);
      if (document.activeElement === root) placeCaret(root, caret);
    }
    return { text, caret };
  };

  useImperativeHandle(ref, () => ({
    focus: () => rootRef.current?.focus(),
    getText: () => (rootRef.current ? runsToText(readRuns(rootRef.current)).text : ""),
    getCaret: () => {
      const root = rootRef.current;
      if (!root) return 0;
      const focus = window.getSelection()?.focusNode;
      if (focus && root.contains(focus)) return caretOffset(root);
      return Math.min(lastCaret.current, runsToText(readRuns(root)).text.length);
    },
    setValue: (text, caret) => {
      const root = rootRef.current;
      if (!root) return;
      const runs = textToRuns(text, isEmote);
      const plain = runs.every((run) => run.type === "text");
      render(root, runs, plain ? (props.marks?.(text) ?? []) : [], plain ? (props.ghosts?.(text) ?? null) : null);
      lastCaret.current = caret;
      if (document.activeElement === root) placeCaret(root, caret);
    },
  }));

  /**
   * Backspace at the start of an argument (in its empty field, or right after its label): it removes the character before
   * the pill, the space, as if the label were not there. The browser would take the label, which then comes back.
   */
  const backspaceAtArgument = (): boolean => {
    const root = rootRef.current;
    const selection = window.getSelection();
    const focus = selection?.focusNode;
    if (!root || !focus || !root.contains(focus) || !selection?.isCollapsed) return false;
    const caret = caretOffset(root);
    const inField = [...root.childNodes].some((node) => isSlot(node) && node.contains(focus));
    if (!inField && !readChips(root).some((chip) => chip.kind === "arg" && chip.label && chip.start === caret)) return false;
    if (caret === 0) return true;
    const text = runsToText(readRuns(root)).text;
    const next = text.slice(0, caret - 1) + text.slice(caret);
    const runs = textToRuns(next, isEmote);
    const plain = runs.every((run) => run.type === "text");
    render(root, runs, plain ? (props.marks?.(next) ?? []) : [], plain ? (props.ghosts?.(next) ?? null) : null);
    placeCaret(root, caret - 1);
    props.onChange(next, caret - 1);
    return true;
  };

  const onInput = () => {
    if (composing.current) return;
    const { text, caret } = sync();
    props.onChange(text, caret);
  };

  // Plain text only, on one line: Kick shows line breaks as spaces anyway.
  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const media = [...event.clipboardData.files].find((file) => file.type.startsWith("image/") || file.type.startsWith("video/"));
    if (media && props.onPasteImage) {
      props.onPasteImage(media);
      return;
    }
    const text = event.clipboardData.getData("text/plain").replace(/[\r\n]+/g, " ");
    if (text) document.execCommand("insertText", false, text);
  };

  return (
    <div ref={wrapperRef} className="group/editor relative min-w-0 flex-1">
      {props.empty && (
        <span
          aria-hidden
          // A locked editor can still hold focus (the user was typing), but its placeholder is the timeout countdown.
          className={cn(
            "pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-nowrap text-[0.8125rem] text-fog transition-opacity duration-100",
            !props.disabled && "group-focus-within/editor:opacity-0",
          )}
        >
          {props.placeholderContent ?? <span className="truncate">{props.placeholder}</span>}
        </span>
      )}
      {smoothCaret && (
        <span
          ref={caretRef}
          aria-hidden
          data-decor-anim
          data-resting="true"
          className={cn(
            "pointer-events-none invisible absolute top-0 left-0 w-0.5 rounded-full bg-signal",
            "transition-transform duration-100 ease-out-quick",
            "data-[resting=true]:motion-safe:animate-[caret-pulse_0.7s_ease-in-out_infinite_alternate]",
          )}
        />
      )}
      <div
        ref={rootRef}
        id={props.id}
        role="textbox"
        aria-label={props.ariaLabel}
        aria-placeholder={props.placeholder}
        aria-autocomplete="list"
        aria-multiline={false}
        contentEditable={props.disabled ? false : "plaintext-only"}
        aria-disabled={props.disabled || undefined}
        suppressContentEditableWarning
        spellCheck={false}
        onInput={onInput}
        onKeyDown={(event) => {
          const settings = useSettings.getState();
          const kind = settings.typingSound && !props.disabled && !composing.current ? typingKeyKind(event) : null;
          if (kind) playKeystroke(settings.typingSoundId, settings.typingVolume, kind);
          if (event.key === "Backspace" && !event.ctrlKey && !event.metaKey && !event.altKey && backspaceAtArgument()) {
            event.preventDefault();
            return;
          }
          props.onKeyDown(event);
        }}
        onBlur={props.onBlur}
        onPaste={onPaste}
        onDragOver={(e) => {
          if (props.onPasteImage && [...e.dataTransfer.types].includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          const media = [...e.dataTransfer.files].find((file) => file.type.startsWith("image/") || file.type.startsWith("video/"));
          if (media && props.onPasteImage) props.onPasteImage(media);
        }}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
          onInput();
        }}
        className={cn(
          "relative max-h-28 min-h-8 overflow-y-auto py-1.5 text-[0.8125rem] leading-5 break-words whitespace-pre-wrap text-paper outline-none",
          smoothCaret && "caret-transparent",
          "cursor-text [&_img]:cursor-default",
        )}
      />
    </div>
  );
});

/**
 * Where the caret is, in viewport coordinates. A collapsed range has a rect inside text; next to an emote image or
 * in an empty editor it has none, so the neighbouring node (or the editor's own start) gives the position.
 */
function caretRect(root: HTMLElement, selected: Range): DOMRect | null {
  const range = selected.cloneRange();
  range.collapse(true);
  const own = range.getClientRects()[0];
  if (own && own.height > 0) return own;
  const rootBox = root.getBoundingClientRect();
  const style = getComputedStyle(root);
  const lineHeight = Number.parseFloat(style.lineHeight) || 20;
  // Nothing in the box (the last emote was just deleted): the caret is at its start, whatever the leftover nodes measure.
  if (!root.querySelector("img, [data-chiplabel]") && !(root.textContent ?? "").replace(/​/g, "").length) {
    return new DOMRect(
      rootBox.left + Number.parseFloat(style.paddingLeft),
      rootBox.top + Number.parseFloat(style.paddingTop),
      0,
      lineHeight,
    );
  }
  const near = (node: Node | undefined, side: "left" | "right"): DOMRect | null => {
    if (!(node instanceof Element)) return null;
    const box = node.getBoundingClientRect();
    return new DOMRect(side === "right" ? box.right : box.left, box.top, 0, box.height);
  };
  if (range.startContainer === root) {
    const before = near(root.childNodes[range.startOffset - 1], "right");
    if (before) return before;
    const after = near(root.childNodes[range.startOffset], "left");
    if (after) return after;
    return new DOMRect(
      rootBox.left + Number.parseFloat(style.paddingLeft),
      rootBox.top + Number.parseFloat(style.paddingTop),
      0,
      lineHeight,
    );
  }
  return null;
}

/** How a chip looks: a span with its own padding, so a command's parts sit apart like fields. */
/** The argument being typed is a little lighter than the others, like the focused field of a Discord command. */
const ACTIVE_ARG_CLASS = "mx-px box-decoration-clone rounded-md bg-white/[0.17] px-2 py-0.5 text-paper";

const CHIP_CLASS: Record<CommandMark["kind"], string> = {
  name: "mx-px box-decoration-clone rounded-md bg-signal/20 px-2 py-0.5 font-semibold text-signal",
  arg: "mx-px box-decoration-clone rounded-md bg-white/[0.09] px-2 py-0.5 text-paper",
};

/** The name of an argument inside its pill. It is not text: it cannot be edited, and never reaches the message (see `readRuns`). */
function labelNode(label: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.dataset.chiplabel = "1";
  // Its own, darker cell at the start of the pill; the value sits in the lighter cell after it.
  span.className = "mr-2 select-none rounded-l-md bg-black/45 px-2 py-0.5 text-white/45";
  span.textContent = label;
  return span;
}

const isLabel = (node: Node): boolean => node instanceof HTMLElement && node.dataset.chiplabel !== undefined;

/** The length of the text in a node, which is none for a label, an empty pill and the zero-width space of a field. */
function textLengthOf(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/\u200b/g, "").length;
  if (isLabel(node) || (node instanceof HTMLElement && node.dataset.ghost !== undefined)) return 0;
  let length = 0;
  for (const child of node.childNodes) length += textLengthOf(child);
  return length;
}

/** The editor's content for a text with marks: plain text between chips, a span for each mark. */
function chipNodes(text: string, marks: readonly CommandMark[]): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start > at) nodes.push(document.createTextNode(text.slice(at, mark.start)));
    const chip = document.createElement("span");
    chip.dataset.chip = mark.kind;
    // With a label the pill has no room of its own on the left: the label's cell is that room.
    const look = mark.active ? ACTIVE_ARG_CLASS : CHIP_CLASS[mark.kind];
    chip.className = mark.label ? look.replace("px-2", "pr-2") : look;
    if (mark.active) chip.dataset.active = "1";
    if (mark.label) {
      chip.dataset.label = mark.label;
      chip.append(labelNode(mark.label));
    }
    chip.append(document.createTextNode(text.slice(mark.start, mark.end)));
    nodes.push(chip);
    at = mark.end;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}

/** An empty pill for an argument still to come, with a dashed edge. */
const GHOST_CLASS = "ml-1 inline-block select-none rounded-md border border-dashed border-white/15 px-2 py-0.5 text-fog";
/**
 * The argument about to be typed is a field of its own, like a Discord command's: the caret sits inside it, its name shows as a
 * label next to the caret, and what is typed turns it into the argument's chip. It holds one zero-width space so that the caret has a
 * place in it; that character is never part of the text (see `readRuns`).
 */
const SLOT_CLASS = "ml-1 rounded-md bg-white/[0.17] py-0.5 pr-8 text-paper";
const ZERO_WIDTH = "\u200b";

/** The pills after the typed text. They are not editable and not part of the text (see `readRuns`). */
function ghostNodes(ghosts: CommandGhosts | null): Node[] {
  if (!ghosts) return [];
  const nodes: Node[] = ghosts.pills.map((pill) => {
    const span = document.createElement("span");
    if (pill.active) {
      span.dataset.slot = "1";
      span.dataset.label = pill.label;
      span.className = SLOT_CLASS;
      span.append(labelNode(pill.label), document.createTextNode(ZERO_WIDTH));
      return span;
    }
    span.contentEditable = "false";
    span.dataset.ghost = "pill";
    span.className = GHOST_CLASS;
    span.textContent = pill.label;
    return span;
  });
  if (ghosts.more > 0) {
    const more = document.createElement("span");
    more.contentEditable = "false";
    more.dataset.ghost = "more";
    more.className = "ml-2 inline-block select-none text-fog";
    more.textContent = t("+{more} more", { more: ghosts.more });
    nodes.push(more);
  }
  return nodes;
}

const isGhost = (node: Node): node is HTMLElement => node instanceof HTMLElement && node.dataset.ghost !== undefined;
const isSlot = (node: Node): node is HTMLElement => node instanceof HTMLElement && node.dataset.slot !== undefined;

/** What the pills in the editor say, to tell whether they are the ones that should be there. */
const ghostSignature = (root: HTMLElement): string =>
  [...root.childNodes]
    .filter((node): node is HTMLElement => isGhost(node) || isSlot(node))
    .map((node) => (node.dataset.slot !== undefined ? `slot:${node.dataset.label}` : `${node.dataset.ghost}:${node.textContent}`))
    .join("|");

const signatureOf = (ghosts: CommandGhosts | null): string =>
  ghosts
    ? [
        ...ghosts.pills.map((pill) => (pill.active ? `slot:${pill.label}` : `pill:${pill.label}`)),
        ...(ghosts.more > 0 ? [t("more:+{more} more", { more: ghosts.more })] : []),
      ].join("|")
    : "";

/**
 * Whether the browser put anything into the editor that we did not: typing over a selected chip makes it wrap the new text
 * in the chip's formatting (a `<font>`, a styled `<span>`, a `<b>`). Only emote images and plain chips belong there.
 */
function hasStrayMarkup(root: HTMLElement): boolean {
  for (const child of root.children) {
    if (child.nodeName === "BR") continue;
    if (child instanceof HTMLImageElement && child.dataset.emote) continue;
    if (isGhost(child)) continue;
    const onlyLabels = [...child.children].every(isLabel);
    if (isSlot(child) && onlyLabels && !child.hasAttribute("style")) continue;
    if (child instanceof HTMLSpanElement && child.dataset.chip && onlyLabels && !child.hasAttribute("style")) continue;
    return true;
  }
  return false;
}

/** The chips the editor has now, where they are in the text. */
function readChips(root: HTMLElement): CommandMark[] {
  const chips: CommandMark[] = [];
  let offset = 0;
  for (const child of root.childNodes) {
    if (isGhost(child)) continue;
    const length = textLengthOf(child);
    const kind = child instanceof HTMLElement ? child.dataset.chip : undefined;
    if (kind === "name" || kind === "arg")
      chips.push({
        start: offset,
        end: offset + length,
        kind,
        active: child instanceof HTMLElement && child.dataset.active === "1",
        ...(child instanceof HTMLElement && child.dataset.label ? { label: child.dataset.label } : {}),
      });
    offset += length;
  }
  return chips;
}

const sameMarks = (a: readonly CommandMark[], b: readonly CommandMark[]): boolean =>
  a.length === b.length &&
  a.every(
    (mark, i) =>
      mark.start === b[i]?.start &&
      mark.end === b[i]?.end &&
      mark.kind === b[i]?.kind &&
      Boolean(mark.active) === Boolean(b[i]?.active) &&
      mark.label === b[i]?.label,
  );

/** What the editor (or a slice of it) shows, as runs. */
function readRuns(node: Node): InputRun[] {
  const runs: InputRun[] = [];
  const walk = (parent: Node) => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.textContent ?? "").replace(/\u200b/g, "").replace(/\u00a0/g, " ");
        const last = runs[runs.length - 1];
        if (!text) continue;
        if (last?.type === "text") last.text += text;
        else runs.push({ type: "text", text });
      } else if (child instanceof HTMLImageElement && child.dataset.emote) {
        runs.push({ type: "emote", name: child.dataset.emote });
      } else if (child.nodeType === Node.ELEMENT_NODE && child.nodeName !== "BR" && !isGhost(child) && !isLabel(child)) {
        walk(child);
      }
    }
  };
  walk(node);
  return runs;
}

/** Caret position in the editor's text; the end when the selection is elsewhere. */
function caretOffset(root: HTMLElement): number {
  const selection = window.getSelection();
  const focus = selection?.focusNode;
  if (!selection || !focus || !root.contains(focus)) return runsToText(readRuns(root)).text.length;
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(focus, selection.focusOffset);
  return runsToText(readRuns(range.cloneContents())).text.length;
}

/** Puts the caret at a text offset; inside an emote's name means after the image. */
function placeCaret(root: HTMLElement, offset: number): void {
  const range = document.createRange();
  const slot = [...root.childNodes].find(isSlot);
  // At the end of the text, with a field waiting for the next argument: the caret goes in the field.
  if (slot && offset >= runsToText(readRuns(root)).text.length) {
    const field = slot.lastChild;
    range.setStart(field ?? slot, field ? (field.textContent?.length ?? 0) : 0);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return;
  }
  let left = offset;
  /** Walks the content in order, into chips; true once the caret has a place. */
  const visit = (parent: Node): boolean => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const length = (child.textContent ?? "").replace(/\u200b/g, "").length;
        if (left <= length) {
          range.setStart(child, left);
          return true;
        }
        left -= length;
      } else if (child instanceof HTMLImageElement) {
        const length = child.dataset.emote?.length ?? 0;
        if (left <= 0) {
          range.setStartBefore(child);
          return true;
        }
        if (left <= length) {
          range.setStartAfter(child);
          return true;
        }
        left -= length;
      } else if (child.nodeType === Node.ELEMENT_NODE && !isGhost(child) && !isLabel(child) && visit(child)) {
        return true;
      }
    }
    return false;
  };
  if (!visit(root)) {
    // Past the text: before the empty pills, which are not part of it.
    const pills = [...root.childNodes].findIndex(isGhost);
    range.setStart(root, pills >= 0 ? pills : root.childNodes.length);
  }
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
