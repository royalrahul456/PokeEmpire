"use client";

import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { soundscape } from "@/lib/soundscape";
import { saved, remember } from "./TrainerExtras";
import { getTelegramWebApp, triggerTelegramHaptic } from "@/lib/telegram";
import { Volume2, VolumeX, ChevronDown, SlidersHorizontal } from "lucide-react";

// Offsets and durations in the local mono sound file, in seconds.
const cues = { tap: [0, 0.14], slide: [0.2, 0.36], reveal: [0.6, 0.92] } as const;
type Cue = keyof typeof cues;

function createSounds() {
  let context: AudioContext | undefined;
  let buffer: Promise<AudioBuffer> | undefined;
  let bytes: Promise<ArrayBuffer> | undefined;
  let source: AudioBufferSourceNode | undefined;
  let request = 0;
  let disposed = false;

  function load() {
    return fetch("/interface.wav").then(response => {
      if (!response.ok) throw new Error("Sound effects unavailable");
      return response.arrayBuffer();
    });
  }

  function stop() {
    request++;
    source?.stop();
    source = undefined;
  }

  return {
    preload() {
      bytes ??= load();
      bytes.catch(() => { bytes = undefined; });
    },
    async play(cue: Cue, volume = 55) {
      if (disposed || document.hidden || !window.AudioContext) return;
      const id = ++request;
      const started = performance.now();
      try {
        // Unlock audio synchronously during the user's first interaction.
        const ctx = context ??= new AudioContext();
        if (ctx.state !== "running") await ctx.resume();
        if (id !== request || disposed) return;
        buffer ??= (bytes ?? load()).then(data => ctx.decodeAudioData(data));
        const decoded = await buffer;
        if (id !== request || document.hidden || performance.now() - started > 350) return;
        source?.stop();
        source = ctx.createBufferSource();
        const level = ctx.createGain();
        level.gain.value = volume * .008;
        source.buffer = decoded;
        source.connect(level).connect(ctx.destination);
        const [offset, length] = cues[cue];
        source.start(0, offset, length);
      } catch {
        // Some webviews disallow audio. Keep the controls usable.
        buffer = undefined;
        bytes = undefined;
      }
    },
    stop,
    dispose() {
      disposed = true;
      stop();
      void context?.close().catch(() => {});
    },
  };
}

function readPreference(key: string) {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}

function savePreference(key: string, enabled: boolean) {
  try {
    localStorage.setItem(key, enabled ? "on" : "off");
  } catch {
    // Session-only settings in restricted storage environments.
  }
}

type Levels={music:number;air:number;volume:number};
interface Preferences {
  lite:boolean;
  toggleLite:()=>void;
  levels: Levels;
  adjust: (key:keyof Levels,n:number)=>void;
  weather:string;
  climate:(mode:string)=>void;

  sound: boolean;
  motion: boolean;
  toggleSound: () => void;
  toggleMotion: () => void;
}

const Settings = createContext<Preferences | null>(null);

export function SoundToggle() {
  const prefs = useContext(Settings);
  if (!prefs) return null;
  return (
    <button className="theme-toggle sound-toggle" aria-label="Sound effects" aria-pressed={prefs.sound}
      title={prefs.sound ? "Mute sound effects" : "Enable sound effects"} onClick={prefs.toggleSound}>
      {prefs.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
    </button>
  );
}

function DisplaySettings({prefs}:{prefs:Preferences}) {
  const tg=getTelegramWebApp();
  const [full,setFull]=useState(!!tg?.isFullscreen);
  const [haptic,setHaptic]=useState(()=>saved("haptics")!=="off");
  const [warning,warn]=useState("");
  useEffect(()=>{
    const update=()=>setFull(!!tg?.isFullscreen);
    const fail=()=>warn("Fullscreen unavailable on this device.");
    tg?.onEvent?.("fullscreenChanged",update);
    tg?.onEvent?.("fullscreenFailed",fail);
    return ()=>{tg?.offEvent?.("fullscreenChanged",update);tg?.offEvent?.("fullscreenFailed",fail);};
  },[tg]);
  return <details className="pe-pane">
    <summary data-sound="tap"><SlidersHorizontal size={18}/> Sound & display <ChevronDown size={16} className="disclose"/></summary>
    <div className="pe-stack">
      <label>Sky
        <select value={prefs.weather} onChange={e=>prefs.climate(e.target.value)}>
          <option value="auto">Automatic · local time & season</option>
          <option value="clear">Clear</option><option value="rain">Rain</option>
          <option value="snow">Snow</option><option value="sunset">Sunset</option>
        </select>
      </label>
      {(["volume","music","air"] as const).map(k=><label key={k} className="volume">
        {k==="music"?"Music":k==="air"?"Ambience":"Effects"}<input type="range" min="0" max="100" step="5"
          value={prefs.levels[k]} onChange={e=>prefs.adjust(k,Number(e.target.value))}/>{prefs.levels[k]}%
      </label>)}
      <small>Music and ambience play after a tap and pause when you leave the app.</small>
      <button aria-pressed={prefs.lite} onClick={prefs.toggleLite}>Low power · {prefs.lite?"On":"Off"}</button>
      {tg?.HapticFeedback&&<button aria-pressed={haptic} onClick={()=>{
        remember("haptics",haptic?"off":"on");setHaptic(!haptic);if(!haptic)triggerTelegramHaptic("light");
      }}>Haptics · {haptic?"On":"Off"}</button>}
      {tg?.requestFullscreen && tg.exitFullscreen && tg.isVersionAtLeast?.("8.0") &&
        <button onClick={()=>{try {warn(""); if(full)tg.exitFullscreen?.();else tg.requestFullscreen?.();}catch{warn("Fullscreen unavailable.");}}}>
          {full?"Exit fullscreen":"Open fullscreen"}
        </button>}
      {warning&&<small>{warning}</small>}
    </div>
  </details>;
}

function localSky() {
  const date=new Date(),month=date.getMonth(),hour=date.getHours();
  if(hour>=17&&hour<20) return "sunset";
  if(month===11||month<2) return "snow";
  return month>=5&&month<=8?"rain":"clear";
}

export function EffectsSettings() {
  const prefs = useContext(Settings);
  if (!prefs) return null;
  return (
    <><div className="effects-settings">
      <button role="switch" aria-checked={prefs.sound} onClick={prefs.toggleSound}>
        Sound effects <span />
      </button>
      <button role="switch" disabled={prefs.lite} aria-checked={prefs.motion&&!prefs.lite} onClick={prefs.toggleMotion} data-sound="tap">
        Animations <span />
      </button>
    </div><DisplaySettings prefs={prefs}/></>
  );
}

export function TrainerShell({ children, view }: { children: ReactNode; view: string }) {
  const [lite,setLite]=useState(()=>{
    const setting=saved("lite");
    if(setting)return setting==="on";
    if(typeof navigator==="undefined")return false;
    const memory=(navigator as Navigator & {deviceMemory?:number}).deviceMemory;
    return (memory??8)<=4 || (navigator.hardwareConcurrency||8)<=4;
  });
  function toggleLite(){setLite(!lite);remember("lite",lite?"off":"on");}
  const [weather,setWeather]=useState(()=>saved("sky","clear"));
  const [sky,updateSky]=useState(localSky);
  const [levels,setLevels]=useState<Levels>(()=>({
    volume:Number(saved("volume","55")),music:Number(saved("music","0")),air:Number(saved("air","0"))
  }));
  const mixer=useRef<ReturnType<typeof soundscape>|null>(null);
  useEffect(()=>{
    const engine=soundscape();mixer.current=engine;
    const pause=()=>{
      document.documentElement.toggleAttribute("data-paused",document.hidden);
      if(document.hidden)engine.stop();else updateSky(localSky());
    };
    pause();
    document.addEventListener("visibilitychange",pause);
    const tick=setInterval(()=>updateSky(localSky()),60000);
    return ()=>{document.documentElement.removeAttribute("data-paused");clearInterval(tick);engine.dispose();mixer.current=null;document.removeEventListener("visibilitychange",pause);};
  },[]);
  function adjust(key:keyof Levels,n:number){
    const next={...levels,[key]:n};
    setLevels(next);remember(key,String(n));
    mixer.current?.update(next.music,next.air);
    if(key==="volume"&&sound)void effects.current?.play("tap",n);
  }
  function climate(mode:string){setWeather(mode);remember("sky",mode);}
  const [sound, setSound] = useState(() => readPreference("pokeempire_sound"));
  const [motion, setMotion] = useState(() => readPreference("pokeempire_motion"));
  const effects = useRef<ReturnType<typeof createSounds> | null>(null);

  useEffect(() => {
    const player = createSounds();
    effects.current = player;
    const onVisibility = () => { if (document.hidden) player.stop(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      player.dispose();
      effects.current = null;
    };
  }, []);

  useEffect(() => {
    if (sound) effects.current?.preload();
    else effects.current?.stop();
  }, [sound]);

  const toggleSound = () => {
    if (!sound) void effects.current?.play("reveal",levels.volume);
    setSound(!sound);
    savePreference("pokeempire_sound", !sound);
  };

  const toggleMotion = () => {
    setMotion(!motion);
    savePreference("pokeempire_motion", !motion);
  };

  const onClick = (event: MouseEvent) => {
    if(levels.music||levels.air)mixer.current?.update(levels.music,levels.air);
    if (!sound || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>("[data-sound]");
    const cue = control?.dataset.sound;
    if (!control || control.matches(":disabled, [aria-current]")) return;
    if (cue === "reveal" && control.closest("details[open]")) void effects.current?.play("tap",levels.volume);
    else if (cue === "tap" || cue === "slide" || cue === "reveal") void effects.current?.play(cue,levels.volume);
  };

  return (
    <Settings.Provider value={{ lite,toggleLite,levels, adjust, weather, climate, sound, motion, toggleSound, toggleMotion }}>
      <div className="trainer-shell relative" data-view={view} data-sky={weather==="auto"?sky:weather} data-lite={lite} data-motion={motion&&!lite} onClickCapture={onClick}>
          <div className="night-sky" aria-hidden="true">
            <i /><i /><i />
            <svg className="horizon" viewBox="0 0 1200 440" preserveAspectRatio="none" focusable="false">
              <path fill="var(--peaks)" d="M0 86 78 121 184 40 249 98 280 89 408 173 469 145 503 156 615 96 659 122 697 100 759 136 903 51 968 93 1080 18 1200 98V440H0Z" />
              <path fill="white" opacity=".38" d="M127 84 184 40 245 95 193 72 174 88 178 68ZM838 90 903 51 959 88 908 71 914 83 886 73ZM1000 72 1080 18 1170 78 1090 48 1065 63 1076 43Z" />
              <path fill="var(--ridge)" d="M0 72Q83 89 192 169T442 239Q528 235 647 195T855 170L991 104 1057 116 1200 56V440H0Z" />
              <path fill="var(--valley)" d="M0 151Q108 175 210 227T465 294Q627 300 751 234T956 190Q1090 190 1200 121V440H0Z" />
              <path fill="var(--near)" d="M0 211Q190 308 362 335T720 306Q1065 244 1200 184V440H0Z" />
            </svg>
            <div className="sky-weather"/>
          </div>
        {children}
      </div>
    </Settings.Provider>
  );
}
