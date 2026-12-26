begin;
alter table journal.batch_entries drop constraint batch_entries_status_check;
update journal.batch_entries set status='pending' where status in ('addition','modification');
alter table journal.batch_entries add constraint batch_entries_status_check
 check(status in ('pending','duplicate','conflict','applied','skipped','rolled_back'));
create table journal.import_applications (
 id uuid primary key default gen_random_uuid(),
 batch_id uuid not null references journal.batches(id),
 actor uuid not null,
 request_id uuid not null unique,
 selection jsonb not null,
 source_keys text[] not null,
 change_ids bigint[] not null default '{}',
 applied_at timestamptz not null default now(),
 rolled_back_at timestamptz
);
alter table journal.import_applications enable row level security;
revoke all on journal.import_applications from public,anon,authenticated;
alter table journal.batch_entries add column application_id uuid references journal.import_applications(id);

-- Preserve prior applications and their original audited changes.
insert into journal.import_applications(batch_id,actor,request_id,selection,source_keys,change_ids,applied_at,rolled_back_at)
 select b.id,b.created_by,gen_random_uuid(),'[]',array_agg(e.source_key order by e.source_key),
 coalesce(array_agg(e.applied_change_id order by e.applied_change_id) filter(where e.applied_change_id is not null),'{}'),
 b.applied_at,b.rolled_back_at from journal.batches b join journal.batch_entries e on e.batch_id=b.id
 where b.applied_at is not null group by b.id;
update journal.batch_entries e set application_id=a.id from journal.import_applications a where a.batch_id=e.batch_id and e.status in ('applied','rolled_back');

create or replace function journal.capture_batch(batch uuid) returns void language sql security definer set search_path='' as $$
 insert into journal.batch_entries(batch_id,source_key,proposed_document,proposed_digest,staged_item_id,
 staged_revision,staged_source_digest,staged_document,status)
 select b.id,e->'doc'->>'sourceKey',e->'doc',e->>'digest',i.id,i.revision,s.digest,journal.document(i.id),
 case when i.id is null then 'pending' when s.digest=e->>'digest' then 'duplicate'
 when s.digest is null or s.imported_revision is distinct from i.revision then 'conflict' else 'pending' end
 from journal.batches b cross join lateral jsonb_array_elements(b.payload->'entries') e
 left join journal.items i on i.source_key=e->'doc'->>'sourceKey'
 left join journal.sources s on s.item_id=i.id where b.id=batch
$$;
create or replace function journal.batch_diff(batch uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('key',e.source_key,'title',e.proposed_document->>'title',
 'id',e.staged_item_id,'revision',e.staged_revision,'kind',e.proposed_document->>'kind',
 'status',case when e.status='pending' and not journal.entry_matches(e) then 'conflict' else e.status end,
 'stale',not journal.entry_matches(e),'applicationId',e.application_id) order by e.source_key),'[]')
 from journal.batch_entries e where e.batch_id=batch
$$;
create or replace function public.journal_import_compare(batch uuid,key text,decision text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e journal.batch_entries; i journal.items; s text;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into e from journal.batch_entries where batch_id=batch and source_key=key for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 select * into i from journal.items where source_key=key;
 select digest into s from journal.sources where item_id=i.id;
 if decision is not null then
  if e.status in ('applied','rolled_back') or decision not in ('keep','refresh') then raise exception 'Conflict' using errcode='40001'; end if;
  if decision='keep' then update journal.batch_entries set status='skipped' where batch_id=batch and source_key=key;
  else update journal.batch_entries set staged_item_id=i.id,staged_revision=i.revision,staged_source_digest=s,
   staged_document=journal.document(i.id),status='pending' where batch_id=batch and source_key=key;
  end if;
 end if;
 return jsonb_build_object('key',key,'current',journal.document(i.id),'proposed',e.proposed_document,
 'staged',e.staged_document,'revision',i.revision);
end $$;
create function journal.review_batch(batch uuid) returns jsonb language sql stable security definer set search_path='' as $$
 with counts as (select count(*) filter(where status='applied') a,count(*) filter(where status='rolled_back') r,
 count(*) filter(where status='pending' and journal.entry_matches(e)) p,
 count(*) filter(where status='conflict' or (status='pending' and not journal.entry_matches(e))) c
 from journal.batch_entries e where batch_id=batch)
 select jsonb_build_object('id',b.id,'session',b.payload->'session',
 'status',case when r>0 and a=0 then 'rolled_back' when r>0 then 'partially_rolled_back'
 when a>0 and p+c>0 then 'partially_applied' when a>0 then 'completed' else 'staged' end,
 'applied',a>0,'rolledBack',r>0 and a=0,
 'restageRequired',not exists(select from journal.batch_entries where batch_id=batch),
 'diff',journal.batch_diff(batch),
 'applications',coalesce((select jsonb_agg(jsonb_build_object('id',id,'keys',source_keys,'at',applied_at,
 'rolledBack',rolled_back_at is not null) order by applied_at,id) from journal.import_applications where batch_id=batch),'[]'))
 from journal.batches b cross join counts where b.id=batch
$$;
create or replace function public.journal_stage(payload jsonb,digest text) returns jsonb language plpgsql security definer set search_path='' as $$
declare existed uuid; batch uuid;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 if digest !~ '^[a-f0-9]{64}$' or jsonb_typeof(payload->'entries') is distinct from 'array'
 or jsonb_array_length(payload->'entries') not between 1 and 200 or octet_length(payload::text)>2000000
 or payload->>'version' is distinct from '1' or exists(select from jsonb_array_elements(payload->'entries') e where
 coalesce(e->'doc'->>'sourceKey','') !~ '^[a-z0-9][a-z0-9._:-]{0,119}$' or coalesce(e->>'digest','') !~ '^[a-f0-9]{64}$')
 or (select count(distinct e->'doc'->>'sourceKey') from jsonb_array_elements(payload->'entries') e)
 <>jsonb_array_length(payload->'entries') then raise exception 'Invalid batch' using errcode='22023'; end if;
 select id into existed from journal.batches b where b.digest=journal_stage.digest;
 insert into journal.batches(digest,payload,created_by) values(journal_stage.digest,journal_stage.payload,auth.uid())
 on conflict on constraint batches_digest_key do nothing;
 select b.id into batch from journal.batches b where b.digest=journal_stage.digest and b.payload=journal_stage.payload;
 if batch is null then raise exception 'Conflict' using errcode='40001'; end if;
 if existed is null then perform journal.capture_batch(batch); end if;
 return journal.review_batch(batch);
end $$;
create or replace function public.journal_batches() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(journal.review_batch(id) order by id desc) from journal.batches),'[]');
end $$;

-- Each selection includes its own publication and audience decision.
create function public.journal_import_apply(batch uuid,req uuid,selection jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b journal.batches; e journal.batch_entries; app journal.import_applications; choice jsonb; d jsonb;
 keys text[]; key text; missing text[]; deps jsonb:='[]'; conflicts text[]; prior jsonb; parent uuid; links uuid[];
 target uuid; item uuid; change_req uuid; changes bigint[]:='{}'; ids uuid[]; aud jsonb; pub boolean; oldaud jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into b from journal.batches where id=batch for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 select * into app from journal.import_applications where request_id=req;
 if found then
  if app.actor<>auth.uid() or app.batch_id<>batch or app.selection<>selection then raise exception 'Conflict' using errcode='40001'; end if;
  return jsonb_build_object('applicationId',app.id,'count',cardinality(app.source_keys));
 end if;
 if req is null or jsonb_typeof(selection) is distinct from 'array' or jsonb_array_length(selection) not between 1 and 200
 then raise exception 'Invalid selection' using errcode='22023'; end if;
 select array_agg(x->>'key' order by x->>'key') into keys from jsonb_array_elements(selection) x;
 if cardinality(keys)<>(select count(distinct x) from unnest(keys) x) or array_position(keys,null) is not null
 then raise exception 'Invalid selection' using errcode='22023'; end if;
 perform 1 from journal.batch_entries x where x.batch_id=batch and x.source_key=any(keys) order by x.source_key for update;
 perform 1 from journal.items i where i.source_key=any(keys) order by i.source_key for update;
 select array_agg(k order by k) into conflicts from unnest(keys) k left join journal.batch_entries x
 on x.batch_id=batch and x.source_key=k where x.source_key is null or x.status<>'pending' or not journal.entry_matches(x);
 if cardinality(conflicts)>0 then return jsonb_build_object('conflicts',conflicts); end if;
 -- Validate every reference and audience before the first write.
 for choice in select value from jsonb_array_elements(selection) loop
  key:=choice->>'key'; select * into e from journal.batch_entries where batch_id=batch and source_key=key;
  d:=e.proposed_document; missing:='{}';
  for key in select x from (
   select d->>'parentKey' x union all select jsonb_array_elements_text(coalesce(d->'linkKeys','[]'))) z where x is not null
  loop
   if not exists(select from journal.items where source_key=key) and not key=any(keys) then missing:=array_append(missing,key); end if;
  end loop;
  if cardinality(missing)>0 then deps:=deps||jsonb_build_array(jsonb_build_object('key',e.source_key,'missing',missing)); end if;
  select coalesce((choice->>'publish')::boolean,i.published_at is not null,false) into pub from (select 1) z left join journal.items i on i.id=e.staged_item_id;
  aud:=choice->'audience';
  if aud is null then
   select journal.audience_json(i.audience::text,i.recipients) into aud from journal.items i where i.id=e.staged_item_id;
   aud:=coalesce(aud,'{"scope":"dm","to":[]}'::jsonb);
  end if;
  if aud->>'scope' not in ('dm','selected','party') or jsonb_typeof(aud->'to') is distinct from 'array' then
   raise exception 'Invalid audience' using errcode='22023'; end if;
  ids:=journal.slug_ids(array(select jsonb_array_elements_text(aud->'to')));
  if ((aud->>'scope')='selected')<>(cardinality(ids)>0) or (not pub and aud->>'scope'<>'dm') then
   raise exception 'Invalid audience' using errcode='22023'; end if;
  if e.staged_item_id is not null and pub and coalesce((choice->>'allowBroaden')::boolean,false)=false then
   select journal.audience_json(i.audience::text,i.recipients) into oldaud from journal.items i where i.id=e.staged_item_id;
   if oldaud->>'scope'<>'party' and (aud->>'scope'='party' or
    exists(select from unnest(ids) x where not exists(select from journal.characters c
      where c.id=x and oldaud->'to' ? c.slug))) then
    raise exception 'Explicit visibility expansion required' using errcode='22023';
   end if;
  end if;
 end loop;
 if jsonb_array_length(deps)>0 then return jsonb_build_object('dependencies',deps); end if;
 insert into journal.import_applications(batch_id,actor,request_id,selection,source_keys)
 values(batch,auth.uid(),req,selection,keys) returning * into app;
 for e in select * from journal.batch_entries x where x.batch_id=batch and x.source_key=any(keys)
 order by (x.proposed_document->>'parentKey' is not null),x.source_key loop
  select value into choice from jsonb_array_elements(selection) where value->>'key'=e.source_key;
  d:=e.proposed_document; parent:=null;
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
  select coalesce((choice->>'publish')::boolean,i.published_at is not null,false) into pub from (select 1) z left join journal.items i on i.id=e.staged_item_id; aud:=choice->'audience';
  if aud is null then
   select journal.audience_json(i.audience::text,i.recipients) into aud from journal.items i where i.id=e.staged_item_id;
   aud:=coalesce(aud,'{"scope":"dm","to":[]}'::jsonb);
  end if;
  d:=(d-'parentKey'-'linkKeys')||jsonb_build_object('parentId',parent,'links',to_jsonb(links),
   'session',b.payload->'session','published',pub,'archived',false,'audience',aud);
  change_req:=gen_random_uuid();
  item:=journal.write_document(change_req,e.staged_item_id,e.staged_revision,d,batch,e.proposed_digest);
  select id into target from journal.items where id=item;
  update journal.batch_entries set status='applied',application_id=app.id,applied_at=now(),
   applied_revision=(select revision from journal.items where id=item),
   applied_change_id=(select id from journal.changes where request_id=change_req)
   where batch_id=batch and source_key=e.source_key;
  changes:=array_append(changes,(select id from journal.changes where request_id=change_req));
 end loop;
 update journal.import_applications set change_ids=changes where id=app.id;
 update journal.batches set applied_at=coalesce(applied_at,now()),rolled_back_at=null where id=batch;
 perform journal.bump('{}');
 return jsonb_build_object('applicationId',app.id,'count',cardinality(keys));
end $$;

create function public.journal_import_rollback(batch uuid,application uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare a journal.import_applications; ch bigint; prior jsonb; found_app boolean:=false;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 perform 1 from journal.batches where id=batch for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 prior:=journal.snapshots();
 for a in select * from journal.import_applications where batch_id=batch and rolled_back_at is null
 and (application is null or id=application) order by applied_at desc,id desc for update loop
  found_app:=true;
  for ch in select unnest(a.change_ids) order by 1 desc loop
   perform journal.reverse_document(ch,gen_random_uuid(),batch);
  end loop;
  update journal.import_applications set rolled_back_at=now() where id=a.id;
  update journal.batch_entries set status='rolled_back' where application_id=a.id;
 end loop;
 if not found_app then raise exception 'Conflict' using errcode='40001'; end if;
 if not exists(select from journal.import_applications where batch_id=batch and rolled_back_at is null) then
  update journal.batches set rolled_back_at=now() where id=batch;
 end if;
 perform journal.bump(prior);
end $$;

-- Compatibility for older clients, with the same snapshot checks and explicit decisions.
create or replace function public.journal_batch_apply(batch uuid,keys text[],publish boolean,scope text,slugs text[])
returns jsonb language sql security definer set search_path='' as $$
 select public.journal_import_apply(batch,gen_random_uuid(),coalesce((select jsonb_agg(jsonb_build_object(
 'key',k,'publish',publish,'audience',jsonb_build_object('scope',scope,'to',to_jsonb(slugs))))
 from unnest(keys) k),'[]'))
$$;
create or replace function public.journal_batch_rollback(batch uuid) returns void language sql security definer set search_path='' as $$
 select public.journal_import_rollback(batch,null)
$$;
revoke all on function public.journal_import_apply(uuid,uuid,jsonb),public.journal_import_rollback(uuid,uuid) from public,anon,authenticated;
grant execute on function public.journal_import_apply(uuid,uuid,jsonb),public.journal_import_rollback(uuid,uuid) to authenticated;
revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me(),journal.is_dm() to authenticated;
commit;
