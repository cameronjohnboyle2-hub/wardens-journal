"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

// Private media uses the authenticated same-origin stream. It must bypass image optimization.
function PrivateImage({src,alt}:{src:string;alt:string}) {
  const [failed,setFailed]=useState(false);
  if(failed) return <p role="status">This illustration is unavailable.</p>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} onError={()=>setFailed(true)}/>;
}
export function MediaViewer({src,alt,mime,children}:{src?:string;alt:string;mime?:string;children?:ReactNode}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const [zoom,setZoom]=useState(1);
  const [open,setOpen]=useState(false);
  useEffect(()=>{if(open && !dialog.current?.open) dialog.current?.showModal();},[open]);
  function close() {setOpen(false);setZoom(1);trigger.current?.focus();}
  if(src && mime==="application/pdf") return <p><a href={src}>Download PDF · {alt}</a></p>;
  const media=src?<PrivateImage key={src} src={src} alt={alt}/>:children;
  return <section className="media-viewer" aria-label={alt}>
    <div className="media-inline">{media}</div>
    <button ref={trigger} onClick={()=>setOpen(true)}>View fullscreen</button>
    <dialog ref={dialog} className="media-dialog" onClose={close}>
      <header><strong>{alt}</strong><button onClick={()=>dialog.current?.close()}>Close</button></header>
      <div className="zoom-actions"><button disabled={zoom<=1} onClick={()=>setZoom(z=>Math.max(1,z-.5))}>Zoom out</button>
        <span role="status">{Math.round(zoom*100)}%</span>
        <button disabled={zoom>=4} onClick={()=>setZoom(z=>Math.min(4,z+.5))}>Zoom in</button></div>
      <div className="media-pan" tabIndex={0} aria-label="Scrollable illustration">
        <div style={{width:zoom*100+"%"}}>{open && (src?<PrivateImage key={src+"-full"} src={src} alt={alt}/>:children)}</div>
      </div>
    </dialog>
  </section>;
}
export function ChapterReader({body,id,positions}:{body:string;id:string;positions:Map<string,number>}) {
  const ref=useRef<HTMLDivElement>(null);
  const [resume,setResume]=useState(()=>positions.get(id)??0);
  useEffect(()=>{
    const el=ref.current;
    if(!el)return;
    const pane=el.closest<HTMLElement>(".preview-window");
    const target:HTMLElement|Window=pane??window;
    const track=()=>{
      const top=pane?pane.getBoundingClientRect().top:0;
      const offset=Math.max(0,top-el.getBoundingClientRect().top);
      if(offset>0) positions.set(id,offset);
    };
    target.addEventListener("scroll",track,{passive:true});
    return ()=>target.removeEventListener("scroll",track);
  },[id,positions]);
  function go() {
    const el=ref.current;if(!el)return;
    const pane=el.closest<HTMLElement>(".preview-window");
    if(pane) pane.scrollBy(0,el.getBoundingClientRect().top-pane.getBoundingClientRect().top+resume);
    else window.scrollBy(0,el.getBoundingClientRect().top+resume);
    setResume(0);
  }
  return <div ref={ref}>{resume>0 && <button onClick={go}>Resume reading</button>}<p className="chapter-body">{body}</p></div>;
}
