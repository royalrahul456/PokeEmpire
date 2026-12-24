// A pasted Telegram invitation and the printed code must select the same queue.
// Codes are case sensitive. Never turn an invalid private code into public play.
export function roomForJoin(input:string, selected:string):string|null {
  const value=input.trim();
  if(!value)return selected;
  if(/^[a-zA-Z0-9_-]{12,48}$/.test(value))return value;
  try {
    const url=new URL(value);
    if(url.protocol!=="https:"||url.hostname!=="t.me")return null;
    return /^pvp_([a-zA-Z0-9_-]{12,48})$/.exec(url.searchParams.get("startapp")??"")?.[1]??null;
  } catch {return null;}
}
