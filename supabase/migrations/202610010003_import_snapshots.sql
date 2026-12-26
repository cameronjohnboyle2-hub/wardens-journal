begin;
create table journal.batch_entries (
 batch_id uuid not null references journal.batches(id),
 source_key text not null,
 proposed_document jsonb not null,
 proposed_digest text not null,
 staged_item_id uuid references journal.items(id),
 staged_revision bigint,
 staged_source_digest text,
 staged_document jsonb,
 status text not null check(status in ('addition','modification','duplicate','conflict','skipped','applied','rolled_back')),
 applied_change_id bigint references journal.changes(id),
 applied_revision bigint,
 applied_at timestamptz,
 primary key(batch_id,source_key)
);
alter table journal.batch_entries enable row level security;
revoke all on journal.batch_entries from public,anon,authenticated;

-- Capture only on a new staging operation or an explicit legacy restage.
create function journal.capture_batch(batch uuid) returns void language sql security definer set search_path='' as $$
 insert into journal.batch_entries(batch_id,source_key,proposed_document,proposed_digest,staged_item_id,
 staged_revision,staged_source_digest,staged_document,status)
 select b.id,e->'doc'->>'sourceKey',e->'doc',e->>'digest',i.id,i.revision,s.digest,journal.document(i.id),
 case when i.id is null then 'addition' when s.digest=e->>'digest' then 'duplicate'
 when s.digest is null or s.imported_revision is distinct from i.revision then 'conflict' else 'modification' end
 from journal.batches b cross join lateral jsonb_array_elements(b.payload->'entries') e
 left join journal.items i on i.source_key=e->'doc'->>'sourceKey'
 left join journal.sources s on s.item_id=i.id where b.id=batch
$$;
create function journal.entry_matches(e journal.batch_entries) returns boolean language sql stable security definer set search_path='' as $$
 select (select i.id from journal.items i where i.source_key=e.source_key) is not distinct from e.staged_item_id
 and (select i.revision from journal.items i where i.source_key=e.source_key) is not distinct from e.staged_revision
 and (select s.digest from journal.items i left join journal.sources s on s.item_id=i.id where i.source_key=e.source_key)
 is not distinct from e.staged_source_digest
$$;
create or replace function journal.batch_diff(batch uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('key',e.source_key,'title',e.proposed_document->>'title',
 'id',e.staged_item_id,'revision',e.staged_revision,'kind',e.proposed_document->>'kind',
 'status',case when e.status in ('addition','modification') and not journal.entry_matches(e) then 'conflict' else e.status end,
 'stale',not journal.entry_matches(e)) order by e.source_key),'[]')
 from journal.batch_entries e where e.batch_id=batch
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
 return jsonb_build_object('id',batch,'applied',(select applied_at is not null from journal.batches where id=batch),
 'rolledBack',(select rolled_back_at is not null from journal.batches where id=batch),
 'restageRequired',not exists(select from journal.batch_entries where batch_id=batch),
 'diff',journal.batch_diff(batch));
end $$;
create function public.journal_restage(batch uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 if not exists(select from journal.batches where id=batch and applied_at is null) or
 exists(select from journal.batch_entries where batch_id=batch) then raise exception 'Conflict' using errcode='40001'; end if;
 perform journal.capture_batch(batch);
end $$;
create function public.journal_import_compare(batch uuid,key text,decision text default null) returns jsonb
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
  else
   update journal.batch_entries set staged_item_id=i.id,staged_revision=i.revision,staged_source_digest=s,
   staged_document=journal.document(i.id),status=case when i.id is null then 'addition' else 'modification' end
   where batch_id=batch and source_key=key;
  end if;
 end if;
 return jsonb_build_object('key',key,'current',journal.document(i.id),'proposed',e.proposed_document,
 'staged',e.staged_document,'revision',i.revision);
end $$;
create or replace function public.journal_batch_apply(batch uuid, keys text[], publish boolean, scope text, slugs text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare b journal.batches; e journal.batch_entries; d jsonb; key text; parent uuid; links uuid[];
 target uuid; item uuid; prior jsonb; conflicts text[]; ids uuid[]; result_data jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into b from journal.batches where id=batch for update;
 if not found then raise exception 'Unavailable' using errcode='P0002'; end if;
 if b.applied_at is not null or b.rolled_back_at is not null or
 not exists(select from journal.batch_entries where batch_id=batch) then raise exception 'Conflict' using errcode='40001'; end if;
 if keys is null or cardinality(keys) not between 1 and 200 or cardinality(keys)<>(select count(distinct x) from unnest(keys) x)
 or scope not in ('dm','selected','party') or publish is null then raise exception 'Invalid selection' using errcode='22023'; end if;
 ids:=journal.slug_ids(slugs);
 if (scope='selected')<>(cardinality(ids)>0) or (not publish and scope<>'dm') then raise exception 'Invalid audience' using errcode='22023'; end if;
 perform 1 from journal.batch_entries where batch_id=batch and source_key=any(keys) order by source_key for update;
 perform 1 from journal.items where source_key=any(keys) order by source_key for update;
 select array_agg(k order by k) into conflicts from unnest(keys) k left join journal.batch_entries x
 on x.batch_id=batch and x.source_key=k where x.source_key is null or x.status not in ('addition','modification')
 or not journal.entry_matches(x);
 if cardinality(conflicts)>0 then return jsonb_build_object('conflicts',conflicts); end if;
 if not publish and exists(select from journal.batch_entries x join journal.items i on i.id=x.staged_item_id
 where x.batch_id=batch and x.source_key=any(keys) and i.published_at is not null and i.archived_at is null)
 then return jsonb_build_object('conflicts',keys); end if;
 prior:=journal.snapshots();
 for e in select * from journal.batch_entries x where x.batch_id=batch and x.source_key=any(keys)
 order by (x.proposed_document->>'parentKey' is not null),x.source_key loop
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
  d:=(d-'parentKey'-'linkKeys') || jsonb_build_object('parentId',parent,'links',to_jsonb(links),
  'session',b.payload->'session','published',publish,'archived',false,'audience',jsonb_build_object('scope',scope,'to',to_jsonb(slugs)));
  item:=journal.write_document(gen_random_uuid(),e.staged_item_id,e.staged_revision,d,batch,e.proposed_digest);
  update journal.batch_entries set status='applied',applied_at=now(),applied_revision=(select revision from journal.items where id=item),
   applied_change_id=(select max(id) from journal.changes where batch_id=batch and after_data->>'id'=item::text)
   where batch_id=batch and source_key=e.source_key;
 end loop;
 result_data:=jsonb_build_object('keys',to_jsonb(keys),'count',cardinality(keys));
 update journal.batches set applied_at=now(),result=result_data where id=batch;
 perform journal.bump(prior); return result_data;
end $$;
create or replace function public.journal_batch_rollback(batch uuid) returns void language plpgsql security definer set search_path='' as $$
declare b journal.batches; ch record; prior jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 select * into b from journal.batches where id=batch for update;
 if not found or b.applied_at is null or b.rolled_back_at is not null then raise exception 'Conflict' using errcode='40001'; end if;
 prior:=journal.snapshots();
 for ch in select id from journal.changes where batch_id=batch and action in ('create','edit') order by id desc loop
  perform journal.reverse_document(ch.id,gen_random_uuid(),batch);
 end loop;
 update journal.batch_entries set status='rolled_back' where batch_id=batch and status='applied';
 update journal.batches set rolled_back_at=now() where id=batch;
 perform journal.bump(prior);
end $$;
create or replace function public.journal_batches() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'applied',b.applied_at is not null,
 'rolledBack',b.rolled_back_at is not null,'restageRequired',not exists(select from journal.batch_entries e where e.batch_id=b.id),
 'diff',journal.batch_diff(b.id)) order by b.applied_at desc nulls first,b.id) from journal.batches b),'[]');
end $$;
revoke all on function public.journal_stage(jsonb,text),public.journal_restage(uuid),public.journal_import_compare(uuid,text,text)
 from public,anon,authenticated;
grant execute on function public.journal_stage(jsonb,text),public.journal_restage(uuid),public.journal_import_compare(uuid,text,text)
 to authenticated;
revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me(),journal.is_dm() to authenticated;
commit;
