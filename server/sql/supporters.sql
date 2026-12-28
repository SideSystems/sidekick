-- SideKick Supporters. Run once in the Supabase SQL editor. Only the service key (this server) reads and writes: every table has
-- row level security on and no policies. All or nothing: after an error nothing stays behind.

begin;

create table sidekick_supporters (
  id bigint generated always as identity primary key,
  kick_user_id bigint not null unique,
  kick_name text not null,
  twitch_user_id text unique,
  twitch_login text,
  on_twitch boolean not null default false,
  stripe_customer_id text unique,
  -- The monthly support as Stripe last told us. An older event never overwrites a newer one (sub_event_at).
  sub_id text,
  sub_status text,
  sub_period_end timestamptz,
  sub_cancels boolean not null default false,
  sub_event_at timestamptz,
  -- Given with the first support, in order.
  number integer unique,
  look jsonb not null default '{}',
  accent boolean not null default false,
  badge_hidden boolean not null default false,
  listed boolean not null default false,
  created_at timestamptz not null default now()
);

-- No name, e-mail or card data: those stay at Stripe.
create table sidekick_payments (
  id bigint generated always as identity primary key,
  supporter_id bigint not null references sidekick_supporters (id),
  stripe_id text not null unique,
  payment_intent text,
  kind text not null check (kind in ('once', 'month')),
  amount integer not null,
  currency text not null,
  days integer,
  period_start timestamptz,
  period_end timestamptz,
  paid_at timestamptz not null,
  check ((kind = 'once' and days > 0) or (kind = 'month' and period_end > period_start))
);

-- Full refunds and lost disputes. Apart from the payments, because Stripe may tell about a refund first.
create table sidekick_returns (
  payment_intent text primary key,
  returned_at timestamptz not null
);

create table sidekick_support_grants (
  id bigint generated always as identity primary key,
  supporter_id bigint not null references sidekick_supporters (id),
  days integer not null check (days between 1 and 3650),
  note text,
  created_at timestamptz not null default now()
);

create table sidekick_looks (
  supporter_id bigint not null references sidekick_supporters (id),
  look_id text not null,
  source text not null check (source in ('start', 'box')),
  gained_at timestamptz not null default now(),
  primary key (supporter_id, look_id)
);
-- One free choice at the start.
create unique index sidekick_looks_one_start on sidekick_looks (supporter_id) where source = 'start';

create table sidekick_box_days (
  supporter_id bigint not null references sidekick_supporters (id),
  day date not null,
  minutes integer not null default 0,
  last_beat timestamptz,
  opened_at timestamptz,
  primary key (supporter_id, day)
);

-- A supporter's own background. `id` is the file's name in the bucket. Others see an approved one only.
create table sidekick_backgrounds (
  id text primary key,
  supporter_id bigint not null references sidekick_supporters (id),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'removed')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- One report per person; `reporter` is a Kick user id.
create table sidekick_background_reports (
  background_id text not null references sidekick_backgrounds (id) on delete cascade,
  reporter bigint not null,
  created_at timestamptz not null default now(),
  primary key (background_id, reporter)
);

-- Private: the files leave only through this server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sidekick-backgrounds', 'sidekick-backgrounds', false, 1048576, array['video/mp4', 'video/webm', 'image/jpeg']);

create index sidekick_backgrounds_supporter on sidekick_backgrounds (supporter_id);
create index sidekick_payments_supporter on sidekick_payments (supporter_id);
create index sidekick_support_grants_supporter on sidekick_support_grants (supporter_id);

create sequence sidekick_supporter_number;
create function sidekick_number_supporter() returns trigger language plpgsql set search_path = public as $$
begin
  update sidekick_supporters set number = nextval('sidekick_supporter_number') where id = new.supporter_id and number is null;
  return new;
end $$;
create trigger sidekick_payments_number after insert on sidekick_payments for each row execute function sidekick_number_supporter();
create trigger sidekick_grants_number after insert on sidekick_support_grants for each row execute function sidekick_number_supporter();

-- Opens the oldest waiting box: marks its day and adds the piece together, or does neither. False when no box waits.
create function sidekick_open_box(p_supporter bigint, p_look text) returns boolean language plpgsql set search_path = public as $$
declare
  box date;
begin
  select day into box from sidekick_box_days
    where supporter_id = p_supporter and minutes >= 60 and opened_at is null
    order by day limit 1 for update skip locked;
  if box is null then
    return false;
  end if;
  update sidekick_box_days set opened_at = now() where supporter_id = p_supporter and day = box;
  insert into sidekick_looks (supporter_id, look_id, source) values (p_supporter, p_look, 'box');
  return true;
end $$;
revoke execute on function sidekick_open_box(bigint, text) from public, anon, authenticated;
grant execute on function sidekick_open_box(bigint, text) to service_role;

alter table sidekick_supporters enable row level security;
alter table sidekick_payments enable row level security;
alter table sidekick_returns enable row level security;
alter table sidekick_support_grants enable row level security;
alter table sidekick_looks enable row level security;
alter table sidekick_box_days enable row level security;
alter table sidekick_backgrounds enable row level security;
alter table sidekick_background_reports enable row level security;

-- Said outright, so it does not depend on what the project gives new tables by itself.
revoke all on sidekick_supporters, sidekick_payments, sidekick_returns, sidekick_support_grants, sidekick_looks, sidekick_box_days, sidekick_backgrounds, sidekick_background_reports from anon, authenticated;
grant select, insert, update, delete on sidekick_supporters, sidekick_payments, sidekick_returns, sidekick_support_grants, sidekick_looks, sidekick_box_days, sidekick_backgrounds, sidekick_background_reports to service_role;
revoke all on sequence sidekick_supporter_number from anon, authenticated;
grant usage on sequence sidekick_supporter_number to service_role;

commit;
