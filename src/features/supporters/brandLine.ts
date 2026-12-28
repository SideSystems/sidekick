import { LOGO, type Piece } from "@/features/home/DotHeading";

const BRAND = "SideKick";

/** A line of text with SideKick in its own colours and the logo in front of it. */
export function brandLine(text: string): Piece[] {
  const at = text.indexOf(BRAND);
  if (at < 0) return [text];
  const line: Piece[] = [text.slice(0, at), LOGO, { colored: BRAND }, text.slice(at + BRAND.length)];
  return line.filter((piece) => piece !== "");
}

/** The same, with what stands before SideKick on a line of its own. */
export function brandLines(text: string): Piece[][] {
  const at = text.indexOf(BRAND);
  return at > 0 ? [[text.slice(0, at).trimEnd()], brandLine(text.slice(at))] : [brandLine(text)];
}
