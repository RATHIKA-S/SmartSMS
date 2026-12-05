import {Context,requireThat,str,uid,secret,digest,integer,limit} from "../services/core.ts";
import {pairingImage} from "../services/qr.ts";
import {actor} from "../middleware/auth.ts";
export const deviceView=`SELECT d.id,d.name,d.priority,d.enabled,d.last_seen,d.revoked_at,d.battery,d.network,d.sim_ready,
  CASE WHEN d.revoked_at IS NULL AND d.last_seen>=unixepoch()-120 THEN 1 ELSE 0 END AS online,
  (SELECT count(*) FROM message_attempts a WHERE a.device_id=d.id AND a.finished_at IS NOT NULL) AS completed_attempts
  FROM devices d`;
export async function pairing(c:Context,redeem:boolean){
  if(!redeem){
    const a=await actor(c,["session"]),b=await c.body(),label=str(b.label,"label",80);
    const code=secret().slice(0,24);
    await c.stmt("INSERT INTO device_pairing_tokens(token_hash,user_id,label,expires_at) VALUES(?,?,?,unixepoch()+300)",await digest(code),a.user_id,label).run();
    const qrPayload=JSON.stringify({v:1,origin:new URL(c.env.APP_ORIGIN??c.url.origin).origin,code});
    return c.json({code,expiresIn:300,qrPayload,qrSvg:pairingImage(qrPayload)},201);
  }
  await limit(c,"pair:"+(c.req.headers.get("cf-connecting-ip")??"local"),12);
  const b=await c.body(),hash=await digest(str(b.code,"code",24,24)),id=uid(),token="sms_dev_"+secret();
  const [consume]=await c.env.DB.batch([
    c.stmt("UPDATE device_pairing_tokens SET consumed_at=unixepoch(),paired_device_id=? WHERE token_hash=? AND consumed_at IS NULL AND expires_at>unixepoch()",id,hash),
    c.stmt(`INSERT INTO devices(id,user_id,name,token_hash)
      SELECT paired_device_id,user_id,label,? FROM device_pairing_tokens WHERE token_hash=? AND paired_device_id=?`,await digest(token),hash,id)
  ]);
  requireThat(consume.meta.changes===1,409,"pairing_invalid_or_expired");
  return c.json({id,token},201);
}
export async function devices(c:Context,id?:string){
  const a=await actor(c,["session"]);
  if(c.req.method==="PATCH"){
    const priority=integer((await c.body()).priority,"priority",0,9);
    const row=await c.stmt("UPDATE devices SET priority=? WHERE id=? AND user_id=? AND revoked_at IS NULL RETURNING id,priority",priority,id!,a.user_id).first();
    requireThat(row,404,"device_missing");return c.json(row);
  }
  if(c.req.method==="DELETE"){
    const row=await c.stmt("UPDATE devices SET revoked_at=coalesce(revoked_at,unixepoch()),enabled=0 WHERE id=? AND user_id=? RETURNING id",id!,a.user_id).first();
    requireThat(row,404,"device_missing");return c.json({ok:true});
  }
  if(id){
    const row=await c.stmt(deviceView+" WHERE d.id=? AND d.user_id=?",id,a.user_id).first();
    requireThat(row,404,"device_missing");
    const events=await c.stmt("SELECT kind,detail,created_at FROM device_events WHERE device_id=? ORDER BY id DESC LIMIT 20",id).all();
    return c.json({...row,events:events.results});
  }
  return c.json({items:(await c.stmt(deviceView+" WHERE d.user_id=? ORDER BY d.name,d.id LIMIT 50 OFFSET ?",a.user_id,c.page()).all()).results});
}
export async function heartbeat(c:Context,id:string){
  const a=await actor(c,["device"]);requireThat(id===a.id,403,"wrong_device");
  const b=await c.body();requireThat(typeof b.enabled==="boolean" && typeof b.simReady==="boolean",400,"invalid_readiness");
  const battery=b.battery==null?null:integer(b.battery,"battery",0,100);
  const network=str(b.network,"network",32);
  requireThat(["wifi","cellular","ethernet","other","unknown"].includes(network),400,"invalid_network");
  const stmts=[c.stmt("UPDATE devices SET enabled=?,sim_ready=?,battery=?,network=?,last_seen=unixepoch() WHERE id=? AND revoked_at IS NULL",Number(b.enabled),Number(b.simReady),battery,network,id)];
  if(b.errorCode!=null){
    const error=str(b.errorCode,"errorCode",50);
    requireThat(/^[A-Z0-9_]+$/.test(error),400,"invalid_errorCode");
    stmts.push(c.stmt("INSERT INTO device_events(user_id,device_id,kind,detail) SELECT user_id,id,'error',? FROM devices WHERE id=? AND revoked_at IS NULL",error,id));
  }
  const [update]=await c.env.DB.batch(stmts);requireThat(update.meta.changes,401,"invalid_credential");
  return c.json({ok:true});
}
