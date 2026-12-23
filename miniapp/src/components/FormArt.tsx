"use client";
import {useEffect,useRef,useState} from "react";
import {apiFetch} from "@/lib/api";
import type {Media} from "@/lib/dailyArt";

const reasons:Record<string,string>={
  missing:"Artwork not found.",changed:"Artwork changed. Refresh the gallery.",
  configuration:"Media bot unavailable.",file_id:"Telegram rejected this file ID.",
  size:"File exceeds Telegram’s download limit.",unsupported:"Unsupported media format.",
  database:"Gallery database unavailable.",busy:"Telegram is busy. Try again shortly.",
  telegram:"Couldn’t reach Telegram.",download:"Telegram download failed.",path:"No download path.",
  session:"Reopen the app in Telegram.",timeout:"Download timed out.",
  format:"Your device couldn’t display this file.",network:"Couldn’t load the preview."
};

export function FormArt({media,preview=false,onReady,fallback}:{media:Media;preview?:boolean;onReady?:()=>void;fallback?:React.ReactNode}){
  const ref=useRef<HTMLSpanElement>(null);
  const [source,setSource]=useState<Media>();
  const [failure,fail]=useState("");
  const [loaded,show]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const node=ref.current;
    if(!node)return;
    const controller=new AbortController();
    let local="",timer:ReturnType<typeof setTimeout>|undefined,disposed=false;
    async function open(){
      if(!media.src.startsWith("/api/shop/art-media?")){
        setSource({src:media.src,kind:media.kind});return;
      }
      timer=setTimeout(()=>controller.abort(),26000);
      try{
        const res=await apiFetch(media.src+(preview?"":"&tile=1"),{signal:controller.signal});
        if(!res.ok){
          const data=await res.json().catch(()=>({}));
          if(!disposed)fail(res.status===401?"session":data?.code||"network");
          return;
        }
        const blob=await res.blob();
        if(disposed)return;
        if(!blob.size||! /^(image|video)\//.test(blob.type)){fail("unsupported");return;}
        local=URL.createObjectURL(blob);
        setSource({src:local,kind:blob.type.startsWith("image/")?"photo":"video"});
      }catch{if(!disposed)fail(controller.signal.aborted?"timeout":"network");}
      finally{clearTimeout(timer);}
    }
    let observer:IntersectionObserver|undefined;
    if(!preview && "IntersectionObserver" in window){
      observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting)){observer?.disconnect();void open();}
      });
      observer.observe(node);
    }else void open();
    return ()=>{disposed=true;clearTimeout(timer);observer?.disconnect();controller.abort();if(local)URL.revokeObjectURL(local);};
  },[media.src,media.kind,preview,attempt]);
  function ready(){show(true);onReady?.();}
  if(failure&&fallback)return <>{fallback}</>;
  return <span className="form-art" ref={ref} data-ready={loaded}>
    {failure?<span className="art-failure" role="status">
      {reasons[failure]||reasons.network}
      {preview&&<button onClick={()=>{fail("");show(false);setSource(undefined);retry(n=>n+1);}}>Retry preview</button>}
    </span>:source?source.kind==="video"?
      <video playsInline muted controls={preview} preload="auto" src={source.src} onLoadedData={ready} onError={()=>fail("format")}/>:
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" src={source.src} decoding="async" referrerPolicy="no-referrer" onLoad={ready} onError={()=>fail("format")}/>:null}
  </span>;
}
