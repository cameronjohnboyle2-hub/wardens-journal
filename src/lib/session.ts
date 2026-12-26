export type SessionInfo = {number:number; part:number; title:string|null};
export type SessionValue = number | SessionInfo | null;
type SessionFields = {session:number|null; sessionPart?:number; sessionTitle?:string|null};
export function parseSession(value:unknown):SessionInfo|null {
  if(value==null || value==="") return null;
  let number:unknown, part:unknown=0, title:unknown=null;
  if(typeof value==="number") {
    if(!Number.isSafeInteger(value)) throw Error('Use a string such as "7.1" or an object for a session part. Fractional JSON numbers are ambiguous.');
    number=value;
  } else if(typeof value==="string") {
    const match=/^(\d+)(?:\.(\d+))?$/.exec(value.trim());
    if(!match) throw Error("Use a session number or a label such as 7.1.");
    number=Number(match[1]); part=Number(match[2]??0);
  } else if(typeof value==="object" && !Array.isArray(value)) {
    const o=value as Record<string,unknown>;
    if(Object.keys(o).some(k=>!["number","part","title"].includes(k))) throw Error("Unknown session field.");
    number=o.number; part=o.part??0; title=o.title??null;
  } else throw Error("Invalid session.");
  if(!Number.isSafeInteger(number) || Number(number)<1 || Number(number)>2147483647 ||
    !Number.isSafeInteger(part) || Number(part)<0 || Number(part)>2147483647)
    throw Error("Session number must be positive and part must be a nonnegative integer.");
  if(title!==null && (typeof title!=="string" || title.length>200)) throw Error("Session title must be at most 200 characters.");
  return {number:Number(number),part:Number(part),title:typeof title==="string"?title.trim()||null:null};
}
export function sessionOf(entry:SessionFields):SessionInfo|null {
  return entry.session==null?null:{number:entry.session,part:entry.sessionPart??0,title:entry.sessionTitle??null};
}
export function formatSession(session:SessionInfo|null):string {
  if(!session) return "";
  return "Session "+session.number+(session.part?"."+session.part:"")+(session.title?" · "+session.title:"");
}
export function compareSessions(a:SessionInfo|null,b:SessionInfo|null):number {
  return (a?.number??0)-(b?.number??0) || (a?.part??0)-(b?.part??0);
}
export function canonicalSession(value:unknown):Exclude<SessionValue,null> {
  const s=parseSession(value);
  if(!s) throw Error("A session is required.");
  return s.part===0 && !s.title?s.number:s;
}
