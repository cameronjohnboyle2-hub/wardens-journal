import "server-only";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseDocument, parseImport } from "@/lib/content";
import { JournalError } from "@/server/repository";
import { admin, rpc } from "./service";

const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function validated<T>(parse:(v:unknown)=>T,value:unknown):T {
  try {return parse(value);} catch(e) {throw new JournalError(400,e instanceof Error?e.message:"Invalid content.");}
}
export async function stageImport(client:SupabaseClient, value:unknown) {
  const batch=validated(parseImport,value);
  const payload={version:batch.version,session:batch.session,entries:batch.entries.map(doc=>({doc,digest:digest({session:batch.session,doc})}))};
  return rpc(client,"journal_stage",{payload,digest:digest(payload)});
}
export function validatedDocument(value:unknown) {return validated(parseDocument,value);}
export async function uploadAsset(req:NextRequest,client:SupabaseClient,id:string,revision:number) {
  const length=Number(req.headers.get("content-length"));
  if(!Number.isSafeInteger(length) || length<=0 || length>10*1024*1024+65536)
    throw new JournalError(413,"Attachment exceeds the 10 MB limit.");
  const form=await req.formData();
  const file=form.get("file"), alt=form.get("alt");
  if(!(file instanceof File) || file.size>10*1024*1024 || typeof alt!=="string" || !alt.trim() || alt.length>500)
    throw new JournalError(400,"Choose a file and descriptive alternative text.");
  let bytes=Buffer.from(await file.arrayBuffer());
  const mime=file.type;
  if(["image/png","image/jpeg","image/webp"].includes(mime)) {
    try {
      const image=sharp(bytes,{limitInputPixels:25_000_000,failOn:"error"});
      const meta=await image.metadata();
      const format=({"image/png":"png","image/jpeg":"jpeg","image/webp":"webp"} as Record<string,string>)[mime];
      if(meta.format!==format || (meta.pages??1)>1) throw Error();
      bytes=await image.rotate().toFormat(format as "png"|"jpeg"|"webp").toBuffer();
    } catch {throw new JournalError(400,"Invalid or oversized image.");}
  } else if(mime==="application/pdf") {
    if(!bytes.subarray(0,5).equals(Buffer.from("%PDF-")) ||
      /\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction|AA)\b/i.test(bytes.toString("latin1")))
      throw new JournalError(400,"Use a reviewed PDF without active content.");
  } else throw new JournalError(400,"Use PNG, JPEG, WebP or PDF.");
  if(bytes.length>10*1024*1024) throw new JournalError(413,"Processed image exceeds 10 MB.");
  const key=id+"/"+randomUUID(), storage=admin().storage.from("journal-private");
  const {error}=await storage.upload(key,bytes,{contentType:mime,upsert:false,cacheControl:"0"});
  if(error) throw new JournalError(503,"Attachment upload failed.");
  try {await rpc(client,"journal_asset",{req:randomUUID(),item:id,expected:revision,object_key:key,mime,alt:alt.trim()});}
  catch(e) {await storage.remove([key]); throw e;}
}
