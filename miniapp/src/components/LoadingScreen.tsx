"use client";

import Image from "next/image";
import {useEffect,useState,useSyncExternalStore} from "react";

const subscribe=()=>()=>{};
function allowMotion() {
  try { return localStorage.getItem("pe_lite")!=="on" && !["0","false","off"].includes(localStorage.getItem("pokeempire_motion")??""); }
  catch { return true; }
}

const messages={
  connect:"Connecting to Telegram…",
  profile:"Reading your trainer profile…",
  sync:"Syncing your collection…",
};

export function LoadingScreen({stage="connect"}:{stage?:keyof typeof messages}) {
  const [slow,setSlow]=useState(false);
  useEffect(()=>{
    const timer=setTimeout(()=>setSlow(true),6500);
    return ()=>clearTimeout(timer);
  },[]);
  const motion=useSyncExternalStore(subscribe,allowMotion,()=>false);
  return (
    <main className="empire-launch" data-stage={stage} data-motion={motion}>
      <div className="launch-stars" aria-hidden="true"><i/><i/><i/><i/><i/></div>
      <div className="launch-orbit" aria-hidden="true">
        <Image unoptimized priority src="/logo.png" width={160} height={160} alt=""/>
      </div>
      <h1>Poké<b>Empire</b></h1>
      <div className="launch-track" aria-hidden="true"><i/></div>
      <p role="status">{messages[stage]}</p>
      {slow&&<small>Taking longer than usual. Please keep the app open.</small>}
    </main>
  );
}
