begin;
create table journal.player_item_versions (
 character_id uuid not null references journal.characters(id),
 item_id uuid not null references journal.items(id),
 visible_revision bigint not null check(visible_revision>0),
 visible_digest text not null,
 is_visible boolean not null,
 primary key(character_id,item_id)
);
alter table journal.player_item_versions enable row level security;
revoke all on journal.player_item_versions from public,anon,authenticated;

-- This private representation excludes editorial metadata and read receipts.
-- The storage key participates only in the digest, never in a client projection.
create function journal.player_rep(who uuid,item uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with eligible as (select * from journal.visible(who))
 select jsonb_build_object('id',i.id,'parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',coalesce((select jsonb_agg(x order by x) from unnest(i.aliases) x),'[]'),
 'session',i.session_no,'assetAlt',a.alt_text,'hasFile',a.item_id is not null,'fileType',a.mime,
 '_assetIdentity',a.object_key,'canShare',i.shareable and i.audience='selected' and exists
 (select from eligible p where p.id=i.parent_id and p.audience='party'),
 'links',coalesce((select jsonb_agg(l.target order by l.target) from journal.links l
 join eligible t on t.id=l.target where l.origin=i.id),'[]'))
 from eligible i left join journal.assets a on a.item_id=i.id where i.id=item
$$;
insert into journal.player_item_versions(character_id,item_id,visible_revision,visible_digest,is_visible)
 select c.id,i.id,i.revision,md5(journal.player_rep(c.id,i.id)::text),true
 from journal.characters c cross join lateral journal.visible(c.id) i where c.active;

create or replace function journal.projection(who uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg((journal.player_rep(who,i.id)-'_assetIdentity') ||
 jsonb_build_object('revision',v.visible_revision,'unread',coalesce(r.revision,0)<v.visible_revision)
 order by i.session_no desc nulls last,i.sort_order,i.id),'[]')
 from journal.visible(who) i join journal.player_item_versions v on v.character_id=who and v.item_id=i.id and v.is_visible
 left join journal.reads r on r.character_id=who and r.item_id=i.id
$$;
create or replace function journal.snapshots() returns jsonb language sql stable security definer set search_path='' as $$
 select '{}'::jsonb
$$;
create or replace function journal.bump(previous jsonb) returns void language plpgsql security definer set search_path='' as $$
declare c record; entry_row record; rep jsonb; dig text; changed boolean;
begin
 for c in select id from journal.characters where active order by id loop
  changed:=false;
  for entry_row in select id from journal.visible(c.id) order by id loop
   rep:=journal.player_rep(c.id,entry_row.id); dig:=md5(rep::text);
   if not exists(select from journal.player_item_versions v where v.character_id=c.id and v.item_id=entry_row.id
    and v.is_visible and v.visible_digest=dig) then
    insert into journal.player_item_versions(character_id,item_id,visible_revision,visible_digest,is_visible)
    values(c.id,entry_row.id,1,dig,true) on conflict(character_id,item_id) do update set
     visible_revision=journal.player_item_versions.visible_revision+1,visible_digest=excluded.visible_digest,is_visible=true;
    changed:=true;
   end if;
  end loop;
  update journal.player_item_versions v set is_visible=false where v.character_id=c.id and v.is_visible
   and not exists(select from journal.visible(c.id) i where i.id=v.item_id);
  if found then changed:=true; end if;
  if changed then update public.journal_ticks set version=version+1 where character_id=c.id; end if;
 end loop;
end $$;
create or replace function public.journal_read(item uuid,expected bigint) returns void
language plpgsql security definer set search_path='' as $$
declare cid uuid; rev bigint;
begin
 perform pg_advisory_xact_lock(78122311);
 cid:=journal.me(); if cid is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select visible_revision into rev from journal.player_item_versions where character_id=cid and item_id=item and is_visible;
 if rev is null then raise exception 'Unavailable' using errcode='P0002'; end if;
 if rev is distinct from expected then raise exception 'Conflict' using errcode='40001'; end if;
 insert into journal.reads(character_id,item_id,revision) values(cid,item,rev)
 on conflict(character_id,item_id) do update set revision=greatest(journal.reads.revision,excluded.revision),seen_at=now();
end $$;
create or replace function public.journal_submit(req uuid,op text,item uuid,expected bigint,scope text,slugs text[],reverse_id bigint default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare ids text[]; cid uuid; editorial bigint; old journal.changes; result bigint;
begin
 perform pg_advisory_xact_lock(78122311);
 if op='undo' and not exists(select from journal.changes where id=reverse_id and action in ('share','reveal'))
 then raise exception 'Conflict' using errcode='40001'; end if;
 if slugs is null or exists(select from unnest(slugs) s left join journal.characters c on c.slug=s and c.active where c.id is null)
 then raise exception 'Invalid audience' using errcode='22023'; end if;
 select coalesce(array_agg(c.id::text order by c.id),'{}') into ids from journal.characters c where c.slug=any(slugs) and c.active;
 if op<>'share' then return public.journal_change(req,op,item,expected,scope,ids,reverse_id); end if;
 cid:=journal.me(); if cid is null then raise exception 'Unauthorized' using errcode='42501'; end if;
 select * into old from journal.changes where request_id=req;
 if found then
  if old.actor<>auth.uid() or old.action<>'share' or old.after_data->>'id' is distinct from item::text
   or (old.request_data->>'visibleExpected')::bigint is distinct from expected then
   raise exception 'Conflict' using errcode='40001'; end if;
  return old.id;
 end if;
 if not exists(select from journal.player_item_versions v where v.character_id=cid and v.item_id=item and v.is_visible)
 then raise exception 'Unavailable' using errcode='P0002'; end if;
 if not exists(select from journal.player_item_versions v where v.character_id=cid and v.item_id=item
 and v.is_visible and v.visible_revision=expected) then raise exception 'Conflict' using errcode='40001'; end if;
 select revision into editorial from journal.items where id=item for update;
 result:=public.journal_change(req,op,item,editorial,scope,ids,reverse_id);
 update journal.changes set request_data=request_data||jsonb_build_object('visibleExpected',expected) where id=result;
 return result;
end $$;
create or replace function public.journal_desk() returns jsonb language plpgsql stable security definer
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
     join journal.player_item_versions v on v.character_id=c.id and v.item_id=i.id and v.is_visible
     join journal.reads r on r.character_id=c.id and r.item_id=i.id and r.revision>=v.visible_revision
     where c.active and exists(select from journal.visible(c.id) v where v.id=i.id)),'[]'::jsonb)
 ) order by i.sort_order,i.id) from journal.items i),'[]'::jsonb),
 'changes',coalesce((select jsonb_agg(jsonb_build_object(
   'id',ch.id::text,'itemId',ch.after_data->>'id','title',ch.after_data->>'title',
   'createdAt',ch.created_at,'actor',ch.actor,'operation',ch.action,'action',case when ch.action='create' then 'Created'
      when ch.action='edit' then 'Edited' when ch.action='asset' then 'Attachment replaced'
      when ch.action='share' then 'Shared with party'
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

revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me(),journal.is_dm() to authenticated;
revoke all on function public.journal_read(uuid,bigint),public.journal_submit(uuid,text,uuid,bigint,text,text[],bigint)
 from public,anon,authenticated;
grant execute on function public.journal_read(uuid,bigint),public.journal_submit(uuid,text,uuid,bigint,text,text[],bigint) to authenticated;
commit;
