# Contributing to SideKick

Thanks for helping. Bug reports, fixes and translations are all welcome. For a bigger change, open an issue first so we can
agree on the approach before you spend time on it.

## Setting up

Follow [Building from source](docs/building.md). You need your own Kick developer app to sign in
(see [Your own Kick developer app](docs/building.md#your-own-kick-developer-app)); it takes a few minutes and nothing is shared
with the project.

`pnpm tauri dev` starts the app with the frontend reloading on save. Use your own channel when you try out anything that
writes to Kick or Twitch: chat messages, mod actions, clips, predictions or gifts. Never test on other people's channels.

## Making a change

1. Fork the repository and branch off `main`.
2. Keep each pull request to one change. Refactors go in their own pull request.
3. Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org) style, as in `git log`:
   `fix(chat): keep the reply box open after sending`, `feat(player): ...`, `docs: ...`.
4. Sign off every commit (see below).
5. Run the checks, then open the pull request and fill in the template.

### Code style

- Prettier formats the frontend, scripts and docs (`pnpm format`). Rust follows the style of the code around it.
- Comments are in English and say why the code does something, not what it does.
- Every text the user sees goes through `t()` from `@/i18n`. If you can, add the Czech translation to the file in `src/i18n/cs/` named after
  the feature's folder (`shared.ts` when several features use the text); otherwise say so in the pull request and someone will add it.
- New logic comes with a test: vitest next to the file (`*.test.ts`), Rust tests in the module's `tests` block.

### Checks

```sh
pnpm format:check
pnpm typecheck
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
cd server && npm test   # only if you changed server/
```

CI runs the same checks on every pull request, on Windows and Linux. On macOS they run after the merge and once a day.

## Sign-off (DCO)

SideKick uses the [Developer Certificate of Origin](https://developercertificate.org) instead of a contributor license
agreement. By signing off a commit you confirm that you wrote it, or otherwise have the right to submit it under the
project's license (GPL-3.0-or-later).

Sign off with `git commit -s`, which adds a line with your name and the e-mail of your commit author:

```text
Signed-off-by: Your Name <you@example.com>
```

A check on every pull request looks for it. To sign off commits you already made: `git rebase --signoff main`, then push
with `--force-with-lease`.

## Releases

Maintainers release by pushing a tag `vX.Y.Z`; GitHub Actions builds, signs and publishes it (see
[Releasing](docs/releasing.md)). SideKick Nightly is built from `main` every night. You do not need to bump versions or
write release notes in a pull request.

## Conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go through
[SECURITY.md](SECURITY.md), not public issues.
