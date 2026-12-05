export type Env = { DB:D1Database; APP_ORIGIN?:string; REGISTRATION_SECRET?:string };
export type Fields = Record<string,unknown>;
export class Fault extends Error {
  status:number;
  constructor(status:number,code:string){super(code);this.status=status;}
}
export function requireThat(condition:unknown,status:number,code:string): asserts condition {
  if (!condition) throw new Fault(status,code);
}
export class Context {
  req:Request; env:Env; url:URL; headers:Headers; requestId:string;
  constructor(req:Request,env:Env){
    this.req=req; this.env=env; this.url=new URL(req.url); this.requestId=crypto.randomUUID();
    this.headers=new Headers({"cache-control":"no-store","x-request-id":this.requestId,"x-content-type-options":"nosniff"});
  }
  stmt(sql:string,...args: (string|number|null)[]){
    return this.env.DB.prepare(sql).bind(...args);
  }
  json(value:unknown,status=200){return Response.json(value,{status,headers:this.headers});}
  async body():Promise<Fields>{
    requireThat(this.req.headers.get("content-type")?.split(";")[0].trim()==="application/json",415,"json_required");
    const reader=this.req.body?.getReader();
    requireThat(reader,400,"body_required");
    const chunks:Uint8Array[]=[]; let n=0;
    for (;;) {
      const {value,done}=await reader.read(); if(done) break;
      n+=value.byteLength;
      if(n>16384){await reader.cancel(); throw new Fault(413,"body_too_large");}
      chunks.push(value);
    }
    const bytes=new Uint8Array(n); let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    let body;
    try {body=JSON.parse(new TextDecoder("utf-8",{fatal:true,ignoreBOM:false}).decode(bytes));}
    catch {throw new Fault(400,"invalid_json");}
    requireThat(body && typeof body==="object" && !Array.isArray(body),400,"object_required");
    return body;
  }
  page(){
    const raw=this.url.searchParams.get("offset")??"0";
    requireThat(/^\d{1,7}$/.test(raw),400,"invalid_offset");return Number(raw);
  }
}
export function str(v:unknown,name:string,max:number,min=1):string{
  requireThat(typeof v==="string" && v.length>=min && v.length<=max && !v.includes("\0"),400,"invalid_"+name);
  return v;
}
export function integer(v:unknown,name:string,min:number,max:number):number{
  requireThat(typeof v==="number" && Number.isSafeInteger(v) && v>=min && v<=max,400,"invalid_"+name);return v;
}
export const uid=()=>crypto.randomUUID();
export function secret(){return hex(crypto.getRandomValues(new Uint8Array(32)));}
export function hex(bytes:Uint8Array){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
export async function digest(s:string){return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));}
export function equal(a:string,b:string){let diff=a.length^b.length;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
export function loopback(url:URL){return ["localhost","127.0.0.1","[::1]"].includes(url.hostname);}
export async function limit(c:Context,scope:string,max:number){
  const key=await digest(scope);
  const row=await c.stmt(`INSERT INTO rate_windows(bucket_hash,window_start) VALUES(?,unixepoch()/60*60)
    ON CONFLICT(bucket_hash,window_start) DO UPDATE SET hits=hits+1 WHERE hits<? RETURNING hits`,key,max).first();
  if(!row){c.headers.set("retry-after",String(60-Math.floor(Date.now()/1000)%60));throw new Fault(429,"rate_limited");}
}
