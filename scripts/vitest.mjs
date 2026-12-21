// Vitest 5 on Windows loads itself twice when the working directory's drive letter is lowercase ("c:\", as VS Code starts its
// terminals), and every test then fails with "failed to find the runner". Same folder, uppercase drive letter, then the usual CLI.
const cwd = process.cwd();
if (/^[a-z]:/.test(cwd)) process.chdir(cwd[0].toUpperCase() + cwd.slice(1));
await import("../node_modules/vitest/vitest.mjs");
