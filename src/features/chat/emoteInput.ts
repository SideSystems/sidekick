/**
 * The composer's content model: text with emotes shown as images. The text
 * form (emote names as words) is what gets sent; the runs are what's shown.
 */
export type InputRun = { type: "text"; text: string } | { type: "emote"; name: string };

/**
 * The text a sequence of runs stands for. An emote always stands as its own
 * word, so a space is added where the user deleted the one next to it.
 * Also returns where each emote starts, so a re-render keeps them as images.
 */
export function runsToText(runs: readonly InputRun[]): { text: string; emoteStarts: Set<number> } {
  let text = "";
  const emoteStarts = new Set<number>();
  let lastWasEmote = false;
  for (const run of runs) {
    if (run.type === "emote") {
      if (text && !/\s$/.test(text)) text += " ";
      emoteStarts.add(text.length);
      text += run.name;
      lastWasEmote = true;
    } else {
      const piece = run.text.replace(/ /g, " ").replace(/[\r\n]+/g, " ");
      if (lastWasEmote && piece && !/^\s/.test(piece)) text += " ";
      text += piece;
      if (piece) lastWasEmote = false;
    }
  }
  return { text, emoteStarts };
}

/**
 * Which words show as images: emote names followed by whitespace (a word still
 * being typed stays text, so "KEKW" can still become "KEKWait"), plus any that
 * already were images.
 */
export function textToRuns(text: string, isEmote: (name: string) => boolean, keepAt: ReadonlySet<number> = new Set()): InputRun[] {
  const runs: InputRun[] = [];
  const pieces = text.split(/(\s+)/);
  let offset = 0;
  const pushText = (piece: string) => {
    const last = runs[runs.length - 1];
    if (last?.type === "text") last.text += piece;
    else runs.push({ type: "text", text: piece });
  };
  pieces.forEach((piece, index) => {
    if (piece) {
      const isWord = index % 2 === 0;
      const followedBySpace = index + 1 < pieces.length;
      if (isWord && isEmote(piece) && (followedBySpace || keepAt.has(offset))) runs.push({ type: "emote", name: piece });
      else pushText(piece);
    }
    offset += piece.length;
  });
  return runs;
}

export function sameRuns(a: readonly InputRun[], b: readonly InputRun[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((run, i) => {
    const other = b[i];
    if (!other || other.type !== run.type) return false;
    return run.type === "text" ? other.type === "text" && other.text === run.text : other.type === "emote" && other.name === run.name;
  });
}
