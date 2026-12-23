"use client";
import {useEffect,useRef,useState} from "react";
import {apiFetch} from "@/lib/api";
import type {Media} from "@/lib/dailyArt";

export function FormArt({media,preview=false,onReady,fallback}:{media:Media;preview?:boolean;onReady?:()=>void;fallback?:React.ReactNode}){
  const ref=useRef<HTMLSpanElement>(null);
  const [url,setUrl]=useState("");
  const [failed,fail]=useState(false);
  const [loaded,show]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const node=ref.current;
    if(!node)return;
    const controller=new AbortController();
    let local="",timer:ReturnType<typeof setTimeout>|undefined;
    async function open(){
      if(!media.src.startsWith("/api/shop/art-media?")){setUrl(media.src);return;}
      timer=setTimeout(()=>controller.abort(),24000);
      try{
        const res=await apiFetch(media.src,{signal:controller.signal});
        if(!res.ok)throw Error();
        const blob=await res.blob();
        if(controller.signal.aborted)return;
        local=URL.createObjectURL(blob);
        setUrl(local);
      }catch{if(ref.current===node)fail(true);}
      finally{clearTimeout(timer);}
    }
    let observer:IntersectionObserver|undefined;
    if(!preview && "IntersectionObserver" in window){
      observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting)){observer?.disconnect();void open();}
      });
      observer.observe(node);
    }else void open();
    return ()=>{clearTimeout(timer);observer?.disconnect();controller.abort();if(local)URL.revokeObjectURL(local);};
  },[media.src,preview,attempt]);
  function ready(){show(true);onReady?.();}
  if(failed&&fallback)return <>{fallback}</>;
  return <span className="form-art" ref={ref} data-ready={loaded}>
    {failed?preview?<button onClick={()=>{fail(false);setUrl("");retry(n=>n+1);}}>Retry preview</button>:<small>Preview unavailable</small>:
      url?media.kind==="video"?<video playsInline muted controls={preview} preload="auto" src={url} onLoadedData={ready} onError={()=>fail(true)}/>:
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={url} decoding="async" referrerPolicy="no-referrer" onLoad={ready} onError={()=>fail(true)}/>:null}
  </span>;
}
