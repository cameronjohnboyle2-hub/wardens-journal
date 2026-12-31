"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client";
import { campaignChoices, MAX_PACK_BYTES, parseCampaignPackText, type CampaignPack as Pack } from "@/lib/campaign-pack";
import type { BatchReview, ImportChoice, ImportPlan, ReviewDetail } from "@/lib/content";
import { characters, names } from "@/lib/journal";
import { formatSession, parseSession } from "@/lib/session";

type Preview={label:string;id:string;selection:ImportChoice[];plan:ImportPlan|null;requestId:string};
const errorText=(e:unknown)=>e instanceof Error?e.message:"The campaign pack could not be processed.";

export function CampaignPack({onChanged,onRefresh}:{onChanged:()=>void;onRefresh:()=>Promise<void>}) {
  const [pack,setPack]=useState<Pack|null>(null);
  const [filename,setFilename]=useState("");
  const [previews,setPreviews]=useState<Preview[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const locked=useRef(false);
  function begin() {
    if(locked.current)return false;
    locked.current=true;setBusy(true);return true;
  }
  function end() {locked.current=false;setBusy(false);}
  async function read(file:File|undefined) {
    if(!file || !begin())return;
    setPack(null);setPreviews(null);setError("");setStatus("");setFilename("");
    try {
      if(file.size>MAX_PACK_BYTES)throw Error("Campaign pack exceeds 2 MB.");
      const parsed=parseCampaignPackText(await file.text());
      setPack(parsed);setFilename(file.name);setStatus("File validated locally. Nothing has been staged or published.");
    } catch(e){setError(errorText(e));} finally{end();}
  }
  async function stage() {
    if(!pack || !begin())return;
    setPreviews(null);setError("");setStatus("");
    const next:Preview[]=[];
    try {
      for(const [index,session] of pack.sessions.entries()) {
        const label=formatSession(parseSession(session.batch.session));
        setStatus("Staging and reviewing "+label+" ("+(index+1)+" of "+pack.sessions.length+")…");
        const batch=await api<BatchReview>("dm/imports/stage",{batch:session.batch});
        const details=await api<ReviewDetail[]>("dm/imports/details",{id:batch.id});
        let selection:ImportChoice[];
        try {selection=campaignChoices(session,batch,details);}
        catch(e){throw Error(label+": "+errorText(e));}
        let plan:ImportPlan|null=null;
        if(selection.length) {
          plan=await api<ImportPlan>("dm/imports/plan",{id:batch.id,selection});
          if(plan.conflicts || plan.modified || plan.dependencies.length) {
            const missing=plan.dependencies.map(d=>d.missing).join(", ");
            throw Error(label+": "+(missing?"Missing dependencies: "+missing+".":"The review contains conflicts or changes to existing entries.")+" Resolve this batch in Imports.");
          }
          for(const character of characters) {
            const visible=new Set((plan.newlyVisible[character]??[]).map(row=>row.key));
            const expected=selection.filter(row=>row.audience?.to.includes(character));
            const hidden=expected.find(row=>!visible.has(row.key));
            if(hidden) {
              const parent=session.batch.entries.find(e=>e.sourceKey===hidden.key)?.parentKey;
              const title=session.batch.entries.find(e=>e.sourceKey===parent)?.title;
              throw Error(label+" needs a visibility change first. In Entries, check "+(title??"the parent entry")+" for "+names[character]+", then preview again.");
            }
            if(visible.size!==expected.length) throw Error(label+" would reveal extra entries. Review this batch separately.");
          }
        }
        next.push({label,id:batch.id,selection,plan,requestId:crypto.randomUUID()});
      }
      setPreviews(next);
      setStatus("Private review ready. Check the exact visibility below before confirming.");
    } catch(e){setError(errorText(e));setStatus("Staging stopped. Staged batches remain in batch history.");}
    finally {try {await onRefresh();} catch(e){setError(old=>old||errorText(e));} end();}
  }
  async function apply() {
    if(!previews || !begin())return;
    setError("");setStatus("");
    let completed=0;
    const total=previews.filter(p=>p.plan).length;
    try {
      for(const p of previews) {
        if(!p.plan)continue;
        setStatus("Applying "+p.label+"…");
        await api("dm/imports/apply",{id:p.id,selection:p.selection,confirmation:p.plan.token,requestId:p.requestId});
        completed++;
      }
      onChanged();
      setStatus("Applied "+completed+" of "+total+" batches with pending changes.");
    } catch(e) {
      setError(errorText(e)+" Some changes may have completed. Review batch history, then stage and preview again.");
      setStatus(completed+" of "+total+" applications confirmed.");
      onChanged();
    } finally {
      setPreviews(null);
      try {await onRefresh();} catch(e){setError(old=>old||errorText(e));}
      end();
    }
  }
  return <details className="review-box">
    <summary>Campaign pack import</summary>
    <p>Load one private JSON file containing up to 40 sessions and their audience guides. Staging stays private. Only confirmed new entries are published.</p>
    <label>Campaign pack JSON<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value="";void read(file);
    }}/></label>
    {pack && <>
      <p>{filename} · {pack.sessions.length} sessions</p>
      <details><summary>Included sessions</summary><ol>{pack.sessions.map(s=><li key={JSON.stringify(s.batch.session)}>
        {formatSession(parseSession(s.batch.session))} · {s.batch.entries.length} entries
      </li>)}</ol></details>
      <button type="button" disabled={busy} onClick={()=>void stage()}>Stage privately and preview</button>
    </>}
    {error && <p role="alert" className="desk-error">{error}</p>}
    {status && <p role="status">{status}</p>}
    {previews && <section aria-label="Campaign visibility review">
      <h3>Review campaign visibility</h3>
      <p>{previews.reduce((sum,p)=>sum+p.selection.length,0)} new entries. Expand each session to check individual titles.</p>
      <ul>{characters.map(c=><li key={c}>{names[c]} · {previews.reduce((sum,p)=>sum+(p.plan?.newlyVisible[c]?.length??0),0)} newly visible</li>)}</ul>
      {previews.map(p=><details key={p.id}>
        <summary>{p.label} · {p.selection.length} new</summary>
        {p.plan?<>
          <p>{p.selection.length} new entries selected for publication.</p>
          <h5>Newly visible entries</h5>
          {!characters.some(c=>p.plan?.newlyVisible[c]?.length)?<p>No new player visibility.</p>:
            <ul>{characters.filter(c=>p.plan?.newlyVisible[c]?.length).map(c=><li key={c}>
              <strong>{p.plan?.characterNames[c]??names[c]}</strong>
              <ul>{p.plan?.newlyVisible[c]?.map(entry=><li key={entry.key}>{entry.title}</li>)}</ul>
            </li>)}</ul>}
          {p.plan.parentChanges.length>0 && <p>Parent relationships included for {p.plan.parentChanges.length} entries.</p>}
        </>:<p>No new entries to apply. Previously applied and duplicate entries remain unchanged.</p>}
      </details>)}
      <p>Each session is applied separately. Review batch history if an application stops partway through.</p>
      <button type="button" disabled={busy||!previews.some(p=>p.plan)} onClick={()=>void apply()}>Confirm campaign import</button>{" "}
      <button type="button" disabled={busy} onClick={()=>{setPreviews(null);setStatus("Preview dismissed.");}}>Dismiss preview</button>
    </section>}
  </details>;
}
