import {Context,Fault,loopback,requireThat} from "./services/core.ts";
import type {Env} from "./services/core.ts";
import {health} from "./routes/health.ts";
import {account,keys} from "./routes/accounts.ts";
import {devices,pairing,heartbeat} from "./routes/devices.ts";
import {inbox,messages} from "./routes/messages.ts";
import {jobs,recover} from "./queue/jobs.ts";
import {analytics} from "./routes/analytics.ts";
type Route=[string,RegExp,(c:Context,...args:string[])=>Promise<Response>];
const routes:Route[]=[
  ["GET",/^\/api\/health$/,async c=>{try{return c.json(await health(c.env.DB));}catch{throw new Fault(503,"database_unavailable");}}],
  ["POST",/^\/api\/auth\/(register|login|logout)$/,account],
  ["GET",/^\/api\/auth\/(me)$/,account],
  ["GET POST",/^\/api\/api-keys$/,keys],
  ["DELETE",/^\/api\/api-keys\/([^/]+)$/,keys],
  ["POST",/^\/api\/devices\/pairing$/,c=>pairing(c,false)],
  ["POST",/^\/api\/devices\/pair$/,c=>pairing(c,true)],
  ["GET",/^\/api\/devices$/,devices],
  ["GET DELETE PATCH",/^\/api\/devices\/([^/]+)$/,devices],
  ["POST",/^\/api\/devices\/([^/]+)\/heartbeat$/,heartbeat],
  ["POST",/^\/api\/devices\/([^/]+)\/acknowledge$/,(c,id)=>jobs(c,undefined,"acknowledge",id)],
  ["GET POST",/^\/api\/messages$/,messages],
  ["GET",/^\/api\/messages\/([^/]+)$/,messages],
  ["POST",/^\/api\/messages\/([^/]+)\/(cancel|retry)$/,messages],
  ["GET",/^\/api\/inbox$/,inbox],
  ["GET",/^\/api\/gateway\/jobs$/,c=>jobs(c)],
  ["POST",/^\/api\/gateway\/jobs\/([^/]+)\/(claim|result)$/,jobs],
  ["POST",/^\/api\/gateway\/incoming-sms$/,inbox],
  ["GET",/^\/api\/analytics\/(overview|devices|messages)$/,analytics]
];
export default {
  async fetch(req:Request,env:Env):Promise<Response>{
    const c=new Context(req,env);
    try{
      requireThat(loopback(c.url)||c.url.protocol==="https:",403,"https_required");
      const matches=routes.map(([methods,re,handle])=>({methods,match:re.exec(c.url.pathname),handle})).filter(r=>r.match);
      requireThat(matches.length,404,"route_missing");
      const route=matches.find(r=>r.methods.split(" ").includes(req.method));
      if(!route){c.headers.set("allow",matches.map(r=>r.methods.replaceAll(" ",", ")).join(", "));throw new Fault(405,"method_unsupported");}
      if(!["GET","HEAD"].includes(req.method)){
        const origin=req.headers.get("origin");
        const dev=loopback(c.url) && ["http://127.0.0.1:3000","http://localhost:3000"].includes(origin??"");
        requireThat(!origin||origin===(env.APP_ORIGIN??c.url.origin)||dev,403,"origin_rejected");
        requireThat(req.headers.get("sec-fetch-site")!=="cross-site",403,"origin_rejected");
        requireThat(origin || !req.headers.has("cookie") || req.headers.get("x-smartsms-client")==="cli",403,"origin_required");
      }
      return await route.handle(c,...route.match!.slice(1));
    }catch(e){
      const error=e instanceof Fault?e:new Fault(500,"internal_error");
      if(!(e instanceof Fault))console.error("SmartSMS request failed",c.requestId,c.req.method);
      return c.json({error:{code:error.message,requestId:c.requestId}},error.status);
    }
  },
  async scheduled(_event:ScheduledController,env:Env){
    await recover(env.DB);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rate_windows WHERE window_start<unixepoch()-3600"),
      env.DB.prepare("DELETE FROM sessions WHERE expires_at<=unixepoch()"),
      env.DB.prepare("DELETE FROM device_pairing_tokens WHERE expires_at<unixepoch()-86400")
    ]);
  }
} satisfies ExportedHandler<Env>;
