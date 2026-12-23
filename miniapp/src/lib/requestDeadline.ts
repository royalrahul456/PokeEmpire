// Keep the deadline active through response body parsing.
export async function withDeadline<T>(read:(signal:AbortSignal)=>Promise<T>, ms=12000):Promise<T>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),ms);
  try { return await read(controller.signal); }
  finally { clearTimeout(timer); }
}
