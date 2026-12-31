"use client";
import { useState } from "react";
import type { ReviewDocument } from "@/lib/content";
import { formatSession, parseSession } from "@/lib/session";
import { names } from "@/lib/journal";

type Field = [keyof ReviewDocument,string];
const publicFields:Field[]=[["title","Title"],["body","Body"],["kind","Entry type"],["aliases","Aliases"],
  ["linkKeys","Links"],["parentKey","Parent"],["session","Session"],["shareable","Player sharing"],
  ["published","Publication"],["archived","Archived"],["audience","Audience"]];
const privateFields:Field[]=[["note","DM notes"],["citation","Citations"]];
function display(key:keyof ReviewDocument,value:ReviewDocument[keyof ReviewDocument]):string {
  if(key==="session") return formatSession(parseSession(value))||"None";
  if(key==="audience" && value && typeof value==="object" && "scope" in value) {
    return value.scope==="dm"?"DM only":value.scope==="party"?"Entire party":value.to.map(c=>names[c]).join(", ")||"No characters";
  }
  if(Array.isArray(value)) return value.length?value.join("\n"):"None";
  if(typeof value==="boolean") return value?"Yes":"No";
  return value==null||value===""?"None":String(value);
}
export function ImportDiff({current,proposed}:{current:ReviewDocument|null;proposed:ReviewDocument}) {
  const [showUnchanged,setShowUnchanged]=useState(false);
  function group(fields:Field[]) {
    const changed=fields.filter(([key])=>current?display(key,current[key])!==display(key,proposed[key]):
      !["None","No"].includes(display(key,proposed[key])) || key==="published" || key==="shareable");
    const unchanged=fields.filter(([key])=>current && display(key,current[key])===display(key,proposed[key]));
    return <>
      {changed.map(([key,label])=><section className="import-field" key={key}><h4>{label}</h4>
        <div className={"import-values"+(current?"":" single")}>
          {current && <div className="diff-old"><strong>Current · Removed</strong><p>{display(key,current[key])}</p></div>}
          <div className="diff-new"><strong>Proposed · Added</strong><p>{display(key,proposed[key])}</p></div>
        </div></section>)}
      {current && unchanged.length>0 && <div className="unchanged-fields">
        <button type="button" aria-expanded={showUnchanged} onClick={()=>setShowUnchanged(!showUnchanged)}>
          {showUnchanged?"Hide":"Show"} unchanged fields ({unchanged.length})
        </button>
        {showUnchanged && unchanged.map(([key,label])=><p key={key}><strong>{label}</strong> · {display(key,proposed[key])}</p>)}
      </div>}
    </>;
  }
  return <div className="import-diff">
    <h3>Player-facing content</h3>{group(publicFields)}
    <section className="dm-only-diff"><h3>DM-only material</h3>{group(privateFields)}</section>
  </div>;
}
