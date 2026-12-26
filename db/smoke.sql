-- Run as the owner on a disposable LOCAL database after migration. Always rolls back.
begin;
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
begin
 select id into a from journal.characters where slug='leafland';
 select id into b from journal.characters where slug='grug';
 insert into journal.items(id,source_key,kind,title,audience,published_at)
 values(p,p::text,'thread','Test thread','party',now());
 insert into journal.items(id,parent_id,source_key,kind,title,audience,recipients,published_at)
 values(f,p,f::text,'fact','Test fact','selected',array[a],now());
 if not exists(select from journal.visible(a) where id=f)
 or exists(select from journal.visible(b) where id=f)
 then raise exception 'wrong fact audience'; end if;
 update journal.items set archived_at=now() where id=p;
 if exists(select from journal.visible(a) where id=f)
 then raise exception 'revoked root exposed a child'; end if;
 if has_table_privilege('authenticated','journal.items','SELECT')
 or has_function_privilege('anon','public.journal_feed()','EXECUTE')
 or has_function_privilege('authenticated','journal.visible(uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.journal_rotate(uuid,text,uuid)','EXECUTE')
 then raise exception 'unexpected grants'; end if;
end $$;
rollback;
