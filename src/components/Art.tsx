"use client";
import { useId } from "react";
import Image from "next/image";
import type { Kind, Character } from "@/lib/journal";

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    home: <><path d="m3 11 9-8 9 8M5 10v10h14V10M9 20v-7h6v7"/><path d="M16 5V3h3v5"/></>,
    threads: <><path d="M5 4c-3 3 1 6 7 8s10 5 7 8-6-1-8-5S2 7 5 4Z"/><path d="M19 4c3 3-1 6-7 8S2 17 5 20s6-1 8-5 9-8 6-11Z"/></>,
    world: <><path d="m2 19 7-12 4 6 3-9 7 15H2Z"/><path d="m6 12 3 2 2-4m3 1 2 2 2-3"/></>,
    journal: <><path d="M12 6c-3-3-7-3-10-2v14c4-1 7 0 10 3 3-3 6-4 10-3V4c-3-1-7-1-10 2Zm0 0v15"/><path d="M5 8c2 0 4 1 5 2m4 0c2-1 3-2 5-2"/></>,
    library: <><path d="m3 7 13-4 6 4-13 5-6-4Zm0 5 6 4 13-5M3 16l6 4 13-5M9 12v4m0 0v4"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></>,
    back: <path d="m15 4-8 8 8 8"/>,
    close: <path d="m5 5 14 14M19 5 5 19"/>,
    leaf: <><path d="M4 21C9 12 14 8 21 3 21 13 14 20 6 19"/><path d="m8 16 1-5m3 2 1-6m2 3 4 1m-9 4 5 1"/></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Mountains() {
  return <g stroke="#62564b" strokeWidth="1.3" strokeLinejoin="round">
    <path fill="#a7a49a" d="m0 102 36-43 14 12 40-54 32 44 23-29 36 43 37-51 36 40 30-46 42 48 34 35v40H0Z"/>
    <path fill="#e6ddc8" d="m36 59 14 12 40-54 32 44-16-8-9 8-9-25-16 24-8-4-14 23Zm109-27 36 43-14-7-12-17-7 7-5-12-14 15Zm73-8 36 40-15-6-11-13-9 10-5-16-18 23Zm66-6 42 48-20-8-12-17-7 9-7-15-14 18Z"/>
    <g fill="none" opacity=".68" strokeWidth=".8">
      <path d="m90 25-7 25-16 23m24-40 7 36 18 22m-37-34-8 23-19 19m95-58 8 24 20 22m43-53-7 24-15 23m23-35 9 27 17 20m39-65-9 26-16 24m26-43 9 26 20 25"/>
      <path d="m15 99 34-26m-22 29 30-20m46-14 20 26m-12-22 24 27m97-39 18 28m-4-21 18 22m44-20 29 24"/>
    </g>
  </g>;
}
function Pine({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'} stroke="#4d5041" strokeWidth="1" strokeLinejoin="round">
    <path fill="#67705a" d="M0 0-5 12-2 11-10 22-5 20-15 34-7 31-19 45 0 42 18 45 8 32 14 34 5 20 10 22 2 10 5 12Z"/>
    <path d="M0 9v42m0-27-8 8m8-13 7 8m-7 9-12 6m12-10 11 9" fill="none"/>
  </g>;
}
function Wolf({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return <g transform={'translate('+x+' '+y+') scale('+scale+')'} stroke="#4b4137" strokeWidth="1.25" strokeLinejoin="round">
    <path fill="#a7a69a" d="m7 66 7-20 8-12 2-24 14 13 12-2 13-18 1 26 12 11 13 7-4 7-16 2-8 12-4 15-44 1Z"/>
    <path fill="#ddd7c4" d="m22 38 13-8 7 4-9 9 13-3 13 3 11 6 15 3-13 4-11 10-9 18-31 2 9-17-10 4 7-12-10 4Z"/>
    <path fill="#766d60" d="m27 15 9 11-10 5Zm34-5-7 16 8 5Z"/>
    <path fill="#3f352c" d="m82 46 8 2-5 5-7-3Z"/>
    <path fill="#322a23" d="m56 36 4 1-3 2Z"/>
    <g fill="none" strokeWidth=".65" opacity=".72">
      <path d="m28 8 6 14m23-13-5 13m-21 13-7 8m12-8-9 10m14-5-12 13m15-10-12 16m17-12-13 21m17-17-10 20m15-18-8 16m15-17-9 17m9-24 7 3m-5-7 8 4m-19-16 7 3m-14-7 7 2"/>
    </g>
    <path d="m51 36 8-2 4 3m-8-1 3 3m7 17 10 1M32 48l-9 10m16-9-9 14m14-9-7 15m13-10-7 17m12-10-5 15" fill="none"/>
  </g>;
}
export function HeroArt({ character }: { character: Character }) {
  const id = useId().replace(/:/g, "");
  if (character === "leafland") return <Image className="hero-art painted-hero" src="/art/leafland-field.webp" width={1100} height={733} alt="Leafland and two dire wolves in a mountain pass" unoptimized priority />;
  const cloak = { leafland: "#52664a", grug: "#725747", galador: "#536a83", balasar: "#945540" }[character];
  return <svg className="hero-art" viewBox="0 0 360 210" role="img" aria-label="An illustrated traveler in a mountain landscape">
    <defs>
      <linearGradient id={id+"sky"} x2="0" y2="1"><stop stopColor="#d4d7cb"/><stop offset="1" stopColor="#ede0c6"/></linearGradient>
      <linearGradient id={id+"cloak"} x2="1" y2="1"><stop stopColor={cloak}/><stop offset="1" stopColor="#343a2d"/></linearGradient>
      <linearGradient id={id+"fade"} x2="0" y2="1"><stop offset=".78" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient>
      <mask id={id+"mask"}><rect width="360" height="210" fill={'url(#'+id+'fade)'}/></mask>
    </defs>
    <g mask={'url(#'+id+'mask)'}>
      <path fill={'url(#'+id+'sky)'} d="M0 23Q35 7 70 19T144 15 220 12 290 18 360 12V210H0Z"/>
      <g transform="translate(0 4) scale(1 .98)"><Mountains/></g>
      <path d="M0 113q39-23 74-3t63-4 74 7 81-11 68 1v107H0Z" fill="#989783" stroke="#686453"/>
      {Array.from({length:20},(_,i)=><Pine key={i} x={i*20-8} y={92+((i*17)%19)} scale={.42+(i%4)*.12}/>)}
      <path d="M0 153q33-12 66-5t79-4 74 10 80-9 61 2v63H0Z" fill="#8e8971"/>
      <g stroke="#45392d" strokeWidth="1.6" strokeLinejoin="round">
        <path fill={'url(#'+id+'cloak)'} d="M42 204q8-46 27-64l27-15 34 4 23 13q28 12 38 64Z"/>
        <path fill={cloak} d="m74 139 25-17 34 4 25 21-29-7-21 18-20-16-35 38Z"/>
        <path fill="#be9b78" d="m103 115 4 20 15 8 12-16-5-18Z"/>
        <path fill="#c6a382" d="M92 70q11-19 34-13 20 5 18 25l6 14 8 8-12 4-1 12-15 8-21-10-13-23Z"/>
        <path fill="#514436" d="M94 103Q78 82 90 62q11-18 34-15 19 2 25 20-17-4-31 6l-8 24-7-7-3 18Z"/>
        <path fill="#554337" d="M100 84q-8 10-5 24l-7 11 6 10-7 13 6 12 8-13-3-10 7-12-4-16Z"/>
        <path fill="none" d="m117 85 9-4 7 3m-8 2 5 1m9 23 7 1m-34-12 2 12 10 11M92 71q7-13 24-17m-19 22q10-16 26-20"/>
        <path fill="none" stroke="#b2a180" d="m68 160-12 42m23-50-10 51m19-47-6 49m28-47-9 46m35-52 12 52m-4-55 24 54m-9-49 22 46"/>
        <g fill="none" stroke="#302b23" strokeWidth=".75" opacity=".7">
          <path d="m101 59q15-10 30-3m-33 10q15-14 32-9m-27 12q12-13 27-10m-33 19q6-10 15-15m-16 29 7-12m-9 25 6-11m-6 22 7-12m-7 23 7-10m16-22q-5 8 0 13m20-10 5 2m-18-9 5 2m-47 59q-13 16-20 37m28-37q-11 18-15 40m28-38q-8 16-9 37m31-36 7 36m8-33 11 31m-6-39 19 37"/>
        </g>
        <circle cx="120" cy="151" r="7" fill="#ac9360"/><path d="m120 146 2 5-2 5-2-5Z" fill="#5b513a"/>
        <path fill="#766044" d="m36 208 14-130 5 1-12 130Z"/>
        <path fill="#766044" d="M50 84q-13-17-4-31 8-11 20-7 12 6 6 18-4 10-14 8 8-5 7-12-3-8-9-5-7 4-5 15l5 13Z"/>
      </g>
      <Wolf x={207} y={106} scale={1.1}/><Wolf x={271} y={137} scale={.85}/>
      <g stroke="#4a4034" opacity=".5" strokeWidth=".8" fill="none">
        {Array.from({length:22},(_,i)=><path key={i} d={'M'+(i*17)+' '+(195+(i%3)*3)+'l14 -5'}/>)}
      </g>
    </g>
  </svg>;
}
export function Vignette({ kind, title = "" }: { kind: Kind; title?: string }) {
  const art = kind === "thread" ? (/cup/i.test(title) ? "cup" : /lantern/i.test(title) ? "lantern" : "mountains") :
    kind === "creature" ? "wolves" : kind === "person" ? "portrait" : null;
  if (art) return <Image className="vignette painted-vignette" src={"/art/"+art+".webp"} width={440} height={380} alt="" unoptimized />;
  const cup = kind === "thread" && /cup/i.test(title);
  const lamp = kind === "thread" && /lantern/i.test(title);
  return <svg className="vignette" viewBox="0 0 110 75" aria-hidden="true" fill="none" stroke="#584737" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    {cup ? <><path fill="#d7c5a2" d="M18 25q18-10 48-2l-6 25q-5 12-23 12T19 43Z"/><ellipse cx="42" cy="24" rx="24" ry="7" fill="#b7a484"/><path d="m42 18-6 13 9 7-8 10 5 12m17-30q23-4 17 12l-12 7m-37-6 6 4m-9-11 4 3"/><path d="m75 58 12-4 8 4-9 5Z" fill="#cbb895"/></> :
    lamp ? <><path d="M40 20q-2-18 15-18t16 18"/><path fill="#c8b38d" d="m35 22 19-9 22 9-6 3-31 1Z"/><path fill="#e8d7af" d="m39 26 4 30 23 1 5-32Z"/><path d="m43 28 23 28m2-28L43 55m-2 3 26 1 6 6H36Z"/><path d="M52 48q-4-8 4-16 9 10 3 17Z"/></> :
    kind === "creature" ? <><Wolf x={5} y={10} scale={.68}/><Wolf x={51} y={22} scale={.55}/></> :
    kind === "map" ? <><path fill="#d9c59e" d="m14 17 77-8 5 48-78 9Z"/><path d="m15 17q-10 1-6 11l4 28q1 9 8 9m65-52 6 43m-66-9 14-17 8 8 10-18 18 19m-40 15 15-7 11 4 15-9m-3-9 8 8m0-9-8 9"/></> :
    kind === "chapter" || kind === "session" ? <><path fill="#d9c7a6" d="M12 22q24-8 42 5 18-13 43-6v37q-24-6-43 6-19-12-42-6Z"/><path d="M54 27v37M19 29q16-4 29 4m-29 2q16-4 29 4m-29 2q16-4 29 4m12-12q14-8 30-5m-30 11q14-8 30-5m-30 11q14-8 30-5"/></> :
    kind === "person" ? <><path fill="#c7b795" d="M24 64q4-18 19-20l20-1q19 3 24 21Z"/><path fill="#d1b18d" d="M42 24q0-15 14-15t15 17l-3 14-12 10-12-11Z"/><path fill="#76644c" d="M41 30q-7-22 14-24 17-2 19 17l-14-5-17 13Z"/><path d="m49 30 5-1m8 0 5 1m-14 10 9 1m-22 8 13 12 15-12"/></> :
    <><g transform="translate(4 0) scale(.29 .5)"><Mountains/></g><Pine x={20} y={43} scale={.38}/><Pine x={90} y={39} scale={.46}/></>}
    <path d="m7 68 24-3m47 3 25-4m-70 5 20-2" opacity=".45" strokeWidth=".8"/>
  </svg>;
}

export function Sprig({ className = "" }: { className?: string }) {
  return <svg className={className} viewBox="0 0 90 50" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
    <path d="M3 45Q40 37 83 5M15 41q-4-9-10-13 12 1 17 11m2-4q-4-11-10-17 13 4 17 14m3-5q-3-12-8-19 12 5 15 15m4-5q0-10-2-16 9 6 8 12m5-4q2-7 8-10l-2 7M23 39q9 3 18-3-9-3-15 0m13-8q11 3 19-4-9-1-15 1m11-8q11 2 20-5-9-1-15 2"/>
    <path d="m9 32 11 8m-1-16 10 9m1-18 9 12m8-16 4 8m-20 18 8-1m8-10 8-1m8-10 7-2" opacity=".65"/>
  </svg>;
}
export function LandscapeArt() {
  return <Image className="landscape-art" src="/art/stone-gate.webp" width={1000} height={520} alt="An illustrated stone gate in a snowy mountain pass" unoptimized />;
}
