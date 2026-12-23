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
 'assetAlt',a.alt_text,'hasFile',a.item_id is not null,'canShare',i.shareable and i.audience='selected' and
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


alter table journal.items add constraint known_kind check (kind in
 ('thread','fact','creature','person','place','map','marker','memory','chapter','session','faction'));
alter table journal.changes add column request_data jsonb;
insert into journal.characters(id,slug,name,theme)
 select md5('journal:character:'||slug)::uuid,slug,name,slug from (values
 ('leafland','Leafland'),('grug','Grug'),('galador','Galador'),('balasar','Balasar')) c(slug,name);
insert into public.journal_ticks(character_id) select id from journal.characters;

create function journal.is_dm() returns boolean language sql stable security definer
set search_path='' as $$
 select coalesce(auth.jwt()->>'aal'='aal2',false) and exists (
 select from journal.dms d join auth.users u on u.id=d.user_id
 where d.user_id=auth.uid() and not coalesce(u.is_anonymous,false)
 and u.email_confirmed_at is not null)
$$;
revoke all on function journal.is_dm() from public,anon,authenticated;
grant execute on function journal.is_dm() to authenticated;

create function journal.validate_item() returns trigger language plpgsql security definer
set search_path='' as $$
begin
 if new.parent_id is not null and not exists
 (select from journal.items p where p.id=new.parent_id and p.parent_id is null)
 then raise exception 'Invalid parent' using errcode='23514'; end if;
 if new.parent_id is not null and exists
 (select from journal.items c where c.parent_id=new.id)
 then raise exception 'Invalid depth' using errcode='23514'; end if;
 if exists (select from unnest(new.recipients) x(id)
 left join journal.characters c on c.id=x.id and c.active where c.id is null)
 or cardinality(new.recipients) <> (select count(distinct x) from unnest(new.recipients) x)
 then raise exception 'Invalid recipients' using errcode='23514'; end if;
 return new;
end $$;
create trigger validate_item before insert or update on journal.items
for each row execute function journal.validate_item();

-- A private snapshot includes every field that can change a projected feed.
create function journal.projection(who uuid) returns jsonb language sql stable security definer
set search_path='' as $$
 with eligible as (select * from journal.visible(who))
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',i.id,'parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',i.aliases,'session',i.session_no,'revision',i.revision,
 'unread',coalesce(r.revision,0)<i.revision,'assetAlt',a.alt_text,'hasFile',a.item_id is not null,
 'canShare',i.shareable and i.audience='selected' and exists
 (select from eligible p where p.id=i.parent_id and p.audience='party'),
 'links',array(select l.target from journal.links l join eligible t on t.id=l.target
 where l.origin=i.id order by l.target))
 order by i.session_no desc nulls last,i.sort_order,i.id),'[]'::jsonb)
 from eligible i left join journal.assets a on a.item_id=i.id
 left join journal.reads r on r.item_id=i.id and r.character_id=who
$$;
create function journal.snapshots() returns jsonb language sql stable security definer
set search_path='' as $$
 select coalesce(jsonb_object_agg(id::text,journal.projection(id)),'{}'::jsonb)
 from journal.characters where active
$$;
create function journal.bump(previous jsonb) returns void language plpgsql security definer
set search_path='' as $$
begin
 insert into public.journal_ticks(character_id,version)
 select id,1 from journal.characters where active
 and (previous->(id::text)) is distinct from journal.projection(id)
 on conflict(character_id) do update set version=public.journal_ticks.version+1;
end $$;

create function public.journal_state() returns jsonb language sql stable security definer
set search_path='' as $$
 select jsonb_build_object('character',c.slug,'characterId',c.id,'name',c.name,'version',t.version,
 'expiresAt',d.expires_at,'entries',journal.projection(c.id))
 from journal.characters c join public.journal_ticks t on t.character_id=c.id
 join journal.devices d on d.character_id=c.id and d.user_id=auth.uid()
 where c.id=journal.me()
$$;
create function public.journal_preview(slug text) returns jsonb language plpgsql stable security definer
set search_path='' as $$
declare result jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 select jsonb_build_object('character',c.slug,'characterId',c.id,'name',c.name,'version',t.version,
 'entries',journal.projection(c.id)) into result from journal.characters c
 join public.journal_ticks t on t.character_id=c.id where c.slug=journal_preview.slug and c.active;
 if result is null then raise exception 'Unavailable' using errcode='P0002'; end if;
 return result;
end $$;

-- Service-only credential operations. The server supplies a verified Auth user ID.
create function public.journal_pin_attempt(slug text, network_bucket text)
returns text language plpgsql security definer set search_path='' as $$
declare k text; n integer; h text;
begin
 perform pg_advisory_xact_lock(78122310);
 for k in select unnest(array['character:'||slug,'network:'||network_bucket]) loop
  insert into journal.throttle(bucket,attempts,reset_at) values(k,1,now()+interval '15 minutes')
  on conflict(bucket) do update set
   attempts=case when journal.throttle.reset_at<=now() then 1 else journal.throttle.attempts+1 end,
   reset_at=case when journal.throttle.reset_at<=now() then now()+interval '15 minutes' else journal.throttle.reset_at end
  returning attempts into n;
  if n>5 then raise exception 'Throttled' using errcode='P0001'; end if;
 end loop;
 delete from journal.throttle where reset_at < now()-interval '1 day';
 select p.encoded_hash into h from journal.pins p join journal.characters c on c.id=p.character_id
 where c.slug=journal_pin_attempt.slug and c.active;
 return h;
end $$;
create function public.journal_bind(uid uuid, slug text, verified_hash text, network_bucket text)
returns boolean language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
 perform pg_advisory_xact_lock(78122310);
 if not exists(select from auth.users where id=uid and is_anonymous)
 or exists(select from journal.devices where user_id=uid)
 or exists(select from journal.dms where user_id=uid) then return false; end if;
 select c.id into cid from journal.characters c join journal.pins p on p.character_id=c.id
 where c.slug=journal_bind.slug and c.active and p.encoded_hash=verified_hash;
 if cid is null then return false; end if;
 insert into journal.devices(user_id,character_id,expires_at) values(uid,cid,now()+interval '30 days');
 delete from journal.throttle where bucket in ('character:'||slug,'network:'||network_bucket);
 return true;
end $$;
create function public.journal_revoke_device(uid uuid) returns void language sql security definer
set search_path='' as $$ update journal.devices set revoked_at=now() where user_id=uid $$;
create function public.journal_rotate(cid uuid, encoded text, actor uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(78122310);
 if not exists(select from journal.dms d join auth.users u on u.id=d.user_id
 where d.user_id=actor and not coalesce(u.is_anonymous,false) and u.email_confirmed_at is not null)
 then raise exception 'Unauthorized' using errcode='42501'; end if;
 if not exists(select from journal.characters where id=cid and active)
 then raise exception 'Unavailable' using errcode='P0002'; end if;
 insert into journal.pins(character_id,encoded_hash) values(cid,encoded)
 on conflict(character_id) do update set encoded_hash=excluded.encoded_hash,rotated_at=now();
 update journal.devices set revoked_at=now() where character_id=cid and revoked_at is null;
end $$;

create function public.journal_read(item uuid, expected bigint) returns void
language plpgsql security definer set search_path='' as $$
declare cid uuid; rev bigint; previous jsonb;
begin
 perform pg_advisory_xact_lock(78122311);
 cid:=journal.me();
 if cid is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select revision into rev from journal.visible(cid) where id=item;
 if rev is null then raise exception 'Unavailable' using errcode='P0002'; end if;
 if rev<>expected then raise exception 'Conflict' using errcode='40001'; end if;
 previous:=journal.snapshots();
 insert into journal.reads(character_id,item_id,revision) values(cid,item,rev)
 on conflict(character_id,item_id) do update set revision=greatest(journal.reads.revision,excluded.revision),seen_at=now();
 perform journal.bump(previous);
end $$;

-- Audience changes and sharing use a single serialized transaction and immutable request IDs.
create function public.journal_change(req uuid, op text, item uuid, expected bigint,
 new_scope text, recipients text[], reverse_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); cid uuid; r journal.items; p journal.items; old journal.changes;
 prior jsonb; payload jsonb; before_row jsonb; after_row jsonb; ids uuid[]; result bigint;
begin
 perform pg_advisory_xact_lock(78122311);
 if op is null or op not in ('share','reveal','undo') then raise exception 'Invalid operation' using errcode='22023'; end if;
 if req is null then raise exception 'Invalid request' using errcode='22023'; end if;
 if actor is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 cid:=journal.me();
 if op='share' then
  if cid is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 elsif not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 payload:=jsonb_build_object('op',op,'item',item,'expected',expected,'scope',new_scope,
 'recipients',recipients,'reverse',reverse_id);
 select * into old from journal.changes where request_id=req;
 if found then
  if old.actor<>actor or old.request_data is distinct from payload then
   raise exception 'Conflict' using errcode='40001'; end if;
  return old.id;
 end if;
 if op='undo' then
  select * into old from journal.changes where id=reverse_id;
  if not found or old.action='undo' then raise exception 'Unavailable' using errcode='P0002'; end if;
  if exists(select from journal.changes where reverses=old.id) then
   raise exception 'Conflict' using errcode='40001'; end if;
  item:=(old.after_data->>'id')::uuid;
 end if;
 select * into r from journal.items where id=item for update;
 if not found or r.published_at is null or r.archived_at is not null then
  raise exception 'Unavailable' using errcode='P0002'; end if;
 if op='share' then
  if not exists(select from journal.visible(cid) where id=item)
  then raise exception 'Unavailable' using errcode='P0002'; end if;
  if not r.shareable or r.kind<>'fact' or r.audience<>'selected' or not exists
   (select from journal.items where id=r.parent_id and audience='party' and published_at<=now() and archived_at is null)
  then raise exception 'Unauthorized' using errcode='42501'; end if;
  new_scope:='party'; recipients:='{}';
 elsif op='undo' then
  if r.revision<>(old.after_data->>'revision')::bigint then raise exception 'Conflict' using errcode='40001'; end if;
  new_scope:=old.before_data->>'audience';
  select coalesce(array_agg(x::uuid),'{}') into ids from jsonb_array_elements_text(old.before_data->'recipients') x;
 elsif op<>'reveal' then raise exception 'Invalid operation' using errcode='22023'; end if;
 if op<>'undo' then
  if expected is null or r.revision<>expected then raise exception 'Conflict' using errcode='40001'; end if;
  begin
   select coalesce(array_agg(distinct x::uuid order by x::uuid),'{}') into ids from unnest(recipients) x;
  exception when invalid_text_representation then raise exception 'Invalid recipients' using errcode='22023'; end;
 end if;
 if new_scope is null or new_scope not in ('dm','selected','party')
 or (new_scope='selected')<>(cardinality(ids)>0)
 or exists(select from unnest(ids) x left join journal.characters c on c.id=x and c.active where c.id is null)
 then raise exception 'Invalid audience' using errcode='22023'; end if;
 if r.parent_id is not null then
  select * into p from journal.items where id=r.parent_id for update;
  if new_scope<>'dm' and (p.published_at is null or p.archived_at is not null or p.audience='dm'
  or (p.audience='selected' and (new_scope='party' or not ids<@p.recipients)))
  then raise exception 'Parent unavailable' using errcode='40001'; end if;
 end if;
 prior:=journal.snapshots(); before_row:=to_jsonb(r);
 update journal.items set audience=new_scope::journal.scope,recipients=ids,revision=revision+1
 where id=item returning * into r;
 after_row:=to_jsonb(r);
 insert into journal.changes(request_id,actor,action,before_data,after_data,reverses,request_data)
 values(req,actor,op,before_row,after_row,case when op='undo' then reverse_id end,payload)
 returning id into result;
 perform journal.bump(prior);
 return result;
end $$;

create function public.journal_dm_status() returns boolean language sql stable security definer
set search_path='' as $$ select journal.is_dm() $$;
create function public.journal_dm_candidate() returns boolean language sql stable security definer
set search_path='' as $$
 select exists(select from journal.dms d join auth.users u on u.id=d.user_id
 where d.user_id=auth.uid() and not coalesce(u.is_anonymous,false) and u.email_confirmed_at is not null)
$$;
-- Translate public character slugs inside the trusted transaction.
create function public.journal_submit(req uuid, op text, item uuid, expected bigint,
 scope text, slugs text[], reverse_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare ids text[];
begin
 if slugs is null or exists(select from unnest(slugs) s left join journal.characters c
 on c.slug=s and c.active where c.id is null) then
 raise exception 'Invalid audience' using errcode='22023'; end if;
 select coalesce(array_agg(c.id::text order by c.id),'{}') into ids from journal.characters c
 where c.slug=any(slugs) and c.active;
 return public.journal_change(req,op,item,expected,scope,ids,reverse_id);
end $$;

-- DM desk is a separate, MFA-protected view. Audit snapshots never leave the database.
create function journal.audience_json(s text, ids uuid[]) returns jsonb language sql stable
set search_path='' as $$
 select jsonb_build_object('scope',s,'to',coalesce(
 (select jsonb_agg(c.slug order by c.slug) from journal.characters c where c.id=any(ids)), '[]'::jsonb))
$$;
create function public.journal_desk() returns jsonb language plpgsql stable security definer
set search_path='' as $$
declare result jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 select jsonb_build_object(
 'characterIds',coalesce((select jsonb_object_agg(slug,id) from journal.characters where active),'{}'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object(
   'id',i.id,'title',i.title,'body',i.body,'kind',i.kind,'revision',i.revision,
   'audience',journal.audience_json(i.audience::text,i.recipients),
   'published',coalesce(i.published_at<=now() and i.archived_at is null,false),
   'delivered',coalesce((select jsonb_agg(c.slug order by c.slug) from journal.characters c
     where c.active and exists(select from journal.visible(c.id) v where v.id=i.id)),'[]'::jsonb),
   'read',coalesce((select jsonb_agg(c.slug order by c.slug) from journal.characters c
     join journal.reads r on r.character_id=c.id and r.item_id=i.id and r.revision>=i.revision
     where c.active and exists(select from journal.visible(c.id) v where v.id=i.id)),'[]'::jsonb)
 ) order by i.sort_order,i.id) from journal.items i),'[]'::jsonb),
 'changes',coalesce((select jsonb_agg(jsonb_build_object(
   'id',ch.id::text,'itemId',ch.after_data->>'id','title',ch.after_data->>'title',
   'action',case when ch.action='share' then 'Shared with party'
      when ch.action='undo' then 'Undo'
      when ch.after_data->>'audience'='dm' then 'Withdrawn' else 'Audience updated' end,
   'audience',journal.audience_json(ch.after_data->>'audience',
      array(select x::uuid from jsonb_array_elements_text(ch.after_data->'recipients') x)),
   'revision',(ch.after_data->>'revision')::bigint,
   'reversed',exists(select from journal.changes rev where rev.reverses=ch.id)
 ) order by ch.id desc) from journal.changes ch),'[]'::jsonb)
 ) into result;
 return result;
end $$;

create function public.journal_characters() returns jsonb language plpgsql stable security definer
set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'slug',slug,'name',name)
 order by name) from journal.characters where active),'[]'::jsonb);
end $$;

-- The caller must stream through the application. Storage has no player read policy.
create function public.journal_file(item uuid, preview_slug text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare cid uuid; result jsonb;
begin
 if preview_slug is null then
  cid:=journal.me();
  if cid is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 else
  if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
  select id into cid from journal.characters where slug=preview_slug and active;
 end if;
 select jsonb_build_object('key',a.object_key,'mime',a.mime) into result
 from journal.visible(cid) v join journal.assets a on a.item_id=v.id where v.id=item;
 if result is null then raise exception 'Unavailable' using errcode='P0002'; end if;
 return result;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('journal-private','journal-private',false,10485760,
 array['image/png','image/jpeg','image/webp','application/pdf']);
-- Prevent direct access even if another bucket has permissive policies.
create policy journal_private_deny on storage.objects as restrictive for all to anon,authenticated
 using (bucket_id<>'journal-private') with check (bucket_id<>'journal-private');
-- Only opaque per-character counters are published.
do $$ begin
 if not exists(select from pg_publication where pubname='supabase_realtime') then
  create publication supabase_realtime;
 end if;
 if not exists(select from pg_publication_tables where pubname='supabase_realtime'
   and schemaname='public' and tablename='journal_ticks') then
  alter publication supabase_realtime add table public.journal_ticks;
 end if;
end $$;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default.
revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me() to authenticated;
grant execute on function journal.is_dm() to authenticated;
revoke all on function public.journal_state(), public.journal_preview(text),
 public.journal_desk(), public.journal_file(uuid,text), public.journal_read(uuid,bigint),
 public.journal_change(uuid,text,uuid,bigint,text,text[],bigint),
 public.journal_submit(uuid,text,uuid,bigint,text,text[],bigint), public.journal_dm_status(), public.journal_dm_candidate(), public.journal_characters()
 from public,anon,authenticated;
grant execute on function public.journal_state(), public.journal_preview(text),
 public.journal_desk(), public.journal_file(uuid,text), public.journal_read(uuid,bigint),
 public.journal_submit(uuid,text,uuid,bigint,text,text[],bigint), public.journal_dm_status(), public.journal_dm_candidate(), public.journal_characters() to authenticated;
revoke all on function public.journal_pin_attempt(text,text), public.journal_bind(uuid,text,text,text),
 public.journal_revoke_device(uuid), public.journal_rotate(uuid,text,uuid)
 from public,anon,authenticated;
grant execute on function public.journal_pin_attempt(text,text), public.journal_bind(uuid,text,text,text),
 public.journal_revoke_device(uuid), public.journal_rotate(uuid,text,uuid) to service_role;
commit;
