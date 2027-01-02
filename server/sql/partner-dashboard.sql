-- The partners' Streamer Dashboard. Run once in the Supabase SQL editor, before deploying the server that uses it. Needs the
-- table `sidekick_partners` (see ../README.md). Running it again changes nothing.

begin;

-- What a partner shows on their channel. `layout_at` is also the version: a save says which one it started from.
alter table sidekick_partners add column if not exists layout jsonb;
alter table sidekick_partners add column if not exists layout_at timestamptz;
alter table sidekick_partners add column if not exists layout_by text;
alter table sidekick_partners add column if not exists spotify_hidden boolean not null default false;
alter table sidekick_partners add column if not exists blerp_hidden boolean not null default false;
alter table sidekick_partners add column if not exists blerp_name text;

-- Who else may edit it, such as the partner's moderator.
create table if not exists sidekick_partner_editors (
  partner_id bigint not null references sidekick_partners (kick_user_id) on delete cascade,
  editor_id bigint not null,
  name text not null,
  slug text not null,
  avatar_url text,
  added_at timestamptz not null default now(),
  primary key (partner_id, editor_id)
);
create index if not exists sidekick_partner_editors_editor on sidekick_partner_editors (editor_id);
alter table sidekick_partner_editors enable row level security; -- only the service key (this server) reads and writes

commit;
