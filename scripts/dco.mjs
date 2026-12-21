// The DCO check of .github/workflows/dco.yml: every commit of a pull request carries a `Signed-off-by:` line from its
// author (`git commit -s`), which certifies the Developer Certificate of Origin (https://developercertificate.org).
// Usage: node scripts/dco.mjs <base> <head>
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** What is wrong with `commits` ({ sha, email, message }), one line per commit; empty when every one is signed off. */
export function dcoErrors(commits) {
  return commits.flatMap(({ sha, email, message }) => {
    const signers = [...message.matchAll(/^Signed-off-by: .* <([^>]+)>\s*$/gm)].map((match) => match[1].toLowerCase());
    if (signers.length === 0) return [`${sha} has no Signed-off-by line`];
    if (!signers.includes(email.toLowerCase())) return [`${sha} is signed off, but not by its author ${email}`];
    return [];
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [base, head] = process.argv.slice(2);
  const log = execFileSync("git", ["log", "--no-merges", "--format=%h%x1f%ae%x1f%B%x1e", `${base}..${head}`], { encoding: "utf8" });
  const commits = log
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, email, message] = entry.split("\x1f");
      return { sha, email, message };
    });
  const errors = dcoErrors(commits);
  for (const error of errors) console.error(error);
  if (errors.length > 0) {
    console.error("\nSign off each commit with `git commit -s` (see CONTRIBUTING.md). To fix existing ones: git rebase --signoff");
    process.exit(1);
  }
  console.log(`${commits.length} commit(s) signed off.`);
}
