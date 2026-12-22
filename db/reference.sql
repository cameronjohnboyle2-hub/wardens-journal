-- Design baseline for a fresh LOCAL Supabase database only.
-- Review, migrate and integration-test before deployment. Never expose journal via Data API.
begin;
create schema journal;
revoke all on schema journal from public, anon, authenticated;
alter default privileges in schema journal revoke execute on functions from public;
create type journal.scope as enum ('dm','selected','party');
create table journal.characters (
 id uuid primary key default gen_random_uuid(), slug text unique not null,
 name text not null, theme text not null, active boolean not null default true
);
create table journal.pins (
 character_id uuid primary key references journal.characters, encoded_hash text not null,
 rotated_at timestamptz not null default now()
);
create table journal.devices (
 user_id uuid primary key references auth.users on delete cascade,
 character_id uuid not null references journal.characters,
 expires_at timestamptz not null, revoked_at timestamptz
);
create index devices_character on journal.devices(character_id);
create table journal.dms (user_id uuid primary key references auth.users on delete cascade);
create table journal.throttle (
 bucket text primary key, attempts integer not null check (attempts>=0), reset_at timestamptz not null
);
create table journal.items (
 id uuid primary key default gen_random_uuid(), source_key text unique not null,
 parent_id uuid references journal.items, kind text not null,
 title text not null, body text not null default '', aliases text[] not null default '{}',
 session_no int check(session_no>0), sort_order int not null default 0,
 audience journal.scope not null default 'dm',
 recipients uuid[] not null default '{}', shareable boolean not null default false,
 published_at timestamptz, archived_at timestamptz,
 revision bigint not null default 1 check(revision>0),
 check (array_position(recipients,null::uuid) is null),
 check ((audience='selected')=(cardinality(recipients)>0)),
 check (parent_id is distinct from id),
 check (not shareable or (kind='fact' and parent_id is not null))
);
create index items_parent on journal.items(parent_id,sort_order);
create index items_session on journal.items(session_no desc);
create table journal.sources (
 item_id uuid primary key references journal.items, citation text, dm_note text, digest text
);
create table journal.links (
 origin uuid references journal.items, target uuid references journal.items,
 primary key(origin,target), check(origin<>target)
);
create table journal.assets (
 item_id uuid primary key references journal.items, object_key text unique not null,
 mime text not null, alt_text text not null
);
create table journal.reads (
 character_id uuid references journal.characters, item_id uuid references journal.items,
 revision bigint not null, seen_at timestamptz not null default now(),
 primary key(character_id,item_id)
);
create table journal.batches (
 id uuid primary key default gen_random_uuid(), digest text unique not null,
 payload jsonb not null, created_by uuid not null, applied_at timestamptz
);
create table journal.changes (
 id bigint generated always as identity primary key, request_id uuid unique not null,
 actor uuid not null, action text not null, before_data jsonb, after_data jsonb,
 batch_id uuid references journal.batches, reverses bigint references journal.changes,
 created_at timestamptz not null default now()
);
-- One opaque invalidation counter per character. No content is published via Realtime.
create table public.journal_ticks (
 character_id uuid primary key references journal.characters, version bigint not null default 0
);
alter table public.journal_ticks enable row level security;
revoke all on public.journal_ticks from public, anon, authenticated;
grant select on public.journal_ticks to authenticated;
do $$
declare r record;
begin
 for r in select tablename from pg_tables where schemaname='journal' loop
  execute format('alter table journal.%I enable row level security',r.tablename);
 end loop;
end $$;
revoke all on all tables in schema journal from public, anon, authenticated;

create function journal.me() returns uuid language sql stable security definer
 set search_path='' as $$
 select d.character_id from journal.devices d join journal.characters c on c.id=d.character_id
 where d.user_id=auth.uid() and d.revoked_at is null and d.expires_at>now() and c.active
$$;
create policy own_tick on public.journal_ticks for select to authenticated
 using (character_id=(select journal.me()));

-- Only roots and direct children. Reject deeper nesting in the write layer.
create function journal.visible(who uuid) returns setof journal.items
 language sql stable security invoker set search_path='' as $$
 with allowed as (
  select i.* from journal.items i
  where who is not null and i.published_at<=now() and i.archived_at is null
  and (i.audience='party' or (i.audience='selected' and who=any(i.recipients)))
 )
 select a.* from allowed a where a.parent_id is null or exists
 (select from allowed p where p.id=a.parent_id and p.parent_id is null)
$$;
-- Privileged projection with explicit safe fields. No raw records leave this function.
create function public.journal_feed() returns setof jsonb language sql stable security definer
 set search_path='' as $$
 with who as (select journal.me() as cid),
 eligible as (select v.* from who cross join lateral journal.visible(who.cid) v)
 select jsonb_build_object(
 'id',i.id,'parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',i.aliases,'session',i.session_no,
 'revision',i.revision,'unread',coalesce(r.revision,0)<i.revision,
 'assetAlt',a.alt_text,'canShare',i.shareable and i.audience='selected' and
 exists(select from eligible p where p.id=i.parent_id and p.audience='party'),
 'links',array(select l.target from journal.links l join eligible t on t.id=l.target where l.origin=i.id))
 from eligible i cross join who left join journal.assets a on a.item_id=i.id
 left join journal.reads r on r.item_id=i.id and r.character_id=who.cid
 order by i.session_no desc nulls last,i.sort_order,i.id
$$;
revoke all on all functions in schema journal from public,anon,authenticated;
grant usage on schema journal to authenticated;
grant execute on function journal.me() to authenticated;
revoke all on function public.journal_feed() from public,anon,authenticated;
grant execute on function public.journal_feed() to authenticated;
commit;
