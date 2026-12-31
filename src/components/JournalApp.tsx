"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiError, type DemoSession } from "@/lib/client";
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
  const [backend, setBackend] = useState<"demo"|"supabase">("demo");
  const [selected,setSelected] = useState<Character|null>(null);
  const [pin,setPin] = useState("");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [noticeId, setNoticeId] = useState<string | null>(null);
  const current = useRef<Feed | null>(null);
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const queued = useRef(false);
  const positions = useRef(new Map<string,{ y: number; focus: string | null }>());
  const previousPath = useRef(path);
  const historyPaths = useRef<string[]>([]);
  const pop = useRef(false);
  const clear = useCallback(() => {
    generation.current++; queued.current=false; pending.current?.abort(); pending.current = null;
    current.current = null; setFeed(null); setNoticeId(null); setQuery("");
  }, []);
  const refresh = useCallback(async function refreshJournal():Promise<void> {
    if (pending.current) { queued.current=true; return; }
    const controller = new AbortController();
    pending.current = controller;
    const gen = generation.current;
    try {
      const next = await api<Feed>("journal", undefined, controller.signal);
      if (gen !== generation.current) return;
      const old = current.current;
      if (old && old.character !== next.character) { clear(); setSession(null); return; }
      if (old && next.version < old.version) return;
      // The server tick advances only for changes to this character’s projection.
      if (old && next.version !== old.version) {
        const fresh = next.entries.find(e=>!old.entries.some(p=>p.id===e.id && p.revision===e.revision));
        if (fresh) setNoticeId(fresh.id);
        if(old.entries.some(e=>!next.entries.some(n=>n.id===e.id))) {setQuery("");setNoticeId(null);}
      }
      current.current = next; setFeed(next); setOffline(false);
    } catch (e) {
      if (gen !== generation.current || controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 401) { clear(); setSession(null); setError("Journal access expired. Sign in again."); }
      else setOffline(true);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (queued.current && gen===generation.current) {
          queued.current=false;
          queueMicrotask(()=>{ if(gen===generation.current) void refreshJournal(); });
        }
      }
    }
  }, [clear]);
  useEffect(() => {
    let live = true;
    api<{ session: DemoSession | null; mode?: "supabase" }>("session").then(async r=>{
      if (!live) return;
      setAvailable(true); setBackend(r.mode ?? "demo"); setSession(r.session);
      if (r.session?.role === "player") await refresh();
      if (live) setReady(true);
    }).catch(()=>{ if(live) { setReady(true); setError("Local demo unavailable. Start the server with JOURNAL_DEMO=1 on loopback."); } });
    return ()=>{ live = false; };
  }, [refresh]);
  useEffect(() => {
    if (session?.role !== "player") return;
    let connected=false, stopped=false;
    let cleanup:(()=>void)|undefined;
    const tick=()=>{ if(document.visibilityState==="visible") void refresh(); };
    const timer=window.setInterval(()=>{ if(backend==="demo" || !connected) tick(); },backend==="demo"?1000:2000);
    const revalidate=window.setInterval(tick,15000);
    window.addEventListener("focus",tick); window.addEventListener("online",tick); document.addEventListener("visibilitychange",tick);
    const id=current.current?.characterId;
    if(backend==="supabase" && id) {
      void import("@supabase/ssr").then(({createBrowserClient})=>{
        if(stopped) return;
        const client=createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
        const channel=client.channel("journal-"+id).on("postgres_changes",{
          event:"UPDATE",schema:"public",table:"journal_ticks",filter:"character_id=eq."+id
        },tick).subscribe(status=>{
          connected=status==="SUBSCRIBED";
          if(connected) tick();
        });
        cleanup=()=>{void client.removeChannel(channel);};
      }).catch(()=>{connected=false;});
    }
    return ()=>{stopped=true;cleanup?.();window.clearInterval(timer);window.clearInterval(revalidate);
      window.removeEventListener("focus",tick);window.removeEventListener("online",tick);document.removeEventListener("visibilitychange",tick);};
  }, [session, refresh, backend, feed?.characterId]);
  useEffect(()=>{
    if(!feed?.expiresAt) return;
    let timer:number|undefined;
    const expire=()=>{
      window.clearTimeout(timer);
      const remaining=Date.parse(feed.expiresAt!)-Date.now();
      if(remaining<=0) {
        clear();setSession(null);setError("Journal access expired. Sign in again.");
      } else if(Number.isFinite(remaining)) {
        timer=window.setTimeout(expire,Math.min(2147483647,remaining));
      }
    };
    expire();
    window.addEventListener("focus",expire);
    return ()=>{window.clearTimeout(timer);window.removeEventListener("focus",expire);};
  },[feed?.expiresAt,clear]);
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
      const r=await api<{session: DemoSession}>("unlock",{role:"player",character,...(backend==="supabase"?{pin}:{})});
      setSession(r.session); setPin(""); setSelected(null); router.replace("/"); await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to open journal."); }
    finally { setBusy(false); }
  }
  async function switchCharacter() {
    setBusy(true); setError("");
    try {
      await api("logout",{}); clear(); setSession(null); setSelected(null); setPin(""); setOffline(false);
      historyPaths.current=[]; positions.current.clear(); router.replace("/");
    } catch { setError("Reconnect to switch journals safely."); }
    finally { setBusy(false); }
  }
  async function share(e: Entry) {
    await api("items/"+encodeURIComponent(e.id)+"/share",{revision:e.revision,requestId:crypto.randomUUID()});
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
      <p>{backend==="demo"?"Choose a character to open the local demo.":"Choose your character to open your journal."}</p>
      <div className="chooser-list">{characters.map(c=><button key={c} disabled={busy} className={"character-choice choice-"+c} onClick={()=>{if(backend==="demo") void choose(c); else {setSelected(c);setPin("");setError("");}}}>
        <span className="monogram">{names[c][0]}</span><span>{names[c]}</span><Icon name="back" size={18}/>
      </button>)}</div>
      {backend==="supabase" && selected && <form className="auth-form" onSubmit={e=>{e.preventDefault();void choose(selected);}}>
        <label>{names[selected]} PIN<input type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6}
          value={pin} onChange={e=>setPin(e.target.value)} required autoFocus/></label>
        <button disabled={busy}>Open journal</button>
      </form>}
      {error && <p role="alert">{error}</p>}
      {session?.role==="dm" && <p>A local DM session is active.</p>}
      {backend==="demo" && <p className="demo-note">Synthetic content · local development only</p>}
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
