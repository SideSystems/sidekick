import { LOGO, type Piece } from "@/features/home/DotHeading";

/** With the endings Czech puts on it ("SideKicku"). */
const BRAND = /SideKick\p{L}*/u;

/** A line of text with SideKick in its own colours and the logo in front of it. */
export function brandLine(text: string): Piece[] {
  const found = BRAND.exec(text);
  if (!found) return [text];
  const [brand] = found;
  const at = found.index;
  const line: Piece[] = [text.slice(0, at), LOGO, { colored: brand }, text.slice(at + brand.length)];
  return line.filter((piece) => piece !== "");
}

/** The same, with what stands before SideKick on a line of its own. */
export function brandLines(text: string): Piece[][] {
  const at = text.search(BRAND);
  return at > 0 ? [[text.slice(0, at).trimEnd()], brandLine(text.slice(at))] : [brandLine(text)];
}
