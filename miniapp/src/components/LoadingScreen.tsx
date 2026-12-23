"use client";

import Image from "next/image";
import {useSyncExternalStore} from "react";

const subscribe=()=>()=>{};
function allowMotion() {
  try { return localStorage.getItem("pe_lite")!=="on" && !["0","false","off"].includes(localStorage.getItem("pokeempire_motion")??""); }
  catch { return true; }
}

export function LoadingScreen() {
  const motion=useSyncExternalStore(subscribe,allowMotion,()=>false);
  return (
    <main className="empire-launch" data-motion={motion} aria-busy="true">
      <div className="launch-orbit" aria-hidden="true">
        <Image unoptimized priority src="/logo.png" width={104} height={104} alt=""/>
      </div>
      <h1>Poké<b>Empire</b></h1>
      <div className="launch-track" aria-hidden="true"><i/></div>
      <p role="status">Loading your trainer profile…</p>
    </main>
  );
}
