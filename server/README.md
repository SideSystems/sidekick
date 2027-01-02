# SideKick token proxy

A single serverless function that adds the Kick **client secret** to token requests, so the secret
never has to be part of the SideKick executable.

## Deploy (Vercel)

1. `cd server`, then `npx vercel` (first run links a new project; do not reuse another project).
2. Add two environment variables (Production), then redeploy:
   - `KICK_CLIENT_ID`
   - `KICK_CLIENT_SECRET`
3. The endpoint is `https://<project>.vercel.app/api/token`.
4. Put it into `.env.local` in the repo root's `src-tauri/` as `KICK_AUTH_PROXY=https://<project>.vercel.app/api/token`
   next to `KICK_CLIENT_ID=...` (no `KICK_CLIENT_SECRET` there) and build with `pnpm release`.

## What it accepts

Only `authorization_code` (with PKCE verifier and the fixed `http://localhost:51735/callback` redirect),
`refresh_token` and `client_credentials`. Codes and refresh tokens are useless without the user's own
login or PKCE verifier. Nothing is logged or stored.

## If the secret ever leaked

Regenerate it on https://kick.com/settings/developer and update `KICK_CLIENT_SECRET` in Vercel. Old
SideKick builds keep working because they never contained it.

## SideKick Partners (`/api/partners/<route>`)

Streamers apply from the app; the admin approves in the app. Every route but `list`, `showcase` (the partners with their live streams, for the website) and `layout` checks the user's Kick token with
`api.kick.com/public/v1/users` and `/channels`, so an application is always for the caller's own channel. Only tokens given to SideKick (`KICK_CLIENT_ID`) count, here and for supporters. The Discord link is
proven with a code in the streamer's Discord custom status, which the server reads from Lanyard itself.

Environment variables (Production), next to the ones above:

- `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (already used by `/api/ping`)
- `PARTNER_ADMIN_IDS`: Kick user ids of the admins, comma separated

Run once in the Supabase SQL editor:

````sql
create table sidekick_partners (
  kick_user_id bigint primary key,
  slug text not null,
  name text not null,
  avatar_url text,
  status text not null check (status in ('pending', 'approved', 'rejected', 'revoked')),
  discord_id text,
  discord_code text,
  discord_code_for text,
  discord_code_expires timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
alter table sidekick_partners enable row level security; -- only the service key (this server) reads and writes

Tests: `cd server && npm test`.

### Streamer Dashboard

A partner arranges blocks on their channel, and may let up to five other Kick users do it for them. Run
[`sql/partner-dashboard.sql`](sql/partner-dashboard.sql) once in the Supabase SQL editor, before the deploy.

| Route           | Who                                          | What                                                                                      |
| --------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `layout`        | public                                       | The blocks of an approved partner (`?id=`), or `null`; cached for 60 s                    |
| `dashboard`     | the partner or their editor                  | Blocks, switches, Blerp name, who published last; for the partner also the editors        |
| `layout-save`   | the partner or their editor                  | Checks and saves them; 409 `changed` when `base` is no longer the last version            |
| `layout-reset`  | admin                                        | `{ kickUserId }`: takes the blocks and the Blerp name away                                |
| `editor-find`   | the partner                                  | The Kick user behind a name (`?slug=`), to confirm before adding                          |
| `editor-add`    | the partner                                  | `{ kickUserId }`; name and picture come from Kick                                         |
| `editor-remove` | the partner; an editor only themselves       | `{ partnerId, kickUserId }`                                                               |
| `media` | the partner or their editor | `{ partnerId, kind, data }`: an own `icon` (PNG) or `picture` (JPEG) in base64; waits for an admin |
| `media-file` | public once approved; before, the partner, their editors and admins | The file (`?id=`) |
| `media-remove` | the partner or their editor | `{ partnerId, id }` |
| `media-pending` | admin | What waits for approval and what viewers see |
| `media-decide` | admin | `{ id, status }`: `approved` or `rejected`, which also takes one down |

`me` lists the channels the user may edit in `editorOf`.

### Sign in with Discord (`discord-oauth`)

Lets a partner connect Discord without Developer Mode. The app sends only the authorization code; the server exchanges it and reads the Discord id from Discord's `/users/@me`, so nobody can connect an account that isn't theirs.

1. Discord Developer Portal → New Application. Under OAuth2, add the redirect `http://localhost:51736/discord` exactly.
2. Set `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` in Vercel (Production), then redeploy.

Without them `me` returns `discordClientId: null` and the app shows only the manual Discord ID.

## SideKick Chat Badges (`/api/badges`)

Public list of SideKick Dev, Staff and Community Manager badges shown in Kick and Twitch chat. Approved SideKick Partners automatically receive the **SideKick Partner** badge from `sidekick_partners` and do not need rows here.

Run once in the Supabase SQL editor:

```sql
create table sidekick_badges (
  id bigint generated always as identity primary key,
  platform text not null check (platform in ('kick', 'twitch')),
  user_id text not null,
  username text,
  role text not null check (role in ('dev', 'staff', 'cm')),
  label text,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (platform, user_id, role)
);
alter table sidekick_badges enable row level security;

-- Lets partners hide/show their own SideKick Partner chat badge from Chat Identity settings:
alter table sidekick_partners add column if not exists badge_hidden boolean not null default false;
````

Example rows (you can also manage all badges directly inside SideKick under **Settings → SideKick Partner** as an admin):

```sql
insert into sidekick_badges (platform, user_id, username, role, label) values
  ('kick', '41234567', 'NightOwl', 'dev', null);
```

## SideKick Supporters (`/api/supporters/<route>`)

Who supports SideKick and what they wear. `list` and `design` are public and say nothing about payments. The other routes need the person's Kick
access token; a Kick channel is not needed. From a browser, `https://botti2k.com` (a stream overlay) may read these two.

| Route                                     | Method    | What it does                                                                                                                                            |
| ----------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`                                    | GET       | Everybody who supports or once did, without those who hide it. Cached for a minute.                                                                     |
| `design`                                  | GET       | The hearts and name styles of `list`, ready to draw. Generated: `npm test -- design -u` in the repo root.                                               |
| `me`                                      | GET       | The person's support, looks, boxes and settings. Stores nothing.                                                                                        |
| `look`                                    | POST      | Saves the look and the switches. Hiding works after the support ended too.                                                                              |
| `choose`                                  | POST      | The one free common or rare piece.                                                                                                                      |
| `link`                                    | POST      | Connects a Twitch account; `{ twitchToken }` must be a token given to SideKick.                                                                         |
| `unlink`                                  | POST      | Forgets the Twitch account.                                                                                                                             |
| `background`                              | POST      | The person's own background: `{ data }`, a base64 MP4, WebM or JPEG of at most 1 MB. Waits for approval.                                                |
| `background-remove`                       | POST      | Deletes it. Works after the support ended too.                                                                                                          |
| `background-file`                         | GET       | The file, `?id=`. Public once approved; before that for its owner and admins only.                                                                      |
| `background-report`                       | POST      | `{ id }`: one report per person.                                                                                                                        |
| `background-pending`, `background-decide` | GET, POST | For admins: what waits or was reported; `{ id, status: "approved" \| "rejected" \| "removed" }`.                                                        |
| `grant`                                   | POST      | Gives days by hand: `{ kickUserId, days, note }`. Only for ids in `PARTNER_ADMIN_IDS`.                                                                  |
| `checkout`                                | POST      | Starts a payment and returns `{ clientSecret, key }` for the card fields in the page: `{ plan: "month" \| "d30" \| "d365" \| "custom", amount, lang }`. |
| `portal`                                  | POST      | Opens Stripe's page to cancel, change the card and download receipts.                                                                                   |
| `login`, `callback`, `session`            |           | Sign-in with Kick on the shop page. Only its origin may call from a browser.                                                                            |
| `webhook`                                 | POST      | Stripe tells about payments. The only thing that turns support on.                                                                                      |

Setup:

1. Run `server/sql/supporters.sql` once in the Supabase SQL editor.
2. In Vercel, set `TWITCH_CLIENT_ID` to the client id the app signs in to Twitch with. `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and
   `PARTNER_ADMIN_IDS` are the same as for SideKick Partners.
3. In Vercel, set `SESSION_SECRET` (at least 32 random characters), `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET`. Preview
   deployments get Stripe's test keys and their own database, never the live ones: a customer made with one key is unknown to the other.
4. In Stripe, add a webhook endpoint at `https://<deployment>/api/supporters/webhook`, API version `2026-12-16.endive`, with the events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded` and `charge.dispute.closed`.
5. In Stripe's customer portal settings, allow cancelling at the end of the period, changing the card and the invoice history. Leave
   switching plans off.
6. In Kick's developer settings, add the return address `https://<deployment>/api/supporters/callback`.
7. Only to try the shop from a local copy of the website: `SHOP_ORIGIN` in a preview deployment.
