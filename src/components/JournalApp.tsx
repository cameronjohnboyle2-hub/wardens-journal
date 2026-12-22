"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, type DemoSession } from "@/lib/client";
import { characters, names, type Entry, type Feed, type Character } from "@/lib/journal";
import { JournalFrame, JournalScreen } from "./JournalScreen";
import { Icon } from "./Art";

export function JournalApp({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [session, setSession] = useState<DemoSession | null>(null);
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [noticeId, setNoticeId] = useState<string | null>(null);
  const current = useRef<Feed | null>(null);
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const positions = useRef(new Map<string,{ y: number; focus: string | null }>());
  const previousPath = useRef(path);
  const historyPaths = useRef<string[]>([]);
  const pop = useRef(false);
  const clear = useCallback(() => {
    generation.current++; pending.current?.abort(); pending.current = null;
    current.current = null; setFeed(null); setNoticeId(null); setQuery("");
  }, []);
  const refresh = useCallback(async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const gen = generation.current;
    try {
      const next = await api<Feed>("journal", undefined, controller.signal);
      if (gen !== generation.current) return;
      const old = current.current;
      if (old && old.character !== next.character) { clear(); setSession(null); return; }
      if (old && next.version < old.version) return;
      if (old && next.version !== old.version) {
        const fresh = next.entries.find(e=>!old.entries.some(p=>p.id===e.id && p.revision===e.revision));
        if (fresh) setNoticeId(fresh.id);
      }
      current.current = next; setFeed(next); setOffline(false);
    } catch (e) {
      if (gen !== generation.current || controller.signal.aborted) return;
      if (e instanceof Error && e.message === "Choose a demo journal.") { clear(); setSession(null); }
      else setOffline(true);
    } finally { if (pending.current === controller) pending.current = null; }
  }, [clear]);
  useEffect(() => {
    let live = true;
    api<{ session: DemoSession | null }>("session").then(async r=>{
      if (!live) return;
      setAvailable(true); setSession(r.session);
      if (r.session?.role === "player") await refresh();
      if (live) setReady(true);
    }).catch(()=>{ if(live) { setReady(true); setError("Local demo unavailable. Start the server with JOURNAL_DEMO=1 on loopback."); } });
    return ()=>{ live = false; };
  }, [refresh]);
  useEffect(() => {
    if (session?.role !== "player") return;
    const tick = ()=>{ if(document.visibilityState==="visible") void refresh(); };
    const timer = window.setInterval(tick,1000);
    window.addEventListener("focus",tick); window.addEventListener("online",tick); document.addEventListener("visibilitychange",tick);
    return ()=>{ window.clearInterval(timer); window.removeEventListener("focus",tick); window.removeEventListener("online",tick); document.removeEventListener("visibilitychange",tick); };
  }, [session, refresh]);
  useEffect(()=>{
    const onPop = ()=>{ pop.current = true; if(historyPaths.current.length) historyPaths.current.pop(); };
    window.addEventListener("popstate",onPop); return ()=>window.removeEventListener("popstate",onPop);
  },[]);
  useEffect(()=>{
    if (previousPath.current === path) return;
    previousPath.current = path;
    if (pop.current) {
      pop.current = false;
      const pos=positions.current.get(path);
      requestAnimationFrame(()=>{ window.scrollTo(0,pos?.y ?? 0); if(pos?.focus) document.getElementById(pos.focus)?.focus({preventScroll:true}); });
    } else window.scrollTo(0,0);
  }, [path]);
  const go = (next: string) => {
    if (next === path) return;
    positions.current.set(path,{y:window.scrollY,focus:(document.activeElement as HTMLElement | null)?.id || null});
    if (next !== "/search" && !next.startsWith("/entry/") && !next.startsWith("/threads/")) setQuery("");
    historyPaths.current.push(path); router.push(next, { scroll: false });
  };
  const back = () => {
    if (historyPaths.current.length) router.back();
    else router.push(path.startsWith("/threads/") ? "/threads" : "/");
  };
  async function choose(character: Character) {
    setBusy(true); setError(""); clear();
    try {
      const r=await api<{session: DemoSession}>("unlock",{role:"player",character});
      setSession(r.session); router.replace("/"); await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to open journal."); }
    finally { setBusy(false); }
  }
  async function switchCharacter() {
    setBusy(true); setError(""); clear();
    try {
      await api("logout",{}); setSession(null); setOffline(false);
      historyPaths.current=[]; positions.current.clear(); router.replace("/");
    } catch { setError("Reconnect to switch journals safely."); }
    finally { setBusy(false); }
  }
  async function share(e: Entry) {
    await api("items/"+encodeURIComponent(e.id)+"/share",{revision:e.revision});
    await refresh();
  }
  useEffect(()=>{
    if (!feed || !/^\/(threads|entry)\/[^/]+$/.test(path)) return;
    const id=decodeURIComponent(path.split("/").at(-1) ?? "");
    const e=feed.entries.find(item=>item.id===id);
    if (!e?.unread) return;
    const controller=new AbortController();
    api("items/"+encodeURIComponent(id)+"/read",{revision:e.revision},controller.signal)
      .then(()=>refresh()).catch(()=>{});
    return ()=>controller.abort();
  }, [path, feed, refresh]);
  if (!ready || (session?.role==="player" && !feed && !error)) return <JournalFrame><p role="status">Opening journal…</p>{offline && <button onClick={()=>void refresh()}>Retry</button>}</JournalFrame>;
  if (!available) return <JournalFrame><main className="chooser"><h1>The Warden’s Journal</h1><p role="status">{error || "Local demo unavailable."}</p></main></JournalFrame>;
  if (!feed || session?.role!=="player") return <JournalFrame>
    <main className="chooser"><span className="eyebrow">Aurelia field journal</span><h1>The Warden’s Journal</h1>
      <p>Choose a character to open the local demo.</p>
      <div className="chooser-list">{characters.map(c=><button key={c} disabled={busy} className={"character-choice choice-"+c} onClick={()=>void choose(c)}>
        <span className="monogram">{names[c][0]}</span><span>{names[c]}</span><Icon name="back" size={18}/>
      </button>)}</div>
      {error && <p role="alert">{error}</p>}
      {session?.role==="dm" && <p>A local DM session is active.</p>}
      <a href="/dm">Open local DM desk</a><p className="demo-note">Synthetic content · local development only</p>
    </main>
  </JournalFrame>;
  return <>{children}
    {offline && <div className="connection" role="status">Reconnecting <button onClick={()=>void refresh()}>Retry</button></div>}
    <JournalScreen feed={feed} path={path} go={go} back={back} query={query} setQuery={setQuery}
      onShare={share} switchCharacter={()=>void switchCharacter()}
      notice={feed.entries.find(e=>e.id===noticeId && e.unread) ?? null}/>
    {error && <div className="connection" role="alert">{error} <button onClick={()=>void switchCharacter()}>Retry</button></div>}
  </>;
}
