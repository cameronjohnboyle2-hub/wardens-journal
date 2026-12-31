// Generate synthetic fixture SQL for a disposable local database only.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const fixture = JSON.parse(await readFile(new URL('../tests/scenario.json',import.meta.url),'utf8'));
export function uuid(namespace, key) {
  const h=createHash('md5').update('journal:'+namespace+':'+key).digest('hex').split('');
  return [h.slice(0,8).join(''),h.slice(8,12).join(''),h.slice(12,16).join(''),h.slice(16,20).join(''),h.slice(20).join('')].join('-');
}
const lit=v=>v===null ? 'null' : "'"+String(v).replaceAll("'","''")+"'";
const array=(a,type)=>'array['+a.map(lit).join(',')+']::'+type+'[]';
export function fixtureSql(data=fixture) {
  const ids=new Set(data.items.map(i=>i.id));
  if(ids.size!==data.items.length) throw Error('Duplicate fixture IDs');
  const chars=new Set(data.characters);
  const ordered=[...data.items.filter(i=>!i.parent),...data.items.filter(i=>i.parent)];
  const sql=['begin;'];
  for(const i of ordered) {
    if(!['dm','selected','party'].includes(i.scope) || (i.scope==='selected')!==!!i.to?.length ||
      i.to?.some(c=>!chars.has(c)) || (i.parent && !ids.has(i.parent)) ||
      i.links?.some(l=>!ids.has(l))) throw Error('Invalid fixture: '+i.id);
    sql.push('insert into journal.items(id,source_key,parent_id,kind,title,body,aliases,session_no,sort_order,audience,recipients,shareable,published_at,archived_at,revision) values ('+
      [lit(uuid('item',i.id)),lit('fixture:'+i.id),lit(i.parent?uuid('item',i.parent):null),lit(i.kind),lit(i.title),
      lit(i.body??''),array(i.aliases??[],'text'),i.session??'null',data.items.indexOf(i),lit(i.scope),
      array((i.to??[]).map(c=>uuid('character',c)),'uuid'),!!i.shareable,i.published?"'2000-01-01'":'null',
      i.archived?"'2000-01-02'":'null',i.revision??1].join(',')+');');
  }
  for(const i of data.items) for(const l of i.links??[]) {
    sql.push('insert into journal.links(origin,target) values ('+lit(uuid('item',i.id))+','+lit(uuid('item',l))+');');
  }
  sql.push("select journal.bump('{}'::jsonb);");
  sql.push('commit;');
  return sql.join('\n');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.env.JOURNAL_LOCAL_FIXTURE!=='1') throw Error('Set JOURNAL_LOCAL_FIXTURE=1 to print synthetic SQL.');
  console.log(fixtureSql());
}
