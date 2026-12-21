# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately through GitHub instead:
[Report a vulnerability](https://github.com/SideSystems/sidekick/security/advisories/new) (the Security tab of this
repository). Only the maintainers can see the report.

Include what you found, how to reproduce it, and which version you used (Settings → About). The maintainers aim to answer within a
week. Once a fix is released, the advisory is published, with credit to you unless you prefer otherwise.

## What counts

Anything that could expose a user's accounts or computer, for example:

- tokens, cookies or the client secret leaking out of the app, its logs or the token proxy in `server/`;
- a way to make the app install an update that was not signed with the release key;
- a page or chat message that can call the app's native commands or open local files;
- the SideKick Partners and badges API accepting changes from someone who is not allowed to make them.

Bugs in Kick or Twitch themselves belong with Kick or Twitch.

## Supported versions

Only the latest release and the current SideKick Nightly get security fixes. The app updates itself, so a fix reaches
users with the next release.
