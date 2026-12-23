// A quiet four-bar motif with slow attack and release. Built locally on the
// first gesture. The filtered noise bed and melody have independent levels.
export function soundscape() {
  let ctx:AudioContext|undefined;
  let melody:GainNode, air:GainNode;
  let step=0, next=0;
  let timer:number|undefined;
  function schedule() {
    if(!ctx||ctx.state!=="running"||document.hidden)return;
    next=Math.max(ctx.currentTime,next);
    const notes=[0,7,14,11,4,7,14,19,-3,4,12,9,-5,2,9,7];
    while(next<ctx.currentTime+.22){
      const tone=ctx.createOscillator(),envelope=ctx.createGain();
      tone.frequency.value=220*2**(notes[step++%notes.length]/12);
      tone.connect(envelope).connect(melody);
      envelope.gain.setValueAtTime(0,next);
      envelope.gain.linearRampToValueAtTime(.09,next+.095);
      envelope.gain.exponentialRampToValueAtTime(.0001,next+1.9);
      tone.start(next);tone.stop(next+2);
      next+=.52;
    }
  }
  function stop(){window.clearInterval(timer);timer=undefined;void ctx?.suspend().catch(()=>{});}
  return {
    update(music:number,ambient:number){
      if((!music&&!ambient)||document.hidden){stop();return;}
      if(!window.AudioContext)return;
      if(!ctx){
        ctx=new AudioContext();
        melody=ctx.createGain();air=ctx.createGain();
        melody.connect(ctx.destination); air.connect(ctx.destination);
        const wind=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
        const buf=ctx.createBuffer(1,ctx.sampleRate*6,ctx.sampleRate);
        const samples=buf.getChannelData(0);
        for(let i=0;i<samples.length;i++)samples[i]=(Math.random()-.5)*(.28+.12*Math.sin(2*Math.PI*i/samples.length));
        filter.type="lowpass";filter.frequency.value=960;
        wind.buffer=buf;wind.loop=true;
        wind.connect(filter).connect(air);wind.start();
      }
      melody.gain.value=music/100;air.gain.value=ambient/100;
      if(ctx.state!=="running")void ctx.resume().catch(()=>{});
      if(!music){window.clearInterval(timer);timer=undefined;}
      else if(timer===undefined){schedule();timer=window.setInterval(schedule,130);}
    },
    stop,
    dispose(){window.clearInterval(timer);void ctx?.close().catch(()=>{});}
  };
}
