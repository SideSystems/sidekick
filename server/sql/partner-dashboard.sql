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
revoke all on sidekick_partner_editors from anon, authenticated;
grant select, insert, update, delete on sidekick_partner_editors to service_role;

-- The partners' own icons and pictures. `id` is the file's name in the bucket. Viewers see an approved one only.
create table if not exists sidekick_partner_media (
  id text primary key,
  partner_id bigint not null references sidekick_partners (kick_user_id) on delete cascade,
  kind text not null check (kind in ('icon', 'picture')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists sidekick_partner_media_partner on sidekick_partner_media (partner_id);
alter table sidekick_partner_media enable row level security;
revoke all on sidekick_partner_media from anon, authenticated;
grant select, insert, update, delete on sidekick_partner_media to service_role;

-- Private: the files leave only through this server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sidekick-partner-media', 'sidekick-partner-media', false, 1048576, array['image/png', 'image/jpeg'])
  on conflict (id) do nothing;

commit;
