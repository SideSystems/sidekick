import { useEffect, useState, type KeyboardEvent } from "react";
import type { SearchCategory } from "@/kick/unofficial/search";
import { useCategorySuggestions } from "../CategorySuggestions";
import { categoryQuery } from "../modCommands";

export interface CategoryPicker {
  categories: readonly SearchCategory[];
  index: number;
  pick(index: number): void;
  /** Whether the list used the key. */
  onKeyDown(event: KeyboardEvent): boolean;
}

/** /category name: the categories that match what is typed so far. `write` puts a finished command into the box. */
export function useCategoryPicker(draft: string, canModerate: boolean, write: (text: string, caret: number) => void): CategoryPicker {
  const typed = canModerate ? categoryQuery(draft) : null;
  const categories = useCategorySuggestions(typed);
  const [index, setIndex] = useState(0);
  // Start on the category that is typed out in full, if the list has it; the list's names, not its identity, decide when to reset.
  const names = categories.map((c) => c.name).join("|");
  useEffect(() => {
    const exact = categories.findIndex((c) => c.name.toLowerCase() === typed?.toLowerCase());
    setIndex(Math.max(0, exact));
  }, [typed, names]);

  const pick = (at: number) => {
    const name = categories[at]?.name;
    if (name) write(`/category ${name}`, `/category ${name}`.length);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (categories.length === 0) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setIndex((at) => (at + (event.key === "ArrowDown" ? 1 : -1) + categories.length) % categories.length);
      return true;
    }
    // Enter takes the highlighted category into the command; once the name is complete, it runs the command.
    const complete = categories[index]?.name.toLowerCase() === typed?.toLowerCase();
    if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey && !complete)) {
      event.preventDefault();
      pick(index);
      return true;
    }
    return false;
  };

  return { categories, index, pick, onKeyDown };
}
