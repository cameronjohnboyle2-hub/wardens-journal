import type { BatchReview, ImportChoice, ReviewDetail } from "./content";
import { characters, type Character } from "./journal";
import { compareSessions, parseSession, type SessionValue } from "./session";

export type AudienceGuide = { version: 1; session: Exclude<SessionValue,null>; audiences: Record<string,Character[]> };

function record(value:unknown): value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value);
}

/** Validate the entire guide before using any of its suggestions. */
export function parseAudienceGuide(value:unknown, session:SessionValue|undefined, keys:ReadonlySet<string>):AudienceGuide {
  if(!record(value) || Object.keys(value).some(k=>!["version","session","audiences"].includes(k)) ||
    value.version!==1 || !record(value.audiences)) throw Error("Use a version 1 audience guide with session and audiences.");
  const expected=parseSession(session);
  const actual=parseSession(value.session);
  if(!expected || !actual || compareSessions(expected,actual)!==0) throw Error("The guide must match the staged session.");
  const audiences:Record<string,Character[]> = Object.create(null);
  for(const [key,recipients] of Object.entries(value.audiences)) {
    if(!keys.has(key)) throw Error("Unknown source key: "+key);
    if(!Array.isArray(recipients) || !recipients.length || recipients.length>characters.length ||
      recipients.some(c=>typeof c!=="string" || !(characters as readonly string[]).includes(c)) ||
      new Set(recipients).size!==recipients.length) throw Error("Use unique, exact character slugs for "+key+".");
    audiences[key]=recipients as Character[];
  }
  if(!Object.keys(audiences).length) throw Error("The guide must contain at least one audience.");
  return {version:1,session:value.session as Exclude<SessionValue,null>,audiences};
}

export function isPendingNew(row:BatchReview["diff"][number], detail:ReviewDetail|undefined):boolean {
  return row.status==="pending" && row.id===null && !!detail && detail.current===null;
}

/** Apply an explicit bulk action only to new pending entries. */
export function bulkNewChoices(
  rows:BatchReview["diff"], details:ReadonlyMap<string,ReviewDetail>, choices:Record<string,ImportChoice>,
  guide?:AudienceGuide
):Record<string,ImportChoice> {
  const next={...choices};
  for(const row of rows) {
    if(!isPendingNew(row,details.get(row.key))) continue;
    const to=guide?.audiences[row.key];
    if(guide && !to) continue;
    next[row.key]=to ? {key:row.key,publish:true,audience:{scope:"selected",to:[...to]}} :
      {key:row.key,publish:false,audience:{scope:"dm",to:[]}};
  }
  return next;
}

/** Add missing new dependencies without changing any explicit choices. */
export function withDraftDependencies(
  choices:Record<string,ImportChoice>, rows:BatchReview["diff"], details:ReadonlyMap<string,ReviewDetail>
):Record<string,ImportChoice> {
  const next={...choices};
  const rowMap=new Map(rows.map(r=>[r.key,r]));
  const visited=new Set<string>();
  function visit(key:string) {
    if(visited.has(key)) return;
    visited.add(key);
    for(const dep of details.get(key)?.dependencies??[]) {
      const row=rowMap.get(dep);
      if(!row || !isPendingNew(row,details.get(dep))) continue;
      if(!next[dep]) next[dep]={key:dep,publish:false,audience:{scope:"dm",to:[]}};
      visit(dep);
    }
  }
  for(const key of Object.keys(choices)) visit(key);
  return next;
}
