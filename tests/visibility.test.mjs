// Executable examples of the intended behavior. Never use as client-side security.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const {characters,items}=JSON.parse(readFileSync(new URL('./scenario.json',import.meta.url)))
function feed(actor, rows=items) {
  if (!characters.includes(actor)) return []
  const allowed=rows.filter(x=>x.published && !x.archived &&
    (x.scope==='party'||(x.scope==='selected'&&x.to?.includes(actor))))
  const root=id=>allowed.find(x=>!x.parent&&x.id===id)
  const visible=allowed.filter(x=>!x.parent||root(x.parent))
  return visible.map(x=>({id:x.id,parentId:x.parent,kind:x.kind,session:x.session,title:x.title,body:x.body,aliases:x.aliases,
    links:x.links?.filter(id=>visible.some(y=>y.id===id)),
    canShare:!!(x.shareable&&x.kind==='fact'&&x.scope==='selected'&&root(x.parent)?.scope==='party')}))
}
const ids=(...args)=>feed(...args).map(i=>i.id)
const edit=(id,patch)=>items.map(x=>x.id===id?{...x,...patch}:x)
test('no binding defaults to no access',()=>assert.deepEqual(feed(null),[]))
test('alias resolves to Boris',()=>assert.equal(feed('grug').find(x=>x.aliases?.includes('Boston')).title,'Boris'))
test('only Leafland sees the private note',()=>assert.deepEqual(characters.filter(c=>ids(c).includes('note')),['leafland']))
test('a selected pair can see the tracks',()=>assert.deepEqual(characters.filter(c=>ids(c).includes('pair')),['grug','balasar']))
test('draft and hidden link targets leave no trace',()=>assert.doesNotMatch(JSON.stringify(feed('galador')),/note|fern|map|North door|Unseen memory|leafland/i))
test('targeted map reveal gates its marker too',()=>{
  const rows=edit('map',{scope:'selected',to:['grug']})
  assert.ok(ids('grug',rows).includes('pin'))
  assert.deepEqual(feed('leafland',rows),feed('leafland'))
})
test('only unlocked facts under a party root offer sharing',()=>{
  assert.deepEqual(feed('leafland').filter(i=>i.canShare).map(i=>i.id),['note'])
  assert.ok(!feed('leafland',edit('note',{shareable:false})).some(i=>i.canShare))
})
test('sharing leaves sibling facts private',()=>{
  const got=ids('galador',edit('note',{scope:'party',to:[]}))
  assert.ok(got.includes('note')&&!got.includes('pair'))
})
test('parent revocation hides formerly visible children',()=>{
  assert.ok(!ids('leafland',edit('q',{archived:true})).includes('note'))
})
test('a personal thread leaves no reference in other journals',()=>{
  assert.deepEqual(characters.filter(c=>ids(c).includes('debt')),['galador'])
  assert.doesNotMatch(JSON.stringify(feed('grug')),/receipt|spellbook/i)
})
test('one story has different observations and no assignments',()=>{
  const observations=c=>feed(c).filter(i=>i.parentId==='q').map(i=>i.title)
  assert.deepEqual(observations('leafland'),['Silver fern'])
  assert.deepEqual(observations('grug'),['Two tracks'])
  assert.deepEqual(observations('galador'),[])
  for(const row of items) {
    assert.ok(!['objective','quest','task'].includes(row.kind))
    for(const key of ['progress','priority','nextAction','status','reward','completed','pinned'])
      assert.ok(!(key in row))
  }
})
test('reveal and withdrawal change only visible related links',()=>{
  const links=rows=>feed('leafland',rows).find(i=>i.id==='q').links
  assert.deepEqual(links(items),['wolves'])
  assert.deepEqual(links(edit('map',{scope:'selected',to:['leafland']})),['map','wolves'])
  assert.deepEqual(links(edit('map',{scope:'party',archived:true})),['wolves'])
})
