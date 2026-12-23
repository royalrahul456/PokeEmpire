"use client";

import type {CSSProperties, PointerEvent} from "react";

const palette:Record<string,string> = {
  fire:"#ff672d", grass:"#22bd81", water:"#178fff", electric:"#ffbf15",
  psychic:"#ef5595", ghost:"#9360ef", dragon:"#7868fc", ice:"#31cddd",
  ground:"#c98738", fairy:"#ed84cb", poison:"#b657df", fighting:"#f33443",
  rock:"#b09763", steel:"#7397a9", bug:"#7bb727", flying:"#65b3ee",
  normal:"#938789", dark:"#635883"
};

export function typeLight(types:string[]):CSSProperties {
  const color=(type?:string)=>palette[type?.toLowerCase()??""] ?? "#479ffc";
  return {"--tone":color(types[0]),"--edge":color(types[1]??types[0])} as CSSProperties;
}

function orient(e:PointerEvent<HTMLElement>) {
  const el=e.currentTarget;
  if (el.matches("details[open]") || el.closest('[data-motion="false"]') ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box=el.getBoundingClientRect();
  const clamp=(n:number)=>Math.min(1,Math.max(0,n));
  const x=clamp((e.clientX-box.left)/box.width);
  const y=clamp((e.clientY-box.top)/box.height);
  el.style.setProperty("--pitch", (4-8*y)+"deg");
  el.style.setProperty("--yaw", (7*x-3.5)+"deg");
  el.style.setProperty("--beam", x*100+"%");
  el.dataset.tilt="on";
}
function release(e:PointerEvent<HTMLElement>) {
  delete e.currentTarget.dataset.tilt;
}
export const tilt = {
  onPointerDown:orient,
  onPointerMove:orient,
  onPointerLeave:release,
  onPointerUp:release,
  onPointerCancel:release
};
