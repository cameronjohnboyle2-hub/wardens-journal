"use client";
import { useState } from "react";
import { ChapterReader, MediaViewer } from "./MediaViewer";
import { HeroArt, Icon, Vignette, LandscapeArt } from "./Art";
import type { Entry, Feed, Kind } from "@/lib/journal";
import { compareSessions, formatSession, sessionOf, type SessionInfo } from "@/lib/session";
import { searchEntries } from "@/lib/journal";
import { displayAliases, guideConnections, guideGroup, guideThread, hasMarker, guideText, sourceLabel } from "@/lib/field-guide";
import guideStyles from "./FieldGuide.module.css";

export const tabs = [
  { label: "Home", path: "/", icon: "home" }, { label: "Threads", path: "/threads", icon: "threads" },
  { label: "World", path: "/world", icon: "world" }, { label: "Journal", path: "/journal", icon: "journal" },
  { label: "Library", path: "/library", icon: "library" },
] as const;
export function entryPath(e: Entry) {
  return (e.kind === "thread" || guideThread(e) ? "/threads/" : "/entry/") + encodeURIComponent(e.id);
}
type Props = {
  feed: Feed; path: string; go: (path: string) => void; back: () => void;
  query: string; setQuery: (q: string) => void; readOnly?: boolean;
  onShare?: (e: Entry) => Promise<void>; switchCharacter?: () => void;
  notice?: Entry | null; previewCharacter?: import("@/lib/journal").Character;
};
function NavLink({ to, go, children, className, id, current }: {
  to: string; go: (p: string) => void; children: React.ReactNode; className?: string; id?: string; current?: boolean;
}) {
  return <a href={to} className={className} id={id} aria-current={current ? "page" : undefined}
    onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); go(to); } }}>{children}</a>;
}
export function JournalFrame({ children, character = "leafland", nav, toolbar }: {
  children: React.ReactNode; character?: string; nav?: React.ReactNode; toolbar?: React.ReactNode;
}) {
  return <div className={"journal-frame theme-"+character}>
    <div className="page-content">{toolbar}{children}</div>{nav}
  </div>;
}
const order = (a: Entry,b: Entry) => compareSessions(sessionOf(b),sessionOf(a)) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
const guideOrder = (a: Entry,b: Entry) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
const labels: Record<Kind,string> = {
  thread:"Threads", fact:"Observations", creature:"Creatures", person:"People", place:"Places",
  handout:"Handouts", faction:"Factions", map:"Maps", marker:"Map notes", memory:"Memories", chapter:"Chapters", session:"Sessions",
};
function Row({ entry, go, compact = false }: { entry: Entry; go: Props["go"]; compact?: boolean }) {
  return <NavLink to={entryPath(entry)} go={go} className={"illustrated-row"+(compact ? " compact" : "")} id={"row-"+entry.id}>
    <Vignette kind={entry.kind} title={entry.title}/>
    <span className="row-copy"><strong>{entry.title}</strong>{!compact && entry.body && <span className="excerpt">{entry.body}</span>}</span>
  </NavLink>;
}
function Rows({ entries, go, compact = false }: { entries: Entry[]; go: Props["go"]; compact?: boolean }) {
  return <div className="rows">{entries.length ? entries.map(e=><Row key={e.id} entry={e} go={go} compact={compact}/>) : <p className="empty">Nothing recorded yet.</p>}</div>;
}
function GuideCard({ entry, go, source = false }: { entry: Entry; go: Props["go"]; source?: boolean }) {
  const label = source ? sourceLabel(entry) : "";
  return <NavLink to={entryPath(entry)} go={go} id={"row-"+entry.id} className={guideStyles.card}>
    {label && label !== entry.title && <small>{label}</small>}
    <strong>{entry.title}</strong>
    {entry.body && <span>{guideText(entry)}</span>}
  </NavLink>;
}
function GuideCards({ entries, go, source = false }: { entries: Entry[]; go: Props["go"]; source?: boolean }) {
  return <div className={guideStyles.cards}>{entries.map(entry=><GuideCard key={entry.id} entry={entry} go={go} source={source}/>)}</div>;
}
function GuideHome({ feed, go, recap }: { feed: Feed; go: Props["go"]; recap?: Entry }) {
  const leads = feed.entries.filter(e=>guideThread(e)==="lead").sort(guideOrder);
  const investigations = feed.entries.filter(e=>guideThread(e)==="investigation").sort(guideOrder);
  const history = feed.entries.filter(e=>hasMarker(e,"Personal history") && !guideThread(e)).sort(order);
  const memories = [...history, ...feed.entries.filter(e=>e.kind==="memory" && !guideThread(e) && !hasMarker(e,"Personal history")).sort(order)];
  return <>
    <div className={guideStyles.guideHero}><HeroArt character={feed.character}/></div>
    {!!leads.length && <section className={guideStyles.guideSection}><h2>Available leads</h2>
      <GuideCards entries={leads.slice(0,3)} go={go}/>
      {leads.length>3 && <NavLink to="/threads" go={go} className={guideStyles.compactLink}>All leads in Threads</NavLink>}
    </section>}
    {!!investigations.length && <section className={guideStyles.guideSection}><h2>Investigations</h2>
      <GuideCards entries={investigations} go={go}/>
    </section>}
    {!!memories.length && <section className={guideStyles.guideSection}><h2>Personal history</h2>
      <GuideCards entries={memories.slice(0,3)} go={go} source/>
    </section>}
    {recap && <section className={guideStyles.guideSection}><h2>Latest recap</h2>
      <NavLink to={entryPath(recap)} go={go} className={guideStyles.compactLink}>{recap.title}</NavLink>
    </section>}
  </>;
}
function GuideIndex({ entries, go, archiveOpen, setArchiveOpen }: {
  entries: Entry[]; go: Props["go"]; archiveOpen: boolean; setArchiveOpen: (open: boolean)=>void;
}) {
  const leads = entries.filter(e=>guideThread(e)==="lead").sort(guideOrder);
  const investigations = entries.filter(e=>guideThread(e)==="investigation").sort(guideOrder);
  const archive = entries.filter(e=>e.kind==="thread" && !guideThread(e)).sort(order);
  return <>
    {leads.length>0 && <section className={guideStyles.guideSection}><h2>Available leads</h2><GuideCards entries={leads} go={go}/></section>}
    {investigations.length>0 && <section className={guideStyles.guideSection}><h2>Investigations</h2><GuideCards entries={investigations} go={go}/></section>}
    {archive.length>0 && <details className={guideStyles.archive} open={archiveOpen}
      onToggle={event=>setArchiveOpen(event.currentTarget.open)}><summary>Thread archive</summary><Rows entries={archive} go={go}/></details>}
  </>;
}
function Tabs({ path, go }: Pick<Props,"path"|"go">) {
  const active = path.startsWith("/threads") ? "/threads" : path.startsWith("/entry/") || path === "/search" ? "" : path;
  return <nav className="tab-bar" aria-label="Journal sections"><div className="tab-inner">
    {tabs.map(t=><NavLink key={t.path} to={t.path} go={go} current={active===t.path} className={"tab"+(active===t.path?" active":"")}>
      <Icon name={t.icon}/><span>{t.label}</span>
    </NavLink>)}
  </div></nav>;
}
function MapView({ entry, markers }: { entry: Entry; markers: Entry[] }) {
  const [zoom, setZoom] = useState(1);
  return <section className="map-view" aria-label="Map view">
    <div className="map-window"><svg role="img" aria-label={entry.assetAlt ?? "Synthetic mountain map with a marked doorway"} viewBox="0 0 340 180" style={{transform:"scale("+zoom+")"}}>
      <rect width="340" height="180" fill="#dcc9a3"/>
      {Array.from({length:9},(_,i)=><path key={i} d={'M'+(-35+i*13)+' 190 Q'+(45+i*8)+' '+(95-i*9)+' '+(120+i*7)+' '+(115-i*9)+' T350 '+(48+i*8)} fill="none" stroke="#947b59" strokeWidth="1"/>)}
      <path d="m25 140 36-55 18 22 33-54 39 53 25-35 37 48 35-53 53 71" fill="none" stroke="#675640" strokeWidth="2"/>
      {!!markers.length && <g><circle cx="213" cy="105" r="7" fill="#6b4930"/><text x="224" y="102" fontSize="12" fill="#3c2b20">{markers[0].title}</text></g>}
    </svg></div>
    <div className="map-controls flex gap-2"><button onClick={()=>setZoom(z=>Math.max(1,z-.5))} disabled={zoom===1}>Zoom out</button><button onClick={()=>setZoom(z=>Math.min(3,z+.5))} disabled={zoom===3}>Zoom in</button></div>
    {markers.length>0 && <><h3>Map notes</h3><ul>{markers.map(m=><li key={m.id}>{m.title}{m.body && " — "+m.body}</li>)}</ul></>}
  </section>;
}
function SessionOrnament() {
  return <svg className="session-ornament" aria-hidden="true" viewBox="0 0 112 16" fill="none">
    <path d="M1 8h42m26 0h42M49 8l7-5 7 5-7 5Z" stroke="currentColor" strokeWidth="1"/>
    <circle cx="45" cy="8" r="1.5" fill="currentColor"/>
    <circle cx="67" cy="8" r="1.5" fill="currentColor"/>
  </svg>;
}
function Detail({ entry, feed, go, onShare, readOnly, previewCharacter, positions }: { entry: Entry; feed: Feed; positions: Map<string,number> } & Pick<Props,"go"|"onShare"|"readOnly"|"previewCharacter">) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const children = feed.entries.filter(e=>e.parentId===entry.id).sort((a,b)=>compareSessions(sessionOf(a),sessionOf(b))||a.title.localeCompare(b.title));
  const links = [...new Set([...entry.links, ...(entry.parentId ? [entry.parentId] : [])])].flatMap(id=>feed.entries.filter(e=>e.id===id));
  const curated = !!guideThread(entry);
  const connections = curated ? guideConnections(entry,feed.entries) : [];
  const groups = ["Available leads","Evidence","Personal history","Investigations","Related entries","Other threads","Session sources"];
  const session = sessionOf(entry);
  const sessionNumber = session ? formatSession({...session,title:null}) : "";
  const sessionLabel = formatSession(session);
  const sameText = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
  const label = session && (sameText(entry.title, sessionLabel) || (session.title && sameText(entry.title, session.title)))
    ? sessionNumber : sessionLabel;
  const showLabel = !!label && !sameText(entry.title, label);
  async function share(e: Entry) {
    if (!onShare) return;
    setBusy(true);
    try { await onShare(e); setConfirm(null); setError(""); } catch (err) { setError(err instanceof Error ? err.message : "Unable to share."); }
    finally { setBusy(false); }
  }
  function shareControl(e: Entry) {
    return !readOnly && e.canShare && onShare && (confirm===e.id ? <div className={guideStyles.shareArea}>
      <div className="confirm-share"><p>Share this fact with the party?</p><blockquote>{e.body || e.title}</blockquote>
        <button disabled={busy} onClick={()=>share(e)}>Confirm share</button> <button onClick={()=>setConfirm(null)}>Cancel</button>
      </div>
    </div> : <button className="text-button" onClick={()=>setConfirm(e.id)}>Share with party</button>);
  }
  function linkedCard(e:Entry) {
    return <div key={e.id}>
      <GuideCard entry={e} go={go} source/>
      {e.parentId===entry.id && shareControl(e)}
    </div>;
  }
  const aliases = displayAliases(entry);
  return <article className="detail">
    <h1>{entry.title}</h1>
    {entry.hasFile && entry.assetAlt ? <MediaViewer key={entry.id}
      src={previewCharacter?"/api/dm/preview/"+previewCharacter+"/"+encodeURIComponent(entry.id)+"/file":"/api/items/"+encodeURIComponent(entry.id)+"/file"}
      alt={entry.assetAlt} mime={entry.fileType??undefined}/> :
      entry.kind === "map" ? <MediaViewer alt={"Map view for "+entry.title}><MapView entry={entry} markers={children.filter(e=>e.kind==="marker")}/></MediaViewer> :
      entry.kind === "thread" && /lost expedition/i.test(entry.title) ? <MediaViewer alt="Illustrated mountain gate"><LandscapeArt/></MediaViewer> :
      entry.kind === "session" ? <SessionOrnament/> :
      !curated && entry.kind !== "chapter" && <div className="detail-art"><Vignette kind={entry.kind} title={entry.title}/></div>}
    {showLabel && <p className="session-label">{label}</p>}
    {entry.body && (entry.kind==="chapter" ? <ChapterReader key={entry.id} id={entry.id} body={entry.body} positions={positions}/> : <p className="detail-body">{entry.body}</p>)}
    {!!aliases.length && <p className="aliases">Also known as {aliases.join(", ")}</p>}
    {curated && groups.map(group=>{
      const items = connections.filter(e=>e.kind!=="marker" && guideGroup(e)===group).sort(order);
      return items.length>0 && <section key={group} className={guideStyles.guideSection}><h2>{group}</h2>
        <div className={guideStyles.linkList}>{items.slice(0,3).map(linkedCard)}</div>
        {items.length>3 && <details className={guideStyles.archive}>
          <summary>Show {items.length-3} more</summary>
          <div className={guideStyles.linkList}>{items.slice(3).map(linkedCard)}</div>
        </details>}
      </section>;
    })}
    {!curated && children.some(e=>e.kind!=="marker") && <section><h2>{entry.kind==="thread" ? "Your observations" : "Notes"}</h2>
      {children.filter(e=>e.kind!=="marker").map(e=><div className="observation" key={e.id}>
        {e.session && <small>{formatSession(sessionOf(e))}</small>}<p>{e.body || e.title}</p>
        {shareControl(e)}
      </div>)}
      {error && <p role="alert">{error}</p>}
    </section>}
    {!readOnly && entry.canShare && onShare && <section>
      {confirm===entry.id ? <div className="confirm-share"><p>Share this fact with the party?</p><blockquote>{entry.body || entry.title}</blockquote>
        <button disabled={busy} onClick={()=>share(entry)}>Confirm share</button> <button onClick={()=>setConfirm(null)}>Cancel</button>
      </div> : <button className="text-button" onClick={()=>setConfirm(entry.id)}>Share with party</button>}
      {error && <p role="alert">{error}</p>}
    </section>}
    {curated && error && <p role="alert">{error}</p>}
    {!curated && !!links.length && <section><h2>Related entries</h2><Rows entries={links} go={go} compact/></section>}
  </article>;
}
export function JournalScreen(props: Props) {
  const { feed, path, go, back, query, setQuery, switchCharacter, notice } = props;
  const [journalFilter, setJournalFilter] = useState("all");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [readingPositions]=useState(()=>new Map<string,number>());
  const detailId = path.startsWith("/threads/") || path.startsWith("/entry/") ? decodeURIComponent(path.split("/").at(-1) ?? "") : null;
  const detail = detailId ? feed.entries.find(e=>e.id===detailId) : undefined;
  // A private observation moves a story up only for characters who saw it.
  const latest = new Map<string, SessionInfo|null>();
  for (const e of feed.entries) {
    const key = e.parentId ?? e.id;
    if(compareSessions(sessionOf(e),latest.get(key)??null)>0) latest.set(key,sessionOf(e));
  }
  const roots = feed.entries.filter(e=>!e.parentId).sort((a,b)=>
    compareSessions(latest.get(b.id)??null,latest.get(a.id)??null) ||
    a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const isSearch = path === "/search";
  const title = path==="/" ? feed.name+"’s Journal" : tabs.find(t=>t.path===path)?.label ?? (isSearch ? "Search" : "Journal");
  const toolbar = <div className={path === "/" ? "toolbar cover-title" : "toolbar"}>
    {path === "/" && <h1>{title}</h1>}
    {(detailId || isSearch) && <button className="back-button" onClick={back}><Icon name="back" size={17}/> Back</button>}
    {!isSearch && <button className="icon-button" aria-label="Search journal" onClick={()=>go("/search")}><Icon name="search" size={25}/></button>}
  </div>;
  let content: React.ReactNode;
  if (detailId) content = detail ? <Detail entry={detail} feed={feed} go={go} onShare={props.onShare} readOnly={props.readOnly} previewCharacter={props.previewCharacter} positions={readingPositions}/> : <><h1>Entry unavailable</h1><p>This entry is unavailable.</p><button onClick={back}>Go back</button></>;
  else if (isSearch) {
    const results = searchEntries(feed.entries,query);
    content = <><h1>Search</h1><label className="field-label" htmlFor="journal-search">Search your journal</label>
      <input id="journal-search" autoFocus type="search" maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} placeholder="Names, places, memories…"/>
      {query.trim() && (results.length ? <div aria-live="polite">{[...new Set(results.map(e=>e.kind))].map(k=><section key={k}><h2>{labels[k]}</h2><Rows entries={results.filter(e=>e.kind===k)} go={go}/></section>)}</div> : <p role="status">No matches in your journal.</p>)}</>;
  } else if (path==="/") {
    const session = roots.find(e=>e.kind==="session");
    const place = session?.links.flatMap(id=>feed.entries.filter(e=>e.id===id && e.kind==="place"))[0];
    const picks: Entry[] = [];
    for (const kind of ["thread","creature","person"] as Kind[]) {
      const found = roots.find(e=>e.kind===kind); if(found) picks.push(found);
    }
    for (const e of roots) if(picks.length<3 && !picks.includes(e)) picks.push(e);
    content = feed.entries.some(e=>guideThread(e)) ? <GuideHome feed={feed} go={go} recap={session}/> : <><HeroArt character={feed.character}/>
      {(place || session) && <div className="location">
        {session && <em>{formatSession(sessionOf(session)) || session.title}</em>}
        {place && <strong>{place.title}</strong>}
      </div>}
      <section><h2>Recent entries</h2><Rows entries={picks} go={go} compact/></section>
    </>;
  } else if (path==="/threads") {
    content = <><h1 className="index-title">{title}</h1>{feed.entries.some(e=>guideThread(e))
      ? <GuideIndex entries={feed.entries} go={go} archiveOpen={archiveOpen} setArchiveOpen={setArchiveOpen}/>
      : <Rows entries={roots.filter(e=>e.kind==="thread")} go={go}/>}</>;
  } else if (path==="/world") {
    content = <><h1>{title}</h1>{(["person","creature","place","faction","map"] as Kind[]).map(k=>{
      const entries=roots.filter(e=>e.kind===k); return entries.length>0 && <section key={k}><h2>{labels[k]}</h2><Rows entries={entries} go={go} compact/></section>;
    })}{!roots.some(e=>["person","creature","place","faction","map"].includes(e.kind)) && <p>Nothing recorded yet.</p>}</>;
  } else if (path==="/journal") {
    const entries = feed.entries.filter(e=>["session","memory","fact"].includes(e.kind) && (journalFilter==="all" || e.kind===journalFilter)).sort(order);
    content = <><h1>{title}</h1><label className="field-label" htmlFor="journal-filter">Filter entries</label>
      <select id="journal-filter" value={journalFilter} onChange={e=>setJournalFilter(e.target.value)}>
        <option value="all">All entries</option><option value="session">Sessions</option><option value="memory">Memories</option><option value="fact">Observations</option>
      </select><Rows entries={entries} go={go}/></>;
  } else if (path==="/library") {
    content = <><h1>{title}</h1>{(["chapter","map","handout"] as Kind[]).map(k=>{
      const entries=roots.filter(e=>e.kind===k); return entries.length>0 && <section key={k}><h2>{labels[k]}</h2><Rows entries={entries} go={go}/></section>;
    })}{!roots.some(e=>["chapter","map","handout"].includes(e.kind)) && <p>Nothing recorded yet.</p>}</>;
  } else content = <><h1>Page unavailable</h1><button onClick={()=>go("/")}>Go home</button></>;
  return <JournalFrame character={feed.character} toolbar={toolbar} nav={<Tabs path={path} go={go}/>}>
    {notice && <div className="notice" role="status"><NavLink to={entryPath(notice)} go={go}>New journal entry · {notice.title}</NavLink></div>}
    <main id="journal-main">{content}</main>
    {!props.readOnly && switchCharacter && <footer className="journal-footer"><button className="text-button" onClick={switchCharacter}>Switch character</button></footer>}
  </JournalFrame>;
}
