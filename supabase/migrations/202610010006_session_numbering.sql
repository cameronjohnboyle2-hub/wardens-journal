begin;
alter table journal.items add column session_part integer not null default 0 check(session_part>=0),
 add column session_title text check(char_length(session_title)<=200),
 add constraint session_details_require_number check(session_no is not null or (session_part=0 and session_title is null));
create index items_session_parts on journal.items(session_no desc,session_part desc);

-- Canonicalize legacy numbers, shorthand labels and structured session values.
create function journal.session_info(value jsonb, extra_part integer default null, extra_title text default null)
returns jsonb language plpgsql immutable set search_path='' as $$
declare n text; p text:='0'; t text; raw text;
begin
 if value is null or value='null'::jsonb then
  if coalesce(extra_part,0)<>0 or extra_title is not null then raise exception 'Session number required' using errcode='22023'; end if;
  return null;
 end if;
 if jsonb_typeof(value)='object' then
  if exists(select from jsonb_object_keys(value) k where k not in ('number','part','title')) then
   raise exception 'Invalid session fields' using errcode='22023'; end if;
  n:=value->>'number'; p:=coalesce(value->>'part','0'); t:=value->>'title';
 elsif jsonb_typeof(value)='string' then
  raw:=value#>>'{}';
  if raw !~ '^\d+(\.\d+)?$' then raise exception 'Invalid session label' using errcode='22023'; end if;
  n:=split_part(raw,'.',1); if position('.' in raw)>0 then p:=split_part(raw,'.',2); end if;
 elsif jsonb_typeof(value)='number' then
  n:=value#>>'{}';
  if n !~ '^\d+$' then raise exception 'Use a string or object for fractional sessions' using errcode='22023'; end if;
 else raise exception 'Invalid session' using errcode='22023'; end if;
 if extra_part is not null then p:=extra_part::text; end if;
 if extra_title is not null then t:=extra_title; end if;
 if n is null or n !~ '^\d{1,10}$' or p !~ '^\d{1,10}$' then
  raise exception 'Invalid session number or part' using errcode='22023'; end if;
 if n::bigint not between 1 and 2147483647 or p::bigint>2147483647 or char_length(t)>200 then
  raise exception 'Invalid session number or title' using errcode='22023'; end if;
 return jsonb_build_object('number',n::int,'part',p::int,'title',nullif(trim(t),''));
end $$;
create or replace function journal.restore_document(item uuid, snap jsonb, new_revision bigint) returns void
language plpgsql security definer set search_path='' as $$
declare rowdata journal.items;
begin
 if snap is null then
  update journal.items set archived_at=now(),revision=new_revision where id=item;
  return;
 end if;
 rowdata:=jsonb_populate_record(null::journal.items,snap);
 update journal.items set parent_id=rowdata.parent_id,kind=rowdata.kind,title=rowdata.title,body=rowdata.body,
 aliases=rowdata.aliases,session_no=rowdata.session_no,session_part=coalesce(rowdata.session_part,0),session_title=rowdata.session_title,sort_order=rowdata.sort_order,audience=rowdata.audience,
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
create or replace function journal.write_document(req uuid, item uuid, expected bigint, doc jsonb,
 batch uuid default null, source_digest text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare oldrow journal.items; result_id uuid:=coalesce(item,case when batch is not null then md5('journal:import:'||(doc->>'sourceKey'))::uuid else gen_random_uuid() end); before_doc jsonb;
 after_doc jsonb; ids uuid[]; target uuid; parent uuid; sc text; k text; title_text text; sourcekey text; sess jsonb;
begin
 if req is null or jsonb_typeof(doc)<>'object' or octet_length(doc::text)>250000 or exists
 (select from jsonb_object_keys(doc) x where x not in
 ('sourceKey','parentId','kind','title','body','aliases','session','sessionPart','sessionTitle','links','audience','published','archived','shareable','citation','note'))
 then raise exception 'Invalid document' using errcode='22023'; end if;
 select * into oldrow from journal.items where id=item for update;
 if item is not null and (not found or expected is null or oldrow.revision<>expected)
 then raise exception 'Conflict' using errcode='40001'; end if;
 if item is not null then before_doc:=journal.document(item); end if;
 sess:=journal.session_info(doc->'session',nullif(doc->>'sessionPart','')::int,doc->>'sessionTitle');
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
  insert into journal.items(id,source_key,parent_id,kind,title,body,aliases,session_no,session_part,session_title,audience,recipients,shareable,published_at,archived_at)
  values(result_id,sourcekey,parent,k,title_text,coalesce(doc->>'body',''),
   array(select jsonb_array_elements_text(coalesce(doc->'aliases','[]'))),(sess->>'number')::int,coalesce((sess->>'part')::int,0),sess->>'title',
   sc::journal.scope,ids,coalesce((doc->>'shareable')::boolean,false),
   case when (doc->>'published')::boolean then now() end,case when (doc->>'archived')::boolean then now() end);
 else
  update journal.items set kind=k,title=title_text,body=coalesce(doc->>'body',''),
   aliases=array(select jsonb_array_elements_text(coalesce(doc->'aliases','[]'))),
   session_no=(sess->>'number')::int,session_part=coalesce((sess->>'part')::int,0),session_title=sess->>'title',audience=sc::journal.scope,recipients=ids,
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

create or replace function journal.player_rep(who uuid,item uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with eligible as (select * from journal.visible(who))
 select jsonb_build_object('id',i.id,'parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',coalesce((select jsonb_agg(x order by x) from unnest(i.aliases) x),'[]'),
 'session',i.session_no,'sessionPart',i.session_part,'sessionTitle',i.session_title,'assetAlt',a.alt_text,'hasFile',a.item_id is not null,'fileType',a.mime,
 '_assetIdentity',a.object_key,'canShare',i.shareable and i.audience='selected' and exists
 (select from eligible p where p.id=i.parent_id and p.audience='party'),
 'links',coalesce((select jsonb_agg(l.target order by l.target) from journal.links l
 join eligible t on t.id=l.target where l.origin=i.id),'[]'))
 from eligible i left join journal.assets a on a.item_id=i.id where i.id=item
$$;
create or replace function journal.projection(who uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg((journal.player_rep(who,i.id)-'_assetIdentity') ||
 jsonb_build_object('revision',v.visible_revision,'unread',coalesce(r.revision,0)<v.visible_revision)
 order by i.session_no desc nulls last,i.session_part desc,i.sort_order,i.id),'[]')
 from journal.visible(who) i join journal.player_item_versions v on v.character_id=who and v.item_id=i.id and v.is_visible
 left join journal.reads r on r.character_id=who and r.item_id=i.id
$$;
create or replace function public.journal_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 select jsonb_build_object(
 'items',coalesce((select jsonb_agg(jsonb_build_object(
  'id',i.id,'revision',i.revision,'sourceKey',i.source_key,
  'hasAsset',a.item_id is not null,'assetAlt',a.alt_text,
  'doc',jsonb_build_object('parentId',i.parent_id,'kind',i.kind,'title',i.title,'body',i.body,
   'aliases',i.aliases,'session',i.session_no,'sessionPart',i.session_part,'sessionTitle',i.session_title,'links',coalesce((select jsonb_agg(l.target order by l.target)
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
-- The new representation adds default fields to existing items. Preserve read receipts.
update journal.player_item_versions v set visible_digest=md5(journal.player_rep(v.character_id,v.item_id)::text)
 where v.is_visible;
revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me(),journal.is_dm() to authenticated;
commit;
