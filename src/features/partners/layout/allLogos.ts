/** Every logo of Simple Icons, by its slug. Over 5 MB, so it is only ever loaded with a dynamic `import()` (see BlockIcon.tsx). */
import * as simpleIcons from "simple-icons";

export const logos = Object.fromEntries(Object.values(simpleIcons).map(({ slug, title, path }) => [slug, { title, path }]));
