"use client";

import {useEffect,useRef} from "react";

// Cache only the public species artwork already referenced by the collection.
// Leave trainer photos, authenticated requests and other hosts to the browser.
const art=/^https:\/\/raw\.githubusercontent\.com\/PokeAPI\/sprites\/master\/sprites\/pokemon\/other\/official-artwork\/\d{1,4}\.png$/;
const name="pe-art-v1";
const limit=80;

export function Artwork({src,size,failed}:{src:string;size:number;failed:()=>void}){
  const ref=useRef<HTMLImageElement>(null);
  useEffect(()=>{
    const img=ref.current;
    if(!img)return;
    const controller=new AbortController();
    let objectURL="";
    const fallback=()=>{if(!controller.signal.aborted)img.src=src;};
    async function display(){
      try{
        if(!art.test(src)||!("caches" in window))return fallback();
        const cache=await caches.open(name);
        let response=await cache.match(src);
        if(!response){
          response=await fetch(src,{signal:controller.signal,credentials:"omit",referrerPolicy:"no-referrer"});
          if(!response.ok||!response.headers.get("content-type")?.startsWith("image/"))return fallback();
          const copy=response.clone();
          void cache.put(src,copy).then(async()=>{
            const keys=await cache.keys();
            await Promise.all(keys.slice(0,Math.max(0,keys.length-limit)).map(key=>cache.delete(key)));
          }).catch(()=>{});
        }
        const blob=await response.blob();
        if(controller.signal.aborted)return;
        objectURL=URL.createObjectURL(blob);
        img!.src=objectURL;
      }catch{fallback();}
    }
    let observer:IntersectionObserver|undefined;
    if("IntersectionObserver" in window){
      observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting)){observer?.disconnect();void display();}
      },{rootMargin:"180px"});
      observer.observe(img);
    }else void display();
    return ()=>{controller.abort();observer?.disconnect();if(objectURL)URL.revokeObjectURL(objectURL);};
  },[src]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" alt=""
    onError={e=>{if(e.currentTarget.src.startsWith("blob:"))e.currentTarget.src=src;else failed();}}/>;
}
