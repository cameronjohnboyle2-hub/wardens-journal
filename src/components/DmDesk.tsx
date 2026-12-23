"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, type DemoSession } from "@/lib/client";
import { characters, names, type Audience, type Character, type Desk, type Feed } from "@/lib/journal";
import { JournalFrame, JournalScreen } from "./JournalScreen";

function audienceText(a: Audience) {
  return a.scope === "dm" ? "DM only" : a.scope === "party" ? "Entire party" : a.to.map(c=>names[c]).join(", ");
}
export function DmDesk() {
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [desk, setDesk] = useState<Desk | null>(null);
  const [id, setId] = useState("map");
  const [scope, setScope] = useState<Audience["scope"]>("selected");
  const [to, setTo] = useState<Character[]>(["leafland"]);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Character>("leafland");
  const [feed, setFeed] = useState<Feed | null>(null);
  const [path, setPath] = useState("/");
  const [trail, setTrail] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const load = useCallback(async () => {
    const data=await api<Desk>("dm/desk"); setDesk(data);
  },[]);
  useEffect(()=>{
    let live=true;
    api<{session: DemoSession | null}>("session").then(async r=>{
      if (!live) return;
      setAvailable(true);
      if(r.session?.role==="dm") { await load(); if(live) setActive(true); }
      if(live) setReady(true);
    }).catch(()=>{ if(live) { setReady(true); setError("Local demo unavailable. Start with JOURNAL_DEMO=1."); } });
    return ()=>{live=false;};
  },[load]);
  useEffect(()=>{
    if (!active || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;
    async function refresh() {
      if (pending || signal.aborted || document.hidden) return;
      pending = true;
      try {
        const [snapshot, view] = await Promise.all([
          api<Desk>("dm/desk", undefined, signal),
          api<Feed>("dm/preview/" + preview, undefined, signal),
        ]);
        if (signal.aborted) return;
        // Freeze the reviewed revision until confirm or cancel. Stale writes return 409.
        if (!confirm) setDesk(snapshot);
        setFeed(view);
        setStale(false);
      } catch {
        if (!signal.aborted) setStale(true);
      } finally { pending = false; }
    }
    void refresh();
    const timer = window.setInterval(refresh, 2000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [active, busy, preview, confirm]);
  async function open() {
    setBusy(true); setError("");
    try { await api("unlock",{role:"dm"}); await load(); setActive(true); }
    catch(e) { setError(e instanceof Error ? e.message : "Unable to open desk."); }
    finally { setBusy(false); }
  }
  async function change(action: object) {
    setBusy(true); setError("");
    try {
      const data=await api<Desk>("dm/changes",action); setDesk(data); setFeed(null); setConfirm(false);
    } catch(e) { setConfirm(false); setError(e instanceof Error ? e.message : "Change failed."); }
    finally { setBusy(false); }
  }
  const item=desk?.items.find(i=>i.id===id);
  const audience: Audience={scope,to:scope==="selected" ? to : []};
  if(!active) return <JournalFrame><main className="chooser"><span className="eyebrow">Local development</span>
    <h1>DM desk</h1><p>Open a separate browser profile for the DM to keep player sessions active.</p>
    {ready && available ? <button disabled={busy} onClick={()=>void open()}>Open local DM session</button> : <p>{ready ? "Local demo unavailable." : "Loading…"}</p>}
    {error && <p role="alert">{error}</p>}<p><Link href="/" prefetch={false}>Return to journal</Link></p></main></JournalFrame>;
  return <main className="desk-shell">
    <header className="desk-header">
      <h1><span>The Warden’s Journal</span> DM desk</h1>
      <small>Local demo</small><Link href="/" prefetch={false}>Player journal</Link>
    </header>
    {stale && <p role="status">Reconnecting… Audience and reading status may be out of date.</p>}
    {error && <p className="desk-error" role="alert">{error}</p>}
    <div className="desk-grid"><div className="desk-controls">
      <section><h2>Reveal or withdraw</h2>
        <label htmlFor="desk-item">Entry</label>
        <select id="desk-item" value={id} onChange={e=>{setId(e.target.value);setConfirm(false);}}>
          {desk?.items.filter(i=>i.published).map(i=><option value={i.id} key={i.id}>{i.title} · {i.kind}</option>)}
        </select>
        {item && <>{item.body && <p>{item.body}</p>}
          <dl className="delivery">
            <dt>Current audience</dt><dd>{audienceText(item.audience)}</dd>
            <dt>Delivered</dt><dd>{item.delivered.map(c=>names[c]).join(", ") || "Nobody"}</dd>
            <dt>Read by</dt><dd>{item.read.map(c=>names[c]).join(", ") || "Nobody"}</dd>
          </dl>
        </>}
        <label htmlFor="scope">New audience</label>
        <select id="scope" value={scope} onChange={e=>{setScope(e.target.value as Audience["scope"]);setConfirm(false);}}>
          <option value="selected">Selected characters</option><option value="party">Entire party</option><option value="dm">DM only · withdraw</option>
        </select>
        {scope==="selected" && <fieldset><legend>Recipients</legend>{characters.map(c=><label className="check-label" key={c}>
          <input type="checkbox" checked={to.includes(c)} onChange={e=>{setTo(old=>e.target.checked ? [...old,c] : old.filter(x=>x!==c));setConfirm(false);}}/>{names[c]}
        </label>)}</fieldset>}
        {!confirm ? <button disabled={!item || (scope==="selected" && !to.length)} onClick={()=>setConfirm(true)}>Review change</button> :
          <div className="review-box"><h3>Confirm audience change</h3><p>{item?.title}</p><blockquote>{item?.body || item?.title}</blockquote>
            <p>Recipients <strong>{audienceText(audience)}</strong></p>
            <button disabled={busy} onClick={()=>item && void change({action:"reveal",id:item.id,revision:item.revision,audience})}>Confirm change</button>{" "}
            <button onClick={()=>setConfirm(false)}>Cancel</button></div>}
      </section>
      <section><h2>Change log</h2>{!desk?.changes.length && <p>No changes yet.</p>}
        {desk?.changes.map(c=><div className="log-row" key={c.id}><strong>{c.action} · {c.title}</strong>
          <p>{audienceText(c.audience)} · revision {c.revision}</p>
          {!c.reversed && c.action!=="Undo" && <button disabled={busy} onClick={()=>void change({action:"undo",changeId:c.id})}>Undo change</button>}
          {c.reversed && <small>Undone</small>}
        </div>)}
      </section>
    </div>
    <section className="desk-preview"><h2>View as</h2>
      <label htmlFor="preview-character">Read-only player preview</label>
      <select id="preview-character" value={preview} onChange={e=>{setFeed(null);setPreview(e.target.value as Character);setPath("/");setTrail([]);setQuery("");}}>
        {characters.map(c=><option key={c} value={c}>{names[c]}</option>)}
      </select>
      <div className="preview-window">
        {feed ? <JournalScreen key={preview} feed={feed} path={path} query={query} setQuery={setQuery} readOnly
          go={p=>{setTrail(t=>[...t,path]);setPath(p);}} back={()=>{setPath(trail.at(-1) ?? "/");setTrail(t=>t.slice(0,-1));}}/> : <p>Loading preview…</p>}
      </div>
    </section></div>
  </main>;
}
