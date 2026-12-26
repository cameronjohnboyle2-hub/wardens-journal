import { canonicalSession, parseSession, type SessionValue } from "./session";
import { characters, type Audience, type Kind } from "./journal";

export const kinds = ["thread","person","creature","place","faction","session","fact","memory","chapter","map","marker","handout"] as const;
export type ContentDocument = {
  parentId: string | null; kind: Kind; title: string; body: string; aliases: string[];
  session: number | null; sessionPart?:number; sessionTitle?:string|null; links: string[]; audience: Audience; published: boolean; archived: boolean;
  shareable: boolean; citation: string; note: string;
};
export type CatalogItem = {
  id: string; revision: number; sourceKey: string; doc: ContentDocument; hasAsset: boolean; assetAlt: string | null;
};
export type Catalog = { items: CatalogItem[]; operations: Record<string,string> };
export type ImportEntry = {
  sourceKey: string; parentKey: string | null; kind: Kind; title: string; body: string;
  aliases: string[]; linkKeys: string[]; citation: string; note: string; shareable: boolean;
};
export type ImportBatch = { version: 1; session: Exclude<SessionValue,null>; entries: ImportEntry[] };
export type BatchReview = {
  id: string; session?:SessionValue; applied: boolean; rolledBack: boolean; restageRequired?: boolean;
  status?: "staged"|"partially_applied"|"completed"|"partially_rolled_back"|"rolled_back";
  applications?: {id:string; keys:string[]; at:string; rolledBack:boolean}[];
  diff: { key: string; title: string; id: string | null; revision: number | null;
    kind?: Kind; stale?: boolean; status: "pending"|"addition"|"modification"|"duplicate"|"conflict"|"skipped"|"applied"|"rolled_back" }[];
};
export type ImportChoice = {key:string; publish?:boolean; audience?:Audience; allowBroaden?:boolean};
export const blankDocument = (): ContentDocument => ({
  parentId:null, kind:"thread", title:"", body:"", aliases:[], session:null, links:[],
  audience:{scope:"dm",to:[]}, published:false, archived:false, shareable:false, citation:"", note:"",
});
const keyPattern = /^[a-z0-9][a-z0-9._:-]{0,119}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function object(v: unknown, label: string): Record<string,unknown> {
  if(!v || typeof v!=="object" || Array.isArray(v)) throw Error(label+" must be an object.");
  return v as Record<string,unknown>;
}
function fields(o:Record<string,unknown>, allowed:string[], label:string) {
  const extra=Object.keys(o).find(k=>!allowed.includes(k));
  if(extra) throw Error(label+" has an unknown field: "+extra);
}
function text(v:unknown,label:string,max:number,required=false):string {
  if(v===undefined || v===null) { if(!required)return ""; throw Error(label+" is required."); }
  if(typeof v!=="string" || v.length>max || (required && !v.trim())) throw Error(label+" must be text of at most "+max+" characters.");
  return v.trim();
}
function strings(v:unknown,label:string,max:number,size:number):string[] {
  if(v===undefined) return [];
  if(!Array.isArray(v) || v.length>max) throw Error(label+" must be a list of at most "+max+" values.");
  const a=v.map(x=>text(x,label,size,true));
  if(new Set(a).size!==a.length) throw Error(label+" contains duplicates.");
  return a;
}
function kind(v:unknown):Kind {
  if(typeof v!=="string" || !(kinds as readonly string[]).includes(v)) throw Error("Choose a supported kind.");
  return v as Kind;
}
function bool(v:unknown,label:string):boolean {
  if(v===undefined) return false;
  if(typeof v!=="boolean") throw Error(label+" must be true or false.");
  return v;
}
export function parseDocument(value:unknown):ContentDocument {
  const o=object(value,"Entry");
  fields(o,["parentId","kind","title","body","aliases","session","sessionPart","sessionTitle","links","audience","published","archived","shareable","citation","note"],"Entry");
  const parentId=o.parentId==null?null:text(o.parentId,"Parent",36,true);
  const links=strings(o.links,"Links",100,36);
  if((parentId && !uuidPattern.test(parentId)) || links.some(x=>!uuidPattern.test(x))) throw Error("Invalid entry reference.");
  const a=object(o.audience??{scope:"dm",to:[]},"Audience");
  fields(a,["scope","to"],"Audience");
  const to=strings(a.to,"Recipients",4,30);
  if(!["dm","selected","party"].includes(String(a.scope)) ||
    to.some(c=>!(characters as readonly string[]).includes(c)) || (a.scope==="selected")!==(to.length>0))
    throw Error("Choose a valid audience and recipients.");
  const session=parseSession(o.session);
  if((o.sessionPart!==undefined || o.sessionTitle!==undefined) && session) {
    const extra=parseSession({number:session.number,part:o.sessionPart??session.part,title:o.sessionTitle??session.title});
    if(extra) Object.assign(session,extra);
  }
  const k=kind(o.kind), shareable=bool(o.shareable,"Shareable");
  if(shareable && (k!=="fact" || !parentId)) throw Error("Only child observations can be shared.");
  return {parentId,kind:k,title:text(o.title,"Title",200,true),body:text(o.body,"Body",100000),
    aliases:strings(o.aliases,"Aliases",30,200),session:session?.number??null,sessionPart:session?.part??0,sessionTitle:session?.title??null,links,
    audience:{scope:a.scope as Audience["scope"],to:to as Audience["to"]},published:bool(o.published,"Published"),
    archived:bool(o.archived,"Archived"),shareable,citation:text(o.citation,"Citation",2000),note:text(o.note,"DM note",10000)};
}
export function parseImport(value:unknown):ImportBatch {
  const o=object(value,"Batch"); fields(o,["version","session","entries"],"Batch");
  if(o.version!==1) throw Error("Use version 1.");
  const session=canonicalSession(o.session);
  if(!Array.isArray(o.entries) || !o.entries.length || o.entries.length>200) throw Error("Include 1–200 entries.");
  const entries=o.entries.map((v,index):ImportEntry=>{
    try {
      const e=object(v,"Entry"); fields(e,["sourceKey","parentKey","kind","title","body","aliases","linkKeys","citation","note","shareable"],"Entry");
      const sourceKey=text(e.sourceKey,"Source key",120,true);
      const parentKey=e.parentKey==null?null:text(e.parentKey,"Parent key",120,true);
      const linkKeys=strings(e.linkKeys,"Link keys",100,120).sort();
      if([sourceKey,...(parentKey?[parentKey]:[]),...linkKeys].some(k=>!keyPattern.test(k)) ||
        parentKey===sourceKey || linkKeys.includes(sourceKey)) throw Error("Invalid or self-referencing source key.");
      const k=kind(e.kind), shareable=bool(e.shareable,"Shareable");
      if(shareable && (k!=="fact" || !parentKey)) throw Error("Only child observations can be shared.");
      return {sourceKey,parentKey,kind:k,title:text(e.title,"Title",200,true),body:text(e.body,"Body",100000),
        aliases:strings(e.aliases,"Aliases",30,200),linkKeys,citation:text(e.citation,"Citation",2000),
        note:text(e.note,"DM note",10000),shareable};
    } catch(e) {throw Error("Entry "+(index+1)+": "+(e instanceof Error?e.message:"Invalid entry."));}
  });
  const keys=new Set(entries.map(e=>e.sourceKey));
  if(keys.size!==entries.length) throw Error("Source keys must be unique within a batch.");
  for(const e of entries) if(e.parentKey && entries.find(p=>p.sourceKey===e.parentKey)?.parentKey)
    throw Error("Only one level of child entries is supported: "+e.sourceKey);
  return {version:1,session,entries:entries.sort((a,b)=>a.sourceKey.localeCompare(b.sourceKey))};
}

export type ReviewDocument = {
  sourceKey:string; parentKey:string|null; kind:Kind; title:string; body:string; aliases:string[]; linkKeys:string[];
  session:SessionValue; audience:Audience; published:boolean; archived:boolean; shareable:boolean; citation:string; note:string;
};
export type ReviewDetail = {key:string; current:ReviewDocument|null; proposed:ReviewDocument; revision:number|null; dependencies:string[]};
export type ImportPlan = {
  new:number; modified:number; published:number; drafts:number; conflicts:number; token:string;
  newlyVisible:Partial<Record<import("./journal").Character,{key:string;title:string}[]>>;
  characterNames:Record<import("./journal").Character,string>;
  dependencies:{key:string;missing:string}[]; parentChanges:{key:string;parent:string}[];
};
