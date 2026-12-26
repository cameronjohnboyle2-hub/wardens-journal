begin;
create or replace function public.journal_import_plan(batch uuid,selection jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare child record; choice jsonb; e journal.batch_entries; cur jsonb; prop jsonb; parent jsonb; audience jsonb;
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
 -- A restored parent can reveal existing children absent from the import.
 -- Selected children were already evaluated above with their proposed audience.
 for child in
  select i.id,i.source_key,i.title,i.revision,i.audience,i.recipients,p.source_key as root_key
  from journal.items p join journal.items i on i.parent_id=p.id
  where p.source_key in (select x->>'key' from jsonb_array_elements(selection) x)
    and not exists(select from jsonb_array_elements(selection) x where x->>'key'=i.source_key)
    and i.published_at<=now() and i.archived_at is null and i.audience<>'dm'
  order by i.id
 loop
  parent:=journal.import_proposal(batch,child.root_key,selection);
  if not coalesce((parent->>'published')::boolean,false) then continue; end if;
  for c in select id,slug from journal.characters where active order by slug loop
   if (parent->'audience'->>'scope'='party' or
       (parent->'audience'->>'scope'='selected' and parent->'audience'->'to' ? c.slug))
     and (child.audience='party' or c.id=any(child.recipients))
     and not exists(select from journal.visible(c.id) v where v.id=child.id) then
    newly:=jsonb_set(newly,array[c.slug],coalesce(newly->c.slug,'[]')||
      jsonb_build_array(jsonb_build_object('key',child.source_key,'title',child.title)),true);
    binding:=binding||jsonb_build_array(jsonb_build_object('recipient',c.slug,
      'indirectItem',child.id,'revision',child.revision));
   end if;
  end loop;
 end loop;
 select coalesce(jsonb_object_agg(slug,name),'{}') into names from journal.characters where active;
 return jsonb_build_object('new',additions,'modified',modifications,'published',published,'drafts',drafts,
 'conflicts',conflicts,'newlyVisible',newly,'characterNames',names,'dependencies',dependencies,'parentChanges',parent_change,
 'token',encode(sha256(convert_to(jsonb_build_object('batch',batch,'selection',selection,'binding',binding,'characters',names)::text,'UTF8')),'hex'));
end $$;

commit;
