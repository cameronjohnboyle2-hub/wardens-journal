begin;
-- Comparison documents contain only editorial fields needed by the DM review.
create function journal.import_current(key text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('sourceKey',i.source_key,'parentKey',p.source_key,'kind',i.kind,'title',i.title,'body',i.body,
 'aliases',i.aliases,'linkKeys',coalesce((select jsonb_agg(t.source_key order by t.source_key)
 from journal.links l join journal.items t on t.id=l.target where l.origin=i.id),'[]'),
 'session',case when i.session_no is not null then jsonb_build_object('number',i.session_no,'part',i.session_part,'title',i.session_title) end,
 'audience',journal.audience_json(i.audience::text,i.recipients),'published',i.published_at is not null,
 'archived',i.archived_at is not null,'shareable',i.shareable,'citation',coalesce(s.citation,''),'note',coalesce(s.dm_note,''))
 from journal.items i left join journal.items p on p.id=i.parent_id left join journal.sources s on s.item_id=i.id
 where i.source_key=key
$$;
create function journal.import_proposal(batch uuid,key text,selection jsonb) returns jsonb
language sql stable security definer set search_path='' as $$
 select e.proposed_document || jsonb_build_object('session',b.payload->'session',
 'audience',coalesce(c->'audience',cur->'audience','{"scope":"dm","to":[]}'::jsonb),
 'published',coalesce(c->'publish',cur->'published','false'::jsonb),
 'archived',false,'shareable',coalesce(e.proposed_document->'shareable','false'::jsonb),
 'citation',coalesce(e.proposed_document->'citation','""'::jsonb),'note',coalesce(e.proposed_document->'note','""'::jsonb))
 from journal.batch_entries e join journal.batches b on b.id=e.batch_id
 left join lateral (select value c from jsonb_array_elements(selection) where value->>'key'=key limit 1) chosen on true
 cross join lateral (select journal.import_current(key) cur) existing
 where e.batch_id=batch and e.source_key=key
$$;
create function public.journal_import_details(batch uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 if not exists(select from journal.batches where id=batch) then raise exception 'Unavailable' using errcode='P0002'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('key',e.source_key,'current',journal.import_current(e.source_key),
 'proposed',journal.import_proposal(batch,e.source_key,'[]'),'revision',e.staged_revision,
 'dependencies',coalesce((select jsonb_agg(k order by k) from (
 select e.proposed_document->>'parentKey' k union select jsonb_array_elements_text(coalesce(e.proposed_document->'linkKeys','[]'))
 ) refs where k is not null and not exists(select from journal.items i where i.source_key=k)),'[]'))
 order by e.source_key) from journal.batch_entries e where e.batch_id=batch),'[]');
end $$;

create function public.journal_import_plan(batch uuid,selection jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare choice jsonb; e journal.batch_entries; cur jsonb; prop jsonb; parent jsonb; audience jsonb;
 key text; parent_key text; c record; visible_now boolean; visible_after boolean; parent_visible boolean;
 additions int:=0; modifications int:=0; published int:=0; drafts int:=0; conflicts int:=0;
 newly jsonb:='{}'; dependencies jsonb:='[]'; binding jsonb:='[]'; parent_change jsonb:='[]'; names jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 if jsonb_typeof(selection) is distinct from 'array' or jsonb_array_length(selection)>200 then
  raise exception 'Invalid selection' using errcode='22023'; end if;
 if not exists(select from journal.batches where id=batch) then raise exception 'Unavailable' using errcode='P0002'; end if;
 for choice in select value from jsonb_array_elements(selection) order by value->>'key' loop
  key:=choice->>'key';
  select * into e from journal.batch_entries x where x.batch_id=batch and x.source_key=key;
  if not found then conflicts:=conflicts+1; continue; end if;
  cur:=journal.import_current(key); prop:=journal.import_proposal(batch,key,selection);
  if e.status<>'pending' or not journal.entry_matches(e) then conflicts:=conflicts+1; end if;
  if cur is null then additions:=additions+1; else modifications:=modifications+1; end if;
  if (prop->>'published')::boolean then published:=published+1; else drafts:=drafts+1; end if;
  parent_key:=prop->>'parentKey';
  if parent_key is not null then
   parent:=journal.import_current(parent_key);
   if exists(select from jsonb_array_elements(selection) x where x->>'key'=parent_key) then
    parent:=journal.import_proposal(batch,parent_key,selection);
    parent_change:=parent_change||jsonb_build_array(jsonb_build_object('key',key,'parent',parent_key));
   end if;
  else parent:=null; end if;
  dependencies:=dependencies||coalesce((select jsonb_agg(jsonb_build_object('key',key,'missing',k)) from (
   select parent_key k union select jsonb_array_elements_text(coalesce(prop->'linkKeys','[]'))
  ) refs where k is not null and not exists(select from journal.items i where i.source_key=k)
   and not exists(select from jsonb_array_elements(selection) x where x->>'key'=k)),'[]');
  binding:=binding||jsonb_build_array(jsonb_build_object('key',key,'entry',to_jsonb(e),'current',cur,'proposal',prop,
   'live',(select jsonb_build_object('id',i.id,'revision',i.revision,'digest',s.digest) from journal.items i left join journal.sources s on s.item_id=i.id where i.source_key=key),
   'parent',parent,'references',coalesce((select jsonb_agg(journal.import_current(k) order by k) from (
    select parent_key k union select jsonb_array_elements_text(coalesce(prop->'linkKeys','[]'))) refs where k is not null),'[]')));
  audience:=prop->'audience';
  for c in select id,slug,name from journal.characters where active order by slug loop
   visible_now:=exists(select from journal.visible(c.id) i where i.source_key=key);
   parent_visible:=parent_key is null or (coalesce((parent->>'published')::boolean,false)
    and not coalesce((parent->>'archived')::boolean,false) and
    (parent->'audience'->>'scope'='party' or (parent->'audience'->>'scope'='selected' and parent->'audience'->'to' ? c.slug)));
   visible_after:=coalesce((prop->>'published')::boolean,false) and parent_visible and
    (audience->>'scope'='party' or (audience->>'scope'='selected' and audience->'to' ? c.slug));
   if visible_after and not visible_now then
    newly:=jsonb_set(newly,array[c.slug],coalesce(newly->c.slug,'[]')||
     jsonb_build_array(jsonb_build_object('key',key,'title',prop->>'title')),true);
   end if;
  end loop;
 end loop;
 select coalesce(jsonb_object_agg(slug,name),'{}') into names from journal.characters where active;
 return jsonb_build_object('new',additions,'modified',modifications,'published',published,'drafts',drafts,
 'conflicts',conflicts,'newlyVisible',newly,'characterNames',names,'dependencies',dependencies,'parentChanges',parent_change,
 'token',encode(sha256(convert_to(jsonb_build_object('batch',batch,'selection',selection,'binding',binding,'characters',names)::text,'UTF8')),'hex'));
end $$;

create function public.journal_import_confirmed(batch uuid,req uuid,selection jsonb,confirmation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare plan jsonb;
begin
 if not journal.is_dm() then raise exception 'Unauthorized' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(78122311);
 -- A retry of a committed request is checked by the application handler.
 if exists(select from journal.import_applications where request_id=req) then
  return public.journal_import_apply(batch,req,selection);
 end if;
 plan:=public.journal_import_plan(batch,selection);
 if confirmation is null or confirmation is distinct from plan->>'token' then
  return jsonb_build_object('stalePlan',true);
 end if;
 return public.journal_import_apply(batch,req,selection);
end $$;
-- Only the confirmed entry point may apply imports from a client.
revoke all on function public.journal_import_apply(uuid,uuid,jsonb),public.journal_batch_apply(uuid,text[],boolean,text,text[]),
 public.journal_import_details(uuid),public.journal_import_plan(uuid,jsonb),public.journal_import_confirmed(uuid,uuid,jsonb,text)
 from public,anon,authenticated;
grant execute on function public.journal_import_details(uuid),public.journal_import_plan(uuid,jsonb),
 public.journal_import_confirmed(uuid,uuid,jsonb,text) to authenticated;
revoke all on all functions in schema journal from public,anon,authenticated;
grant execute on function journal.me(),journal.is_dm() to authenticated;
commit;
