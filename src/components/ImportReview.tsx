"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "@/lib/client";
import { characters, names, type Audience } from "@/lib/journal";
import type { BatchReview, ImportChoice, ImportPlan, ReviewDetail } from "@/lib/content";
import { formatSession, parseSession } from "@/lib/session";
import { ImportDiff } from "./ImportDiff";

const statuses=["pending","duplicate","conflict","applied","skipped","rolled_back"] as const;
const errorText=(e:unknown)=>e instanceof Error?e.message:"The request failed.";
export function ImportReview({batch,onRefresh,onClose,onChanged}:{batch:BatchReview;onRefresh:()=>Promise<void>;onClose:()=>void;onChanged:()=>void}) {
  const [details,setDetails]=useState<ReviewDetail[]|null>(null);
  const [active,setActive]=useState<string|null>(batch.diff[0]?.key??null);
  const [mobileDetail,setMobileDetail]=useState(false);
  const [filter,setFilter]=useState("all");
  const [search,setSearch]=useState("");
  const [choices,setChoices]=useState<Record<string,ImportChoice>>({});
  const [plan,setPlan]=useState<ImportPlan|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const request=useRef<{signature:string;id:string}|null>(null);
  const listRef=useRef<HTMLDivElement>(null);
  const load=useCallback(async()=>setDetails(await api<ReviewDetail[]>("dm/imports/details",{id:batch.id})),[batch.id]);
  useEffect(()=>{let live=true;api<ReviewDetail[]>("dm/imports/details",{id:batch.id}).then(d=>{if(live)setDetails(d);})
    .catch(e=>{if(live)setError(errorText(e));});return ()=>{live=false;};},[batch.id]);
  const byKey=useMemo(()=>new Map((details??[]).map(d=>[d.key,d])),[details]);
  const selected=useMemo(()=>Object.values(choices).sort((a,b)=>a.key.localeCompare(b.key)),[choices]);
  const signature=JSON.stringify(selected);
  const current=batch.diff.find(d=>d.key===active);
  const detail=active?byKey.get(active):undefined;
  const choice=active?choices[active]:undefined;
  const visible=batch.diff.filter(d=>(filter==="all"||d.status===filter) &&
    (d.title+" "+d.key+" "+d.kind).toLowerCase().includes(search.toLowerCase()));
  const applied=batch.diff.filter(d=>d.status==="applied").length;
  const pending=batch.diff.filter(d=>d.status==="pending").length;
  const conflicts=batch.diff.filter(d=>d.status==="conflict").length;
  function update(key:string,value:ImportChoice|null) {
    setChoices(old=>{const next={...old};if(value)next[key]=value;else delete next[key];return next;});
    setPlan(null);request.current=null;setError("");
  }
  function toggle(key:string,checked:boolean) {update(key,checked?{key}:null);}
  function open(key:string) {setActive(key);setMobileDetail(true);setError("");}
  async function decide(key:string,decision:"keep"|"refresh") {
    setBusy(true);setError("");setPlan(null);
    try {
      await api("dm/imports/compare",{id:batch.id,key,decision});
      update(key,null);await onRefresh();await load();
      setNotice(decision==="keep"?"Current entry kept.":"Proposal refreshed. Review the new comparison before applying.");
    } catch(e){setError(errorText(e));} finally{setBusy(false);}
  }
  function includeDependencies(required:string[]=detail?.dependencies??[]) {
    const next={...choices};
    const visited=new Set<string>();
    function include(key:string) {
      if(visited.has(key))return;
      visited.add(key);
      const row=batch.diff.find(d=>d.key===key);
      if(!row || row.status!=="pending")return;
      if(!next[key]) next[key]={key};
      for(const dep of byKey.get(key)?.dependencies??[]) include(dep);
    }
    for(const dep of required) include(dep);
    setChoices(next);setPlan(null);request.current=null;
    setNotice("Available dependencies selected as private drafts unless already published.");
  }
  async function reviewSelection() {
    setBusy(true);setError("");setPlan(null);
    try {setPlan(await api<ImportPlan>("dm/imports/plan",{id:batch.id,selection:selected}));}
    catch(e){setError(errorText(e));} finally{setBusy(false);}
  }
  async function applySelection() {
    if(!plan || plan.conflicts || plan.dependencies.length)return;
    setBusy(true);setError("");
    const fingerprint=signature+plan.token;
    if(request.current?.signature!==fingerprint) request.current={signature:fingerprint,id:crypto.randomUUID()};
    try {
      await api("dm/imports/apply",{id:batch.id,requestId:request.current.id,selection:selected,confirmation:plan.token});
      setChoices({});setPlan(null);request.current=null;setNotice("Selected entries applied.");
      await onRefresh();await load();onChanged();
    } catch(e) {
      setError(errorText(e));
      if(e instanceof ApiError && e.status===409) {setPlan(null);await onRefresh();await load();}
    } finally{setBusy(false);}
  }
  async function restage() {
    setBusy(true);setError("");
    try {await api("dm/imports/restage",{id:batch.id});await onRefresh();await load();setNotice("Batch restaged. Review each entry again.");}
    catch(e){setError(errorText(e));} finally{setBusy(false);}
  }
  const proposal=detail?{...detail.proposed,...(choice?.publish===undefined?{}:{published:choice.publish}),
    ...(choice?.audience?{audience:choice.audience}:{})}:null;
  function patchChoice(patch:Partial<ImportChoice>) {
    if(!active)return;
    update(active,{...(choice??{key:active}),...patch});
  }
  const audience=proposal?.audience??{scope:"dm",to:[]} as Audience;
  return <section className="import-workspace" aria-label="Import review">
    <header className="import-header"><div><p className="eyebrow">Campaign import</p><h2>Review differences</h2><p>{batch.diff[0]?.title??"Untitled batch"}</p>
      <p>{batch.session?formatSession(parseSession(batch.session)):"Unnumbered batch"} · {batch.status?.replaceAll("_"," ")??"staged"}</p>
      <p role="status">{applied} of {batch.diff.length} applied · {pending} pending · {conflicts} conflicts</p></div>
      <button type="button" onClick={onClose}>Close batch</button>
    </header>
    {error && <p role="alert" className="desk-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {batch.restageRequired && <button disabled={busy} onClick={()=>void restage()}>Restage for review</button>}
    <div className={"import-columns"+(mobileDetail?" show-detail":"")}>
      <aside className="import-list" aria-label="Batch entries">
        <label>Search entries<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>Status<select aria-label="Status" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="all">All statuses</option>{statuses.map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}
        </select></label>
        <div className="import-list-scroll" ref={listRef}><ul>{visible.map(row=><li key={row.key} className={active===row.key?"active":""}>
          <label className="import-check"><input type="checkbox" aria-label={"Select "+row.title} checked={!!choices[row.key]}
            disabled={row.status!=="pending"||busy} onChange={e=>toggle(row.key,e.target.checked)}/></label>
          <button type="button" aria-current={active===row.key?"true":undefined} onClick={()=>open(row.key)}>
            <strong>{row.title}</strong><small>{row.kind} · <span className="status-badge">{row.status.replace("_"," ")}</span></small>
          </button>
        </li>)}</ul>{!visible.length && <p>No entries match this filter.</p>}</div>
      </aside>
      <section className="import-detail">
        <button className="import-back" type="button" onClick={()=>setMobileDetail(false)}>Back to entries</button>
        {!active && <p>Select an entry to compare its versions.</p>}
        {active && !details && <p role="status">Loading comparison…</p>}
        {detail && proposal && current && <>
          <h3>{proposal.title}</h3>
          <p>{current.status.replace("_"," ")} · {detail.current?"Existing entry":"New entry"}</p>
          {detail.current?.published && <p className="import-warning">This change affects published content. Review its audience carefully.</p>}
          {current.status==="conflict" && <div className="import-warning">
            <p>This entry has changed since this import was reviewed.</p>
            <button onClick={()=>document.getElementById("import-comparison")?.focus()}>Compare changes</button>{" "}
            <button disabled={busy} onClick={()=>void decide(active!,"keep")}>Keep current entry</button>{" "}
            <button disabled={busy} onClick={()=>void decide(active!,"refresh")}>Refresh proposal against current version</button>
          </div>}
          {detail.dependencies.length>0 && <div className="import-warning"><p>Missing dependencies · {detail.dependencies.join(", ")}</p>
            <button disabled={busy} onClick={()=>includeDependencies()}>Include dependencies</button></div>}
          {current.status==="pending" && <fieldset className="import-audience" disabled={busy}>
            <legend>Publication and audience</legend>
            <label className="check-label"><input type="checkbox" checked={proposal.published}
              onChange={e=>patchChoice({publish:e.target.checked,...(!e.target.checked?{audience:{scope:"dm",to:[]}}:{})})}/> Publish entry</label>
            <label>Audience<select aria-label="Audience" value={audience.scope} disabled={!proposal.published}
              onChange={e=>patchChoice({audience:{scope:e.target.value as Audience["scope"],to:[]},allowBroaden:false})}>
              <option value="dm">DM only</option><option value="selected">Selected characters</option><option value="party">Entire party</option>
            </select></label>
            {audience.scope==="selected" && <div className="recipient-grid">{characters.map(c=><label className="check-label" key={c}>
              <input type="checkbox" checked={audience.to.includes(c)} onChange={e=>patchChoice({allowBroaden:false,
                audience:{scope:"selected",to:e.target.checked?[...audience.to,c]:audience.to.filter(x=>x!==c)}})}/>{names[c]}</label>)}</div>}
            {detail.current && proposal.published && <label className="check-label"><input type="checkbox"
              checked={!!choice?.allowBroaden} onChange={e=>patchChoice({allowBroaden:e.target.checked})}/>
              Allow broader visibility if this audience expands</label>}
            <p>Existing audiences are preserved until you change them.</p>
          </fieldset>}
          <div id="import-comparison" tabIndex={-1}><ImportDiff key={active+":"+detail.revision} current={detail.current} proposed={proposal}/></div>
        </>}
      </section>
    </div>
    <footer className="import-confirm">
      <button disabled={busy||!selected.length} onClick={()=>void reviewSelection()}>Review import</button>
      {plan && <section aria-label="Final import confirmation"><h3>Confirm selected changes</h3>
        <p>{plan.new} new · {plan.modified} modified · {plan.published} published · {plan.drafts} private drafts · {plan.conflicts} conflicts</p>
        <h4>Newly visible entries</h4>
        {Object.keys(plan.newlyVisible).length===0?<p>No new player visibility.</p>:
          <ul>{characters.filter(c=>plan.newlyVisible[c]?.length).map(c=><li key={c}>
            {plan.characterNames[c]??names[c]} · {plan.newlyVisible[c]?.map(e=>e.title).join(", ")}</li>)}</ul>}
        {plan.parentChanges.length>0 && <p>Parent changes · {plan.parentChanges.map(p=>p.key+" → "+p.parent).join(", ")}</p>}
        {plan.dependencies.length>0 && <div className="import-warning"><p>Missing dependencies</p>
          <ul>{plan.dependencies.map(d=><li key={d.key+d.missing}>{d.key} requires {d.missing}</li>)}</ul>
          <button onClick={()=>includeDependencies(plan.dependencies.map(d=>d.missing))}>Include dependencies</button></div>}
        {plan.conflicts>0 && <p className="import-warning">Resolve conflicting entries before applying.</p>}
        <button disabled={busy||!!plan.conflicts||!!plan.dependencies.length} onClick={()=>void applySelection()}>Confirm import</button>{" "}
        <button onClick={()=>setPlan(null)}>Cancel</button>
      </section>}
    </footer>
  </section>;
}
