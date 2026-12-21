import { cs } from "./cs";

/**
 * The app's texts are written in English in the code, and each one goes through `t()`. A language other than English has a dictionary
 * from the English text to its own; a text the dictionary lacks stays in English, so a new text never breaks anything and a translation
 * can follow later. `{name}` in a text is filled from `vars`.
 *
 * `t` reads the language when it is called. The language switch remounts the app (see App), so every text is asked for again.
 */
export type Language = "en" | "cs";

export const LANGUAGES: readonly { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "cs", label: "Čeština" },
];

const DICTIONARIES: Record<Language, Readonly<Record<string, string>>> = { en: {}, cs };

/** The window's language when nothing is saved: Czech on a Czech system, English otherwise. */
export function systemLanguage(): Language {
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("cs") ? "cs" : "en";
}

let current: Language = systemLanguage();

export function setLanguage(language: Language): void {
  current = language;
  if (typeof document !== "undefined") document.documentElement.lang = language;
}

export function getLanguage(): Language {
  return current;
}

function fill(text: string, vars?: Readonly<Record<string, string | number>>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : text;
}

export function t(text: string, vars?: Readonly<Record<string, string | number>>): string;
export function t(text: string | undefined, vars?: Readonly<Record<string, string | number>>): string | undefined;
export function t(text: string | undefined, vars?: Readonly<Record<string, string | number>>): string | undefined {
  return text === undefined ? undefined : fill(DICTIONARIES[current][text] ?? text, vars);
}

/** Czech has three forms: 1, 2 to 4, and the rest (and 0). The dictionary holds them as "one|few|other". */
function czechForm(count: number): 0 | 1 | 2 {
  if (count === 1) return 0;
  return count >= 2 && count <= 4 ? 1 : 2;
}

/**
 * A text with a number in it. Written in English as its singular and its plural, with `{count}` in both; the dictionary is keyed by the
 * plural: \`"{count} streams": "{count} stream|{count} streamy|{count} streamů"\`.
 */
export function tn(count: number, one: string, other: string, vars?: Readonly<Record<string, string | number>>): string {
  const all = { ...vars, count };
  if (current === "en") return fill(count === 1 ? one : other, all);
  const forms = DICTIONARIES[current][other]?.split("|");
  if (!forms || forms.length < 3) return fill(count === 1 ? one : other, all);
  return fill(forms[czechForm(count)] as string, all);
}
