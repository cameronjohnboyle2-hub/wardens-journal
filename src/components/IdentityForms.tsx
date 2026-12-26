"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type Factor={id:string};
export function Authenticator({onVerified}:{onVerified:()=>void}) {
  const [factors,setFactors]=useState<Factor[]>([]);
  const [factor,setFactor]=useState("");
  const [setup,setSetup]=useState<{qr:string;secret:string}|null>(null);
  const [code,setCode]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;
    api<{factors:Factor[]}>("dm/factors").then(r=>{if(live){setFactors(r.factors);setFactor(r.factors[0]?.id??"");}})
      .catch(()=>{if(live)setError("Unable to load authenticators.");});
    return ()=>{live=false;};
  },[]);
  async function enroll() {
    setBusy(true);setError("");
    try {
      const r=await api<{id:string;qr:string;secret:string}>("dm/mfa/enroll",{});
      setSetup(r);setFactor(r.id);
    } catch(e) {setError(e instanceof Error?e.message:"Setup failed.");} finally {setBusy(false);}
  }
  async function verify(e:React.FormEvent) {
    e.preventDefault();setBusy(true);setError("");
    try {
      await api("dm/mfa/verify",{factorId:factor,code});setCode("");setSetup(null);onVerified();
    } catch(err) {setError(err instanceof Error?err.message:"Verification failed.");}
    finally {setBusy(false);}
  }
  return <div className="auth-form">
    {setup && <div><p>Add this account to your authenticator.</p>
      {/* Supabase returns a data URI for this one-time enrollment QR. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="Authenticator enrollment QR code" width={180} height={180}/>
      <p>Manual setup key <code>{setup.secret}</code></p></div>}
    {!factor && <button disabled={busy} onClick={()=>void enroll()}>Set up authenticator</button>}
    {factor && <form onSubmit={verify}>
      {factors.length>1 && !setup && <label>Authenticator<select value={factor} onChange={e=>setFactor(e.target.value)}>
        {factors.map(f=><option key={f.id} value={f.id}>Authenticator {factors.indexOf(f)+1}</option>)}</select></label>}
      <label>Authenticator code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
        value={code} onChange={e=>setCode(e.target.value)} required/></label>
      <button disabled={busy}>Verify authenticator</button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
export function DmSignIn({onReady}:{onReady:()=>void}) {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [mfa,setMfa]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;
    api<{factors:Factor[]}>("dm/factors").then(()=>{if(live)setMfa(true);}).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  async function login(e:React.FormEvent) {
    e.preventDefault();setBusy(true);setError("");
    try { await api("dm/login",{email,password});setPassword("");setMfa(true); }
    catch(err){setError(err instanceof Error?err.message:"Sign in failed.");}
    finally {setBusy(false);}
  }
  return mfa ? <Authenticator onVerified={onReady}/> : <form className="auth-form" onSubmit={login}>
    <label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
    <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>
    <button disabled={busy}>Sign in</button>{error && <p role="alert">{error}</p>}
  </form>;
}
