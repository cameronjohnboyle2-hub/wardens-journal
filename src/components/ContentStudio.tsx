"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatSession, sessionOf } from "@/lib/session";
import { ImportReview } from "./ImportReview";
import { CampaignPack } from "./CampaignPack";
import { api, ApiError } from "@/lib/client";
import { characters, names, type Audience, type Kind } from "@/lib/journal";
import { blankDocument, kinds, parseImport, type BatchReview, type Catalog, type CatalogItem,
  type ContentDocument } from "@/lib/content";

const message=(e:unknown)=>e instanceof Error?e.message:"The request could not be completed.";
function AudienceFields({value,onChange,disabled=false}:{value:Audience;onChange:(a:Audience)=>void;disabled?:boolean}) {
  return <fieldset disabled={disabled} className="audience-fields"><legend>Visibility</legend>
    <label>Audience<select aria-label="Audience" value={value.scope} onChange={e=>onChange({scope:e.target.value as Audience["scope"],to:[]})}>
      <option value="dm">DM only</option><option value="selected">Selected characters</option><option value="party">Entire party</option>
    </select></label>
    {value.scope==="selected" && <div className="recipient-grid">{characters.map(c=><label className="check-label" key={c}>
      <input type="checkbox" checked={value.to.includes(c)} onChange={e=>onChange({...value,to:e.target.checked?[...value.to,c]:value.to.filter(x=>x!==c)})}/>{names[c]}
    </label>)}</div>}
  </fieldset>;
}
function audienceLabel(a:Audience) {
  return a.scope==="dm"?"DM only":a.scope==="party"?"Entire party":a.to.map(c=>names[c]).join(", ")||"No recipients";
}
export function ContentStudio({mode,onChanged,onDirtyChange}:{mode:"entries"|"imports";onChanged:()=>void;onDirtyChange:(dirty:boolean)=>void}) {
  return mode==="entries"?<EntryEditor onChanged={onChanged} onDirtyChange={onDirtyChange}/>:<ImportStudio onChanged={onChanged}/>;
}
function EntryEditor({onChanged,onDirtyChange}:{onChanged:()=>void;onDirtyChange:(dirty:boolean)=>void}) {
  const [catalog,setCatalog]=useState<Catalog|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [doc,setDoc]=useState<ContentDocument>(blankDocument);
  const [revision,setRevision]=useState<number|null>(null);
  const [filter,setFilter]=useState("");
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const [review,setReview]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [alt,setAlt]=useState("");
  const [dirty,setDirty]=useState(false);
  useEffect(()=>{onDirtyChange(dirty);},[dirty,onDirtyChange]);
  const pending=useRef<{body:string;id:string}|null>(null);
  const load=useCallback(async()=>{
    const next=await api<Catalog>("dm/catalog");setCatalog(next);return next;
  },[]);
  useEffect(()=>{let live=true;api<Catalog>("dm/catalog").then(c=>{if(live)setCatalog(c);}).catch(e=>{if(live)setError(message(e));});return ()=>{live=false;};},[]);
  const item=catalog?.items.find(i=>i.id===selected);
  const patch=(part:Partial<ContentDocument>)=>{setDoc(d=>({...d,...part}));setDirty(true);setReview(false);setStatus("");};
  function select(i:CatalogItem|null) {
    if(dirty && !window.confirm("Discard unsaved changes?")) return;
    setSelected(i?.id??null);setRevision(i?.revision??null);setDoc(i?structuredClone(i.doc):blankDocument());
    setDirty(false);setReview(false);setError("");setStatus("");setFile(null);setAlt(i?.assetAlt??"");pending.current=null;
  }
  async function save() {
    setBusy(true);setError("");
    const body={id:selected,revision,doc:{...doc,aliases:doc.aliases.map(a=>a.trim()).filter(Boolean)}};
    try {
      const key=JSON.stringify(body);
      if(pending.current?.body!==key) pending.current={body:key,id:crypto.randomUUID()};
      const result=await api<{id:string}>("dm/documents",{...body,requestId:pending.current.id});
      pending.current=null;
      const next=await load();const saved=next.items.find(i=>i.id===result.id);
      if(saved){setSelected(saved.id);setRevision(saved.revision);setDoc(saved.doc);}
      setDirty(false);setReview(false);setStatus("Entry saved.");onChanged();
    } catch(e) {setError(message(e)+(e instanceof ApiError && e.status===409?" Your changes remain here. Reload the entry to compare.":""));}
    finally {setBusy(false);}
  }
  async function upload() {
    if(!selected || !revision || !file) return;
    setBusy(true);setError("");
    try {
      const form=new FormData();form.set("file",file);form.set("alt",alt);
      const res=await fetch("/api/dm/assets/"+selected,{method:"POST",headers:{"x-journal-revision":String(revision)},body:form,cache:"no-store"});
      const data=await res.json();
      if(!res.ok) throw Error(data.error??"Upload failed.");
      const next=await load();const saved=next.items.find(i=>i.id===selected);
      if(saved){setRevision(saved.revision);setDoc(saved.doc);}
      setFile(null);setStatus("Private attachment saved.");onChanged();
    } catch(e){setError(message(e));} finally{setBusy(false);}
  }
  const options=(catalog?.items??[]).filter(i=>i.id!==selected);
  return <div className="studio-grid">
    <aside className="studio-list"><h2>Entries</h2>
      <button onClick={()=>select(null)}>New entry</button>
      <label>Find entries<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Title or source key"/></label>
      {!catalog && !error && <p role="status">Loading entries…</p>}
      {catalog && <ul>{catalog.items.filter(i=>(i.doc.title+" "+i.sourceKey).toLowerCase().includes(filter.toLowerCase())).map(i=>
        <li key={i.id}><button className={i.id===selected?"selected":""} onClick={()=>select(i)} aria-current={i.id===selected?"true":undefined}>
          <strong>{i.doc.title}</strong><small>{i.doc.kind} · {i.doc.archived?"Archived":i.doc.published?"Published":"Draft"}</small>
        </button></li>)}</ul>}
    </aside>
    <section className="studio-editor"><h2>{selected?"Edit entry":"New entry"}</h2>
      {item && <p className="studio-meta">Revision {revision} · {item.sourceKey}</p>}
      {error && <p role="alert" className="desk-error">{error}</p>}
      {status && <p role="status">{status}</p>}
      <form onSubmit={e=>{e.preventDefault();setReview(true);}}>
        <div className="form-grid">
          <label>Kind<select value={doc.kind} onChange={e=>patch({kind:e.target.value as Kind})}>{kinds.map(k=><option key={k} value={k}>{k}</option>)}</select></label>
          <label>Session number<input type="number" min="1" step="1" value={doc.session??""} onChange={e=>patch({session:e.target.value?Number(e.target.value):null})}/></label>
          <label>Session part<input type="number" min="0" step="1" disabled={!doc.session} value={doc.sessionPart||""} placeholder="Regular session" onChange={e=>patch({sessionPart:Number(e.target.value)})}/></label>
          <label>Session title<input maxLength={200} disabled={!doc.session} value={doc.sessionTitle??""} onChange={e=>patch({sessionTitle:e.target.value||null})}/></label>
        </div>
        {doc.session && <p className="studio-meta">Preview · {formatSession(sessionOf(doc))}</p>}
        <label>Title<input required maxLength={200} value={doc.title} onChange={e=>patch({title:e.target.value})}/></label>
        <label>Player text<textarea rows={6} maxLength={100000} value={doc.body} onChange={e=>patch({body:e.target.value})}/></label>
        <label>Aliases, one per line<textarea rows={2} value={doc.aliases.join("\n")} onChange={e=>patch({aliases:e.target.value.split("\n")})}/></label>
        <label>Parent entry<select disabled={!!selected} value={doc.parentId??""} onChange={e=>patch({parentId:e.target.value||null})}>
          <option value="">Root entry</option>{options.filter(i=>!i.doc.parentId).map(i=><option key={i.id} value={i.id}>{i.doc.title}</option>)}
        </select></label>
        <label>Linked entries<select multiple value={doc.links} onChange={e=>patch({links:Array.from(e.target.selectedOptions,o=>o.value)})}>
          {options.map(i=><option key={i.id} value={i.id}>{i.doc.title}</option>)}
        </select></label>
        <AudienceFields value={doc.audience} onChange={a=>patch({audience:a})}/>
        <label className="check-label"><input type="checkbox" checked={doc.shareable} onChange={e=>patch({shareable:e.target.checked})}/>Allow players to share this observation</label>
        <label className="check-label"><input type="checkbox" checked={doc.published} onChange={e=>patch({published:e.target.checked})}/>Published</label>
        <label className="check-label"><input type="checkbox" checked={doc.archived} onChange={e=>patch({archived:e.target.checked})}/>Archived</label>
        <fieldset><legend>Private DM metadata</legend>
          <label>Source reference<input value={doc.citation} maxLength={2000} onChange={e=>patch({citation:e.target.value})}/></label>
          <label>DM notes<textarea rows={3} maxLength={10000} value={doc.note} onChange={e=>patch({note:e.target.value})}/></label>
        </fieldset>
        {review ? <div className="review-box" role="group" aria-label="Review entry">
          <h3>Review {doc.title}</h3><p>{doc.published&&!doc.archived?"Published":"Draft or archived"} · {audienceLabel(doc.audience)}</p>
          <p>{doc.published&&!doc.archived?"Saving can immediately update the named audience’s journal.":"Players will not see this entry."}</p>
          <button type="button" disabled={busy} onClick={()=>void save()}>Confirm save</button>{" "}
          <button type="button" onClick={()=>setReview(false)}>Cancel</button>
        </div> : <button disabled={busy||!catalog} type="submit">Review save</button>}
        {selected && <button type="button" disabled={busy} onClick={()=>{if(!dirty||window.confirm("Discard unsaved changes and reload?")) {
          void load().then(c=>{const fresh=c.items.find(i=>i.id===selected);if(fresh){setDoc(fresh.doc);setRevision(fresh.revision);setDirty(false);setReview(false);setError("");}}).catch(e=>setError(message(e)));
        }}}>Reload entry</button>}
      </form>
      {selected && <section className="asset-form"><h3>Private attachment</h3>
        <p>{item?.hasAsset?"Current attachment · "+item.assetAlt:"No attachment yet."} PNG, JPEG, WebP or PDF, up to 4 MiB.</p>
        <label>File<input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
        <label>Alternative text<input maxLength={500} value={alt} onChange={e=>setAlt(e.target.value)}/></label>
        <button disabled={busy||dirty||!file||!alt.trim()} onClick={()=>{if(window.confirm("Replace the private attachment for this entry?"))void upload();}}>Upload attachment</button>
        {dirty && <p>Save entry changes before uploading.</p>}
      </section>}
    </section>
  </div>;
}
function ImportStudio({onChanged}:{onChanged:()=>void}) {
  const [text,setText]=useState("");
  const [batches,setBatches]=useState<BatchReview[]|null>(null);
  const [reviewId,setReviewId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const load=useCallback(async()=>{setBatches(await api<BatchReview[]>("dm/imports"));},[]);
  useEffect(()=>{let live=true;api<BatchReview[]>("dm/imports").then(b=>{if(live)setBatches(b);})
    .catch(e=>{if(live)setError(message(e));});return ()=>{live=false;};},[]);
  const review=batches?.find(b=>b.id===reviewId);
  async function stage() {
    setBusy(true);setError("");setStatus("");
    try {
      const batch=parseImport(JSON.parse(text));
      const r=await api<BatchReview>("dm/imports/stage",{batch});
      await load();setReviewId(r.id);setStatus("Batch staged privately.");
    } catch(e){setError(message(e));} finally{setBusy(false);}
  }
  async function rollback(id:string,applicationId?:string) {
    setBusy(true);setError("");
    try {
      await api("dm/imports/rollback",{id,applicationId});await load();
      setStatus(applicationId?"Application rolled back.":"Batch rolled back.");onChanged();
    } catch(e){setError(message(e)+" Later edits must be resolved before rollback.");} finally{setBusy(false);}
  }
  return <section className="import-studio"><h2>Reviewed imports</h2>
    <p>Stage a JSON batch privately, review differences, then apply selected entries.</p>
    <p><a href="/examples/import-template.json" download>Download template</a> · <a href="/examples/copper-crossing.json" download>Download synthetic example</a></p>
    {error && <p role="alert" className="desk-error">{error}</p>}{status && <p role="status">{status}</p>}
    {review?<ImportReview key={review.id} batch={review} onRefresh={load} onClose={()=>setReviewId(null)} onChanged={onChanged}/>:<>
      <CampaignPack onChanged={onChanged} onRefresh={load}/>
      <label>Load JSON file<input type="file" accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f) {
        if(f.size>2_000_000){setError("Batch exceeds 2 MB.");return;}
        void f.text().then(setText).catch(err=>setError(message(err)));
      }}}/></label>
      <label>Batch JSON<textarea rows={8} value={text} onChange={e=>setText(e.target.value)} spellCheck={false}/></label>
      <button disabled={busy||!text.trim()} onClick={()=>void stage()}>Validate and stage</button>
      <section><h3>Batch history</h3>{!batches && !error && <p role="status">Loading batches…</p>}
        {batches?.length===0 && <p>No staged batches.</p>}
        <ul className="diff-list">{batches?.map(b=><li key={b.id}>
          <button onClick={()=>setReviewId(b.id)}>{b.diff[0]?.title??b.id} · {b.status?.replaceAll("_"," ")??"staged"}</button>
          {b.applications?.filter(a=>!a.rolledBack).map(a=><p key={a.id}>{a.keys.length} entries · {new Date(a.at).toLocaleDateString()}{" "}
            <button disabled={busy} onClick={()=>{if(window.confirm("Roll back this application?"))void rollback(b.id,a.id);}}>Roll back application</button></p>)}
          {b.applied && <button disabled={busy} onClick={()=>{if(window.confirm("Roll back all remaining changes from this batch?"))void rollback(b.id);}}>Roll back batch</button>}
        </li>)}</ul>
      </section>
    </>}
  </section>;
}
