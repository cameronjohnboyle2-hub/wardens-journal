import { parseImport, type BatchReview, type ImportBatch, type ImportChoice, type ReviewDetail } from "./content";
import { isPendingNew, parseAudienceGuide, type AudienceGuide } from "./import-audiences";
import { compareSessions, parseSession } from "./session";

export const MAX_PACK_BYTES=2_000_000;
export type CampaignSession={batch:ImportBatch;guide:AudienceGuide};
export type CampaignPack={version:1;sessions:CampaignSession[]};

function record(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value);
}

export function parseCampaignPack(value:unknown):CampaignPack {
  if(!record(value) || Object.keys(value).some(k=>!["version","sessions"].includes(k)) ||
    value.version!==1 || !Array.isArray(value.sessions) || !value.sessions.length || value.sessions.length>40)
    throw Error("Use a version 1 campaign pack with 1–40 sessions.");
  const keys=new Set<string>();
  const sessions=new Set<string>();
  const result=value.sessions.map((s,index):CampaignSession=>{
    try {
      if(!record(s) || Object.keys(s).some(k=>!["batch","guide"].includes(k))) throw Error("Include a batch and guide.");
      const batch=parseImport(s.batch);
      const session=parseSession(batch.session)!;
      const identity=session.number+"."+session.part;
      if(sessions.has(identity)) throw Error("Duplicate session "+identity+".");
      sessions.add(identity);
      const batchKeys=new Set(batch.entries.map(e=>e.sourceKey));
      const guide=parseAudienceGuide(s.guide,batch.session,batchKeys);
      for(const key of batchKeys) {
        if(keys.has(key)) throw Error("Source key appears in multiple sessions: "+key);
        keys.add(key);
      }
      return {batch,guide};
    } catch(e) {
      throw Error("Session item "+(index+1)+": "+(e instanceof Error?e.message:"Invalid session."));
    }
  });
  result.sort((a,b)=>compareSessions(parseSession(a.batch.session),parseSession(b.batch.session)));
  return {version:1,sessions:result};
}

export function parseCampaignPackText(text:string):CampaignPack {
  if(new TextEncoder().encode(text).byteLength>MAX_PACK_BYTES) throw Error("Campaign pack exceeds 2 MB.");
  return parseCampaignPack(JSON.parse(text));
}

/** Only new, still-pending entries may receive a suggested audience. */
export function campaignChoices(session:CampaignSession, review:BatchReview, details:ReviewDetail[]):ImportChoice[] {
  if(review.restageRequired) throw Error("This batch needs manual restaging.");
  const byKey=new Map(details.map(d=>[d.key,d]));
  const expected=new Set(session.batch.entries.map(e=>e.sourceKey));
  if(review.diff.length!==expected.size || new Set(review.diff.map(d=>d.key)).size!==expected.size ||
    review.diff.some(d=>!expected.has(d.key)) || details.length!==expected.size || byKey.size!==expected.size ||
    details.some(d=>!expected.has(d.key))) throw Error("The staged batch does not match the pack.");
  const choices:ImportChoice[]=[];
  for(const row of review.diff) {
    if(row.status==="applied" || row.status==="duplicate") continue;
    if(row.status!=="pending" || row.stale) throw Error("Resolve the conflict or previous review for "+row.title+" in Imports.");
    if(!isPendingNew(row,byKey.get(row.key)))
      throw Error("Review the change to the existing entry "+row.title+" in Imports.");
    const to=session.guide.audiences[row.key];
    if(!to?.length) throw Error("Missing audience for "+row.title+". Review it in Imports or update the guide.");
    choices.push({key:row.key,publish:true,audience:{scope:"selected",to:[...to]}});
  }
  return choices.sort((a,b)=>a.key.localeCompare(b.key));
}
