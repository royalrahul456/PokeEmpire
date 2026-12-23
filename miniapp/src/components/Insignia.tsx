"use client";

import { useId, type CSSProperties } from "react";
import { Check, ChevronDown, LockKeyhole } from "lucide-react";
import { findCrest } from "@/lib/crests";
import { TelegramAnimatedEmoji } from "./TelegramAnimatedEmoji";

// Original heraldic silhouettes in a common 100-unit coordinate system.
const marks: Record<string, string> = {
  dragon: "M25 74Q12 48 46 42L30 34 50 29 38 16 61 26 76 18 69 36 81 49 75 59 58 51Q36 55 63 70L48 82 31 62ZM57 36L64 43 67 38Z",
  strawhat: "M25 69L37 60 25 52 32 50 50 58 68 50 75 52 63 60 75 69 70 74 50 65 30 74ZM18 45Q22 40 30 40Q34 20 50 20T70 40Q80 41 82 45Q50 56 18 45ZM33 37V42H67V37Z",
  phoenix: "M50 82L44 64 26 70 39 56 20 49 34 47 14 22 42 38 50 17 60 27 54 29 56 42 86 22 66 47 80 49 61 56 74 70 56 64Z",
  crown: "M20 32L39 43 50 20 61 43 80 32 69 61H31ZM31 65H69V72H31ZM50 40L45 49 50 56 55 49Z",
  lightning: "M53 17H76L55 43H72L32 82 44 55H26Z",
  samurai: "M17 18L42 37 50 26 58 37 83 18 74 40 65 45 76 63 62 59 50 78 38 59 24 63 35 45 26 40ZM32 46L40 56 48 54ZM68 46L60 56 52 54ZM44 63L50 70 56 63Z",
  jedi_blue: "M50 14L66 43 50 78 34 43ZM23 30L29 46 40 71 20 46ZM77 30L71 46 60 71 80 46ZM50 31L43 44 50 60 57 44Z",
  wolf: "M21 19L41 32 50 26 59 32 79 19 73 46 79 60 63 61 50 79 37 61 21 60 27 46ZM30 40L40 55 47 52ZM70 40L60 55 53 52ZM43 61L50 70 57 61Z",
  shield: "M50 19L76 29Q75 62 50 79Q25 62 24 29ZM50 29L34 36Q36 56 50 66Z",
  skull: "M36 69V61Q22 58 24 40C26 12 74 12 76 40Q78 58 64 61V69L57 74V65H54V76H46V65H43V74ZM31 41Q33 58 47 47ZM69 41Q67 58 53 47ZM50 52L45 60H55Z",
  star: "M50 15L59 37 83 39 64 55 70 77 50 64 30 77 36 55 17 39 41 37ZM50 36L44 48 50 56 56 48Z",
  jedi_grey: "M22 20L33 23 68 58 75 51 80 56 73 63 79 70 73 76 66 69 59 76 54 71 61 64 25 30ZM78 20L75 30 59 46 53 40 67 23ZM41 52L47 58 39 65 46 71 41 76 34 69 27 76 21 70 27 63 20 56 25 51 32 58Z",
};

function Jewel({mark, color, name, tier}: {mark: string; color: string; name: string; tier?: number}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const metal = "url(#metal"+id+")";
  const plate = tier === undefined ? "M50 5L91 17V50L80 74 50 96 20 74 9 50V17Z" :
    "M50 5L86 25V65L50 92 14 65V25Z";
  return (
    <svg className="insignia" viewBox="0 0 100 100" role="img" aria-label={name} focusable="false"
      style={{"--jewel": color} as CSSProperties}>
      <defs>
        <clipPath id={"cut"+id}><path d={plate}/></clipPath>
        <linearGradient id={"glint"+id}>
          <stop stopColor="white" stopOpacity="0"/>
          <stop offset=".55" stopColor="white" stopOpacity=".58"/>
          <stop offset="1" stopColor="white" stopOpacity="0"/>
        </linearGradient>
        <linearGradient id={"metal"+id} x2=".36" y2="1">
          <stop stopColor="#fff"/><stop offset=".32" stopColor="#ffdd85"/>
          <stop offset=".57" stopColor="#fffbcc"/><stop offset="1" stopColor="#c67d29"/>
        </linearGradient>
        <radialGradient id={"gem"+id} cx=".46" cy=".2" r=".83">
          <stop stopColor={color}/><stop offset=".58" stopColor={color} stopOpacity=".55"/>
          <stop offset="1" stopColor="#060c25"/>
        </radialGradient>
      </defs>
      <path d={plate} fill="#06102c" stroke="#05122b" strokeWidth="7" />
      <path d={plate} fill={"url(#gem"+id+")"} stroke={metal} strokeWidth="4" />
      <path d={plate} transform="translate(6 6) scale(.88)" fill="none" stroke="#fffa" />
      <path d="M17 25L50 13 83 25 50 83Z" fill="#fff" opacity=".09"/>
      <path d={marks[mark]} stroke="#100d27" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke" fill={metal} fillRule="evenodd" />
      {tier !== undefined && tier >= 2 && <path fill={metal} d="M0 31L18 42 21 57 4 46 16 49ZM100 31L82 42 79 57 96 46 84 49Z"/>}
      <g clipPath={"url(#cut"+id+")"}>
        <path className="insignia-sheen" d="M-78 100L-40 0H-6L-44 100Z" fill={"url(#glint"+id+")"}/>
      </g>
      <path className="insignia-spark" fill="white" d="M50 0L53 7 60 9 53 11 50 18 47 11 40 9 47 7Z"/>
    </svg>
  );
}

export function GuildCrest({flag}: {flag?: string | null}) {
  const crest = findCrest(flag || "shield");
  return crest ? <Jewel key={crest.id} mark={crest.id} {...crest}/> : <TelegramAnimatedEmoji emoji={flag} size="sm"/>;
}

const tiers = [
  {name:"Bronze", wins:0, color:"#c47b54", mark:"shield"},
  {name:"Silver", wins:5, color:"#b5d4ef", mark:"jedi_grey"},
  {name:"Gold", wins:15, color:"#ffb727", mark:"lightning"},
  {name:"Platinum", wins:30, color:"#00c8ac", mark:"wolf"},
  {name:"Diamond", wins:50, color:"#249eff", mark:"jedi_blue"},
  {name:"Master", wins:80, color:"#ad5fff", mark:"phoenix"},
  {name:"Champion", wins:120, color:"#ef3661", mark:"crown"},
];

export function RankPath({wins = 0, expanded = false}: {wins?: number; expanded?: boolean}) {
  const count = Number.isFinite(wins) ? Math.max(0, Math.floor(wins)) : 0;
  const index = tiers.filter(t => count >= t.wins).length - 1;
  const current = tiers[index], next = tiers[index+1];
  const remaining = next ? next.wins-count : 0;
  const hint = next ? `${remaining} more ${remaining === 1 ? "win" : "wins"} to ${next.name}` : "Highest rank reached";
  return <details className="rank-path" open={expanded} style={{"--tier": current.color} as CSSProperties}>
    <summary data-sound="reveal">
      <Jewel key={current.name} {...current} tier={index}/>
      <span>
        <small>Battle rank · {count} {count === 1 ? "win" : "wins"}</small>
        <strong>{current.name}</strong>
        <progress key={index} aria-label="Rank progress" aria-valuetext={hint} max={next ? next.wins-current.wins : 1} value={next ? count-current.wins : 1}/>
        <small>{hint}</small>
      </span>
      <ChevronDown className="disclose" size={19}/>
    </summary>
    <ol aria-label="Rank path">
      {tiers.map((t,i)=><li key={t.name} aria-current={i===index?"step":undefined} style={{"--step": i} as CSSProperties}>
        <Jewel {...t} tier={i}/><strong>{t.name}</strong><span>{t.wins} wins</span>
        {i===index ? <b>Current</b> : i<index ? <Check aria-label="Reached" size={17}/> : <LockKeyhole aria-label="Locked" size={15}/>}
      </li>)}
    </ol>
  </details>;
}
