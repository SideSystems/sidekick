/** A piece of user-written text: plain, or a link the app may open. */
export type TextPart = { kind: "text"; text: string } | { kind: "link"; text: string; url: string };

// [label](https://…) | https://… | name@host.tld
const TOKEN = /\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>"')\]]+)|([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;
/** Punctuation that ends a sentence rather than the URL. */
const TRAILING = /[.,;:!?]+$/;

/**
 * Splits text into plain parts and links: markdown links and bare URLs (https
 * only) and e-mail addresses (as mailto:). Nothing is rendered as HTML.
 */
export function linkify(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  const push = (part: TextPart) => {
    const previous = parts[parts.length - 1];
    if (part.kind === "text" && previous?.kind === "text") previous.text += part.text;
    else if (part.kind === "link" || part.text) parts.push(part);
  };

  for (const match of text.matchAll(TOKEN)) {
    const [whole, label, labelUrl, bareUrl, email] = match;
    let consumed = whole;
    let part: TextPart;
    if (label !== undefined && labelUrl !== undefined) {
      part = { kind: "link", text: label, url: labelUrl };
    } else if (bareUrl !== undefined) {
      consumed = bareUrl.replace(TRAILING, "");
      part = { kind: "link", text: consumed, url: consumed };
    } else if (email !== undefined) {
      consumed = email.replace(TRAILING, "");
      part = { kind: "link", text: consumed, url: `mailto:${consumed}` };
    } else {
      continue;
    }
    push({ kind: "text", text: text.slice(last, match.index) });
    push(part);
    last = match.index + consumed.length;
  }
  push({ kind: "text", text: text.slice(last) });
  return parts;
}
