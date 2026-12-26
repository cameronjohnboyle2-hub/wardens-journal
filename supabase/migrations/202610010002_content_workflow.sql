-- DM-only content management and reviewed imports. Apply after the identity migration.
begin;
alter table journal.items drop constraint known_kind;
alter table journal.items add constraint known_kind check
 (kind in ('thread','fact','creature','person','place','map','marker','memory','chapter','session','faction','handout'));
alter table journal.sources add column imported_revision bigint;
alter table journal.batches add column result jsonb, add column rolled_back_at timestamptz;
alter table journal.links drop constraint links_target_fkey;
alter table journal.links add constraint links_target_fkey foreign key(target) references journal.items deferrable initially deferred;

create function journal.document(item uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(i) || jsonb_build_object(
  '_source',(select to_jsonb(s) from journal.sources s where s.item_id=i.id),
  '_links',coalesce((select jsonb_agg(l.target order by l.target) from journal.links l where l.origin=i.id),'[]'),
  '_asset',(select to_jsonb(a) from journal.assets a where a.item_id=i.id))
 from journal.items i where i.id=item
$$;
create function journal.slug_ids(slugs text[]) returns uuid[] language plpgsql stable security definer set search_path='' as $$
declare ids uuid[];
begin
 if slugs is null or exists(select from unnest(slugs) s left join journal.characters c on c.slug=s and c.active where c.id is null)
 then raise exception 'Invalid recipients' using errcode='22023'; end if;
 select coalesce(array_agg(id order by id),'{}') into ids from journal.characters where slug=any(slugs) and active;
 return ids;
end $$;
-- Restore a snapshot without deleting identities or decreasing revisions.
create function journal.restore_document(item uuid, snap jsonb, new_revision bigint) returns void
language plpgsql security definer set search_path='' as $$
declare rowdata journal.items;
begin
 if snap is null then
  update journal.items set archived_at=now(),revision=new_revision where id=item;
  return;
 end if;
 rowdata:=jsonb_populate_record(null::journal.items,snap);
 update journal.items set parent_id=rowdata.parent_id,kind=rowdata.kind,title=rowdata.title,body=rowdata.body,
 aliases=rowdata.aliases,session_no=rowdata.session_no,sort_order=rowdata.sort_order,audience=rowdata.audience,
 recipients=rowdata.recipients,shareable=rowdata.shareable,published_at=rowdata.published_at,
 archived_at=rowdata.archived_at,revision=new_revision where id=item;
 delete from journal.sources where item_id=item;
 if jsonb_typeof(snap->'_source')='object' then
  insert into journal.sources select * from jsonb_populate_record(null::journal.sources,snap->'_source');
 end if;
 delete from journal.links where origin=item;
 insert into journal.links(origin,target) select item,x::uuid from jsonb_array_elements_text(coalesce(snap->'_links','[]')) x;
 delete from journal.assets where item_id=item;
 if jsonb_typeof(snap->'_asset')='object' then
  insert into journal.assets select * from jsonb_populate_record(null::journal.assets,snap->'_asset');
 end if;
end $$;
-- Internal write helper. Callers hold the shared transaction lock and authorize the actor.
create function journal.write_document(req uuid, item uuid, expected bigint, doc jsonb,
 batch uuid default null, source_digest text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare oldrow journal.items; result_id uuid:=coalesce(item,case when batch is not null then md5('journal:import:'||(doc->>'sourceKey'))::uuid else gen_random_uuid() end); before_doc jsonb;
 after_doc jsonb; ids uuid[]; target uuid; parent uuid; sc text; k text; title_text text; sourcekey text;
begin
 if req is null or jsonb_typeof(doc)<>'object' or octet_length(doc::text)>250000 or exists
 (select from jsonb_object_keys(doc) x where x not in
 ('sourceKey','parentId','kind','title','body','aliases','session','links','audience','published','archived','shareable','citation','note'))
 then raise exception 'Invalid document' using errcode='22023'; end if;
 select * into oldrow from journal.items where id=item for update;
 if item is not null and (not found or expected is null or oldrow.revision<>expected)
 then raise exception 'Conflict' using errcode='40001'; end if;
 if item is not null then before_doc:=journal.document(item); end if;
 k:=doc->>'kind'; title_text:=trim(doc->>'title');
 sourcekey:=coalesce(case when item is not null then oldrow.source_key end,doc->>'sourceKey','manual:'||result_id);
 if title_text is null or length(title_text) not between 1 and 200 or
 k not in ('thread','fact','creature','person','place','map','marker','memory','chapter','session','faction','handout') or
 length(coalesce(doc->>'body',''))>100000 or length(sourcekey)>160 or
 jsonb_typeof(coalesce(doc->'aliases','[]'))<>'array' or jsonb_array_length(coalesce(doc->'aliases','[]'))>30 or
 jsonb_typeof(coalesce(doc->'links','[]'))<>'array' or jsonb_array_length(coalesce(doc->'links','[]'))>100
 then raise exception 'Invalid document' using errcode='22023'; end if;
 sc:=coalesce(doc->'audience'->>'scope','dm');
 if sc not in ('dm','selected','party') then raise exception 'Invalid audience' using errcode='22023'; end if;
 ids:=journal.slug_ids(array(select jsonb_array_elements_text(coalesce(doc->'audience'->'to','[]'))));
 if (sc='selected')<>(cardinality(ids)>0) then raise exception 'Invalid audience' using errcode='22023'; end if;
 parent:=nullif(doc->>'parentId','')::uuid;
 if item is not null and parent is distinct from oldrow.parent_id then
  raise exception 'Parent cannot be changed' using errcode='22023'; end if;
 if coalesce((doc->>'published')::boolean,false) and sc<>'dm' and parent is not null and not exists
 (select from journal.items p where p.id=parent and p.published_at<=now() and p.archived_at is null
  and (p.audience='party' or (p.audience='selected' and sc='selected' and ids<@p.recipients)))
 then raise exception 'Parent unavailable' using errcode='40001'; end if;
 if item is null then
  insert into journal.items(id,source_key,parent_id,kind,title,body,aliases,session_no,audience,recipients,shareable,published_at,archived_at)
  values(result_id,sourcekey,parent,k,title_text,coalesce(doc->>'body',''),
   array(select jsonb_array_elements_text(coalesce(doc->'aliases','[]'))),nullif(doc->>'session','')::int,
   sc::journal.scope,ids,coalesce((doc->>'shareable')::boolean,false),
   case when (doc->>'published')::boolean then now() end,case when (doc->>'archived')::boolean then now() end);
 else
  update journal.items set kind=k,title=title_text,body=coalesce(doc->>'body',''),
   aliases=array(select jsonb_array_elements_text(coalesce(doc->'aliases','[]'))),
   session_no=nullif(doc->>'session','')::int,audience=sc::journal.scope,recipients=ids,
   shareable=coalesce((doc->>'shareable')::boolean,false),
   published_at=case when (doc->>'published')::boolean then coalesce(oldrow.published_at,now()) end,
   archived_at=case when (doc->>'archived')::boolean then coalesce(oldrow.archived_at,now()) end,
   revision=revision+1 where id=result_id;
 end if;
 delete from journal.links where origin=result_id;
 for target in select value::uuid from jsonb_array_elements_text(coalesce(doc->'links','[]')) loop
  if target=result_id or (batch is null and not exists(select from journal.items where id=target)) then
   raise exception 'Invalid link' using errcode='22023'; end if;
  insert into journal.links(origin,target) values(result_id,target);
 end loop;
 insert into journal.sources(item_id,citation,dm_note,digest,imported_revision)
 values(result_id,doc->>'citation',doc->>'note',source_digest,
  case when source_digest is not null then (select revision from journal.items where id=result_id) end)
 on conflict(item_id) do update set citation=excluded.citation,dm_note=excluded.dm_note,
 digest=coalesce(excluded.digest,journal.sources.digest),
 imported_revision=coalesce(excluded.imported_revision,journal.sources.imported_revision);
 after_doc:=journal.document(result_id);
 insert into journal.changes(request_id,actor,action,before_data,after_data,batch_id,request_data)
 values(req,auth.uid(),case when item is null then 'create' else 'edit' end,before_doc,after_doc,batch,
  jsonb_build_object('item',item,'expected',expected,'doc',doc));
 return result_id;
end $$;

create function public.journal_document(item uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 return journal.document(item);
end $$;
create function public.journal_save(req uuid, item uuid, expected bigint, doc jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare prior jsonb; existing journal.changes; result uuid;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into existing from journal.changes where request_id=req;
 if found then
  if existing.actor<>auth.uid() or existing.request_data is distinct from
   jsonb_build_object('item',item,'expected',expected,'doc',doc) then
   raise exception 'Conflict' using errcode='40001'; end if;
  return (existing.after_data->>'id')::uuid;
 end if;
 prior:=journal.snapshots();
 result:=journal.write_document(req,item,expected,doc);
 perform journal.bump(prior);
 return result;
end $$;

create function journal.reverse_document(change_id bigint, req uuid, batch uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare ch journal.changes; item uuid; current_rev bigint; before_doc jsonb; after_doc jsonb;
begin
 select * into ch from journal.changes where id=change_id;
 if not found or ch.action not in ('create','edit','asset') or exists(select from journal.changes where reverses=ch.id)
 then raise exception 'Conflict' using errcode='40001'; end if;
 item:=(ch.after_data->>'id')::uuid;
 select revision into current_rev from journal.items where id=item for update;
 if current_rev is distinct from (ch.after_data->>'revision')::bigint then raise exception 'Conflict' using errcode='40001'; end if;
 before_doc:=journal.document(item);
 perform journal.restore_document(item,ch.before_data,current_rev+1);
 after_doc:=journal.document(item);
 insert into journal.changes(request_id,actor,action,before_data,after_data,reverses,batch_id)
 values(req,auth.uid(),'undo',before_doc,after_doc,ch.id,batch);
end $$;
create function public.journal_document_undo(req uuid, change_id bigint) returns void
language plpgsql security definer set search_path='' as $$
declare prior jsonb; existing journal.changes;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into existing from journal.changes where request_id=req;
 if found then
  if existing.actor<>auth.uid() or existing.reverses is distinct from change_id then raise exception 'Conflict' using errcode='40001'; end if;
  return;
 end if;
 prior:=journal.snapshots();
 perform journal.reverse_document(change_id,req);
 perform journal.bump(prior);
end $$;

-- The object is uploaded privately first. Register only an immutable key owned by this item.
create function public.journal_asset(req uuid,item uuid,expected bigint,object_key text,mime text,alt text)
returns void language plpgsql security definer set search_path='' as $$
declare prior jsonb; before_doc jsonb; after_doc jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 if not exists(select from journal.items where id=item and revision=expected for update)
 then raise exception 'Conflict' using errcode='40001'; end if;
 if object_key !~ ('^'||item::text||'/[0-9a-f-]{36}$') or mime not in ('image/png','image/jpeg','image/webp','application/pdf')
 or length(trim(alt)) not between 1 and 500 then raise exception 'Invalid asset' using errcode='22023'; end if;
 prior:=journal.snapshots(); before_doc:=journal.document(item);
 insert into journal.assets(item_id,object_key,mime,alt_text) values(item,object_key,mime,alt)
 on conflict(item_id) do update set object_key=excluded.object_key,mime=excluded.mime,alt_text=excluded.alt_text;
 update journal.items set revision=revision+1 where id=item;
 after_doc:=journal.document(item);
 insert into journal.changes(request_id,actor,action,before_data,after_data)
 values(req,auth.uid(),'asset',before_doc,after_doc);
 perform journal.bump(prior);
end $$;

-- Staged batches contain reviewed text only. A source digest and the revision at
-- import distinguish upstream changes from subsequent manual edits.
create function journal.batch_diff(batch uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
  'key',e->'doc'->>'sourceKey','title',e->'doc'->>'title','id',i.id,'revision',i.revision,
  'status',case when i.id is null then 'addition'
   when s.digest=e->>'digest' then 'duplicate'
   when s.digest is null or s.imported_revision is distinct from i.revision then 'conflict'
   else 'modification' end) order by e->'doc'->>'sourceKey'),'[]')
 from journal.batches b cross join lateral jsonb_array_elements(b.payload->'entries') e
 left join journal.items i on i.source_key=e->'doc'->>'sourceKey'
 left join journal.sources s on s.item_id=i.id where b.id=batch
$$;
create function public.journal_stage(payload jsonb, digest text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b journal.batches;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 if digest !~ '^[a-f0-9]{64}$' or jsonb_typeof(payload->'entries') is distinct from 'array'
 or jsonb_array_length(payload->'entries') not between 1 and 200
 or octet_length(payload::text)>2000000 or payload->>'version' is distinct from '1'
 or exists(select from jsonb_array_elements(payload->'entries') e where
  coalesce(e->'doc'->>'sourceKey','') !~ '^[a-z0-9][a-z0-9._:-]{0,119}$'
  or coalesce(e->>'digest','') !~ '^[a-f0-9]{64}$')
 or (select count(distinct e->'doc'->>'sourceKey') from jsonb_array_elements(payload->'entries') e)
 <>jsonb_array_length(payload->'entries')
 then raise exception 'Invalid batch' using errcode='22023'; end if;
 insert into journal.batches(digest,payload,created_by) values(journal_stage.digest,journal_stage.payload,auth.uid())
 on conflict on constraint batches_digest_key do nothing;
 select * into b from journal.batches where journal.batches.digest=journal_stage.digest;
 if b.payload is distinct from payload then raise exception 'Conflict' using errcode='40001'; end if;
 return jsonb_build_object('id',b.id,'applied',b.applied_at is not null,'rolledBack',b.rolled_back_at is not null,
 'diff',journal.batch_diff(b.id));
end $$;
create function public.journal_batch_apply(batch uuid, keys text[], publish boolean, scope text, slugs text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare b journal.batches; e jsonb; d jsonb; diff jsonb; rowdiff jsonb; key text; parent uuid;
 links uuid[]; target uuid; item uuid; expected bigint; prior jsonb; result_data jsonb; ids uuid[];
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into b from journal.batches where id=batch for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 if b.applied_at is not null or b.rolled_back_at is not null then raise exception 'Conflict' using errcode='40001'; end if;
 if keys is null or cardinality(keys) not between 1 and 200 or cardinality(keys)<>(select count(distinct x) from unnest(keys) x)
 or scope not in ('dm','selected','party') or publish is null
 then raise exception 'Invalid selection' using errcode='22023'; end if;
 ids:=journal.slug_ids(slugs);
 if (scope='selected')<>(cardinality(ids)>0) or (not publish and scope<>'dm')
 then raise exception 'Invalid audience' using errcode='22023'; end if;
 diff:=journal.batch_diff(batch);
 if exists(select from unnest(keys) k left join lateral
  (select x from jsonb_array_elements(diff) x where x->>'key'=k) v on true
  where v.x is null or v.x->>'status' not in ('addition','modification'))
 then raise exception 'Conflict' using errcode='40001'; end if;
 if not publish and exists(select from journal.items i join jsonb_array_elements(diff) x
  on i.id=nullif(x->>'id','')::uuid where x->>'key'=any(keys) and i.published_at is not null and i.archived_at is null)
 then raise exception 'Published entries require explicit publication' using errcode='40001'; end if;
 prior:=journal.snapshots();
 -- Roots precede children. Links may point forward to other selected entries.
 for e in select value from jsonb_array_elements(b.payload->'entries')
  where value->'doc'->>'sourceKey'=any(keys)
  order by (value->'doc'->>'parentKey' is not null),value->'doc'->>'sourceKey'
 loop
  d:=e->'doc'; key:=d->>'sourceKey';
  select x into rowdiff from jsonb_array_elements(diff) x where x->>'key'=key;
  item:=nullif(rowdiff->>'id','')::uuid; expected:=nullif(rowdiff->>'revision','')::bigint;
  parent:=null;
  if d->>'parentKey' is not null then
   select id into parent from journal.items where source_key=d->>'parentKey';
   if parent is null then raise exception 'Missing parent' using errcode='22023'; end if;
  end if;
  links:='{}';
  for key in select jsonb_array_elements_text(coalesce(d->'linkKeys','[]')) loop
   select id into target from journal.items where source_key=key;
   if target is null and key=any(keys) then target:=md5('journal:import:'||key)::uuid; end if;
   if target is null then raise exception 'Missing link' using errcode='22023'; end if;
   links:=array_append(links,target);
  end loop;
  d:=(d-'parentKey'-'linkKeys') || jsonb_build_object('parentId',parent,'links',to_jsonb(links),
   'session',b.payload->'session','published',publish,'archived',false,'audience',jsonb_build_object('scope',scope,'to',to_jsonb(slugs)));
  perform journal.write_document(gen_random_uuid(),item,expected,d,batch,e->>'digest');
 end loop;
 result_data:=jsonb_build_object('keys',to_jsonb(keys),'count',cardinality(keys));
 update journal.batches set applied_at=now(),result=result_data where id=batch;
 perform journal.bump(prior);
 return result_data;
end $$;
create function public.journal_batch_rollback(batch uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b journal.batches; ch record; prior jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into b from journal.batches where id=batch for update;
 if not found or b.applied_at is null or b.rolled_back_at is not null then
  raise exception 'Conflict' using errcode='40001'; end if;
 prior:=journal.snapshots();
 for ch in select id from journal.changes where batch_id=batch and action in ('create','edit') order by id desc loop
  perform journal.reverse_document(ch.id,gen_random_uuid(),batch);
 end loop;
 update journal.batches set rolled_back_at=now() where id=batch;
 perform journal.bump(prior);
end $$;
create function public.journal_batches() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'createdBy',created_by,
 'applied',applied_at is not null,'rolledBack',rolled_back_at is not null,'diff',journal.batch_diff(id))
 order by applied_at desc nulls first,id) from journal.batches),'[]');
end $$;
-- The legacy audience undo must never partially undo an editor change.
create or replace function public.journal_submit(req uuid, op text, item uuid, expected bigint,
 scope text, slugs text[], reverse_id bigint default null) returns bigint
language plpgsql security definer set search_path='' as $$
declare ids text[];
begin
 if op='undo' and not exists(select from journal.changes where id=reverse_id and action in ('share','reveal'))
 then raise exception 'Conflict' using errcode='40001'; end if;
 if slugs is null or exists(select from unnest(slugs) s left join journal.characters c
 on c.slug=s and c.active where c.id is null) then raise exception 'Invalid audience' using errcode='22023'; end if;
 select coalesce(array_agg(c.id::text order by c.id),'{}') into ids from journal.characters c
 where c.slug=any(slugs) and c.active;
 return public.journal_change(req,op,item,expected,scope,ids,reverse_id);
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
     join journal.reads r on r.character_id=c.id and r.item_id=i.id and r.revision>=i.revision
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

create or replace function journal.projection(who uuid) returns jsonb language sql stable security definer
set search_path='' as $$
 with eligible as (select * from journal.visible(who))
 select coalesce(jsonb_agg(jsonb_build_object(
 'id',i.id,'parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',i.aliases,'session',i.session_no,'revision',i.revision,
 'unread',coalesce(r.revision,0)<i.revision,'assetAlt',a.alt_text,'hasFile',a.item_id is not null,'fileType',a.mime,
 'canShare',i.shareable and i.audience='selected' and exists
 (select from eligible p where p.id=i.parent_id and p.audience='party'),
 'links',array(select l.target from journal.links l join eligible t on t.id=l.target
 where l.origin=i.id order by l.target))
 order by i.session_no desc nulls last,i.sort_order,i.id),'[]'::jsonb)
 from eligible i left join journal.assets a on a.item_id=i.id
 left join journal.reads r on r.item_id=i.id and r.character_id=who
$$;
-- Audit snapshots are available only to the verified DM. Storage keys stay private.
create function public.journal_change_detail(change_id bigint) returns jsonb language plpgsql stable security definer
set search_path='' as $$
declare ch journal.changes;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 select * into ch from journal.changes where id=change_id;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 return jsonb_build_object('id',ch.id::text,'actor',ch.actor,'at',ch.created_at,'action',ch.action,
  'before',ch.before_data #- '{_asset,object_key}','after',ch.after_data #- '{_asset,object_key}',
  'batchId',ch.batch_id,'reverses',ch.reverses);
end $$;
revoke all on function public.journal_change_detail(bigint) from public,anon,authenticated;
grant execute on function public.journal_change_detail(bigint) to authenticated;
-- The editor receives private metadata only after the same MFA check as the desk.
create function public.journal_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 select jsonb_build_object(
 'items',coalesce((select jsonb_agg(jsonb_build_object(
  'id',i.id,'revision',i.revision,'sourceKey',i.source_key,
  'hasAsset',a.item_id is not null,'assetAlt',a.alt_text,
  'doc',jsonb_build_object('parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
   'aliases',i.aliases,'session',i.session_no,'links',coalesce((select jsonb_agg(l.target order by l.target)
    from journal.links l where l.origin=i.id),'[]'),
   'audience',journal.audience_json(i.audience::text,i.recipients),
   'published',i.published_at is not null,'archived',i.archived_at is not null,
   'shareable',i.shareable,'citation',coalesce(s.citation,''),'note',coalesce(s.dm_note,''))
  ) order by i.title,i.id) from journal.items i left join journal.sources s on s.item_id=i.id
   left join journal.assets a on a.item_id=i.id),'[]'),
 'operations',coalesce((select jsonb_object_agg(id::text,action) from journal.changes),'{}')
 ) into result;
 return result;
end $$;
revoke all on function public.journal_catalog() from public,anon,authenticated;
grant execute on function public.journal_catalog() to authenticated;
revoke all on all functions in schema journal from public,anon,authenticated;
-- Existing policy helpers remain available.
grant execute on function journal.me(),journal.is_dm() to authenticated;
revoke all on function public.journal_document(uuid),public.journal_save(uuid,uuid,bigint,jsonb),
 public.journal_document_undo(uuid,bigint),public.journal_asset(uuid,uuid,bigint,text,text,text),
 public.journal_stage(jsonb,text),public.journal_batch_apply(uuid,text[],boolean,text,text[]),
 public.journal_batch_rollback(uuid),public.journal_batches() from public,anon,authenticated;
grant execute on function public.journal_document(uuid),public.journal_save(uuid,uuid,bigint,jsonb),
 public.journal_document_undo(uuid,bigint),public.journal_asset(uuid,uuid,bigint,text,text,text),
 public.journal_stage(jsonb,text),public.journal_batch_apply(uuid,text[],boolean,text,text[]),
 public.journal_batch_rollback(uuid),public.journal_batches() to authenticated;
commit;
