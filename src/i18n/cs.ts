import { part1 } from "./cs/part1";
import { part2 } from "./cs/part2";
import { part3 } from "./cs/part3";
import { part4 } from "./cs/part4";
import { part5 } from "./cs/part5";
import { part6 } from "./cs/part6";
import { part7 } from "./cs/part7";
import { part8 } from "./cs/part8";
import { part9 } from "./cs/part9";

/** Czech: English text on the left, Czech on the right. See `index.ts`. The parts only split the file; they are one dictionary. */
export const cs: Readonly<Record<string, string>> = {
  ...part1,
  ...part2,
  ...part3,
  ...part4,
  ...part5,
  ...part6,
  ...part7,
  ...part8,
  ...part9,
};
