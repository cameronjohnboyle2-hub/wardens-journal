import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hash, verify } from "@node-rs/argon2";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { JournalError } from "@/server/repository";

export function configured() {
  return ["NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY","SUPABASE_SERVICE_ROLE_KEY",
    "JOURNAL_PIN_PEPPER","JOURNAL_NETWORK_SECRET","JOURNAL_VERIFICATION_SECRET","JOURNAL_ORIGIN"]
    .every(k=>!!process.env[k]);
}
function env(key: string) {
  const value=process.env[key];
  if (!value) throw new JournalError(503,"Journal service unavailable.");
  return value;
}
export function serverClient(req: NextRequest) {
  const cookies = new Map(req.cookies.getAll().map(c=>[c.name,c.value]));
  const updates: {name:string;value:string;options:CookieOptions}[]=[];
  const client=createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"),env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),{
    cookies:{
      getAll:()=>[...cookies].map(([name,value])=>({name,value})),
      setAll: values=>{ for(const c of values) { cookies.set(c.name,c.value); updates.push(c); } },
    },
  });
  return {client, apply:(res:NextResponse)=>{ for(const c of updates) res.cookies.set(c.name,c.value,c.options); return res; }};
}
export function admin() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"),env("SUPABASE_SERVICE_ROLE_KEY"),{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  });
}
export async function rpc<T>(client: SupabaseClient, name:string, args?:Record<string,unknown>): Promise<T> {
  const {data,error}=await client.rpc(name,args);
  if(error) {
    if(error.code==="P0001" && error.message==="Throttled") throw new JournalError(429,"Too many attempts. Try again later.");
    if(error.code==="42501" || error.code==="PGRST301") throw new JournalError(401,"Sign in again.");
    if(error.code==="P0002" || error.code==="22P02") throw new JournalError(404,"This entry is unavailable.");
    if(error.code==="40001" || error.code==="23505") throw new JournalError(409,"This entry has changed.");
    if(error.code==="22023" || error.code==="23514") throw new JournalError(400,"Invalid request.");
    throw new JournalError(503,"Journal service unavailable.");
  }
  return data as T;
}
export async function user(client: SupabaseClient) {
  const {data,error}=await client.auth.getUser();
  if(error) {
    // Missing or invalid sessions are unauthenticated. Transport failures must fail closed.
    if(error.name==="AuthSessionMissingError" || error.status===401 || error.status===403) return null;
    throw new JournalError(503,"Authentication service unavailable.");
  }
  return data.user;
}
export function checkOrigin(req:NextRequest) {
  if (req.headers.get("origin")!==env("JOURNAL_ORIGIN") || req.headers.get("sec-fetch-site")==="cross-site")
    throw new JournalError(403,"Same-origin request required.");
}
function mac(value:string,key:string) { return createHmac("sha256",env(key)).update(value).digest("hex"); }
export function networkBucket(req:NextRequest) {
  // The deployment proxy must overwrite X-Forwarded-For. Loopback is used locally.
  const address=req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return mac(address,"JOURNAL_NETWORK_SECRET");
}
function pinValue(pin:string) { return mac(pin,"JOURNAL_PIN_PEPPER"); }
export function validPin(pin:unknown): pin is string { return typeof pin==="string" && /^\d{6}$/.test(pin); }
export async function hashPin(pin:string) {
  return hash(pinValue(pin),{memoryCost:19456,timeCost:2,parallelism:1});
}
export async function verifyPin(encoded:string,pin:string) {
  try { return await verify(encoded,pinValue(pin)); } catch { return false; }
}
export function verificationCookie(uid:string) {
  const value=uid+"."+Date.now();
  return value+"."+mac(value,"JOURNAL_VERIFICATION_SECRET");
}
export function recentlyVerified(cookie:string|undefined,uid:string) {
  if(!cookie) return false;
  const [id,stamp,signature,...rest]=cookie.split(".");
  if(rest.length || id!==uid || !/^\d+$/.test(stamp??"") || !/^[a-f0-9]{64}$/.test(signature??"")) return false;
  const age=Date.now()-Number(stamp);
  const expected=Buffer.from(mac(id+"."+stamp,"JOURNAL_VERIFICATION_SECRET"),"hex");
  return age>=0 && age<300000 && timingSafeEqual(expected,Buffer.from(signature,"hex"));
}

// Fetch through the private Storage endpoint so the response remains a stream.
export async function streamAsset(key:string,mime:string,range:string|null) {
  const parts=key.split("/");
  if(parts.some(p=>!p || p==="." || p==="..") ||
    !["image/png","image/jpeg","image/webp","application/pdf"].includes(mime))
    throw new JournalError(404,"This entry is unavailable.");
  if(range && !/^bytes=\d+-\d*$/.test(range)) throw new JournalError(416,"Invalid range.");
  const base=env("NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/,"");
  const secret=env("SUPABASE_SERVICE_ROLE_KEY");
  const response=await fetch(base+"/storage/v1/object/authenticated/journal-private/"+parts.map(encodeURIComponent).join("/"),{
    headers:{apikey:secret,Authorization:"Bearer "+secret,...(range?{Range:range}:{})},
    cache:"no-store",redirect:"error",
  });
  if(!response.ok || !response.body) throw new JournalError(404,"This entry is unavailable.");
  const headers=new Headers({"Cache-Control":"private, no-store, max-age=0","Content-Type":mime,
    "Content-Disposition":mime==="application/pdf"?"attachment":"inline","Content-Security-Policy":"default-src 'none'; sandbox","X-Content-Type-Options":"nosniff","Vary":"Cookie"});
  for(const name of ["Content-Length","Content-Range","Accept-Ranges"]) {
    const value=response.headers.get(name); if(value) headers.set(name,value);
  }
  return new NextResponse(response.body,{status:response.status,headers});
}
