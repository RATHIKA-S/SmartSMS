import {Context,requireThat,str,integer,uid,digest} from "../services/core.ts";
import {actor} from "../middleware/auth.ts";
const eligible=`SELECT id FROM devices WHERE user_id=? AND revoked_at IS NULL AND enabled=1 AND sim_ready=1
  AND last_seen>=unixepoch()-120 ORDER BY priority DESC,last_assigned_at,id LIMIT 1`;
export async function recover(db:D1Database){
  await db.batch([
    db.prepare(`UPDATE message_attempts SET finished_at=unixepoch(),error_code='LEASE_EXPIRED'
      WHERE finished_at IS NULL AND dispatch_at IS NULL AND EXISTS (SELECT 1 FROM message_queue q
      WHERE q.message_id=message_attempts.message_id AND q.attempts=attempt_no AND q.state='claimed' AND q.lease_until<=unixepoch())`),
    db.prepare(`UPDATE message_queue SET state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'queued' END,
      available_at=unixepoch()+min(300,5*(1<<(attempts-1))),updated_at=unixepoch(),device_id=NULL,lease_hash=NULL,lease_until=NULL
      WHERE state='claimed' AND lease_until<=unixepoch()`),
    db.prepare("UPDATE message_queue SET state='unknown',updated_at=unixepoch() WHERE state='dispatching' AND updated_at<=unixepoch()-900")
  ]);
}
export async function jobs(c:Context,id?:string,action?:string,pathDevice?:string){
  const a=await actor(c,["device"]);
  if(pathDevice)requireThat(pathDevice===a.id,403,"wrong_device");
  if(!action){
    await recover(c.env.DB);
    const rows=await c.stmt(`SELECT q.message_id AS id,m.priority FROM message_queue q JOIN messages m ON m.id=q.message_id
      WHERE q.user_id=? AND q.state='queued' AND q.available_at<=unixepoch() AND (?)=(${eligible})
      ORDER BY m.priority DESC,m.created_at,m.id LIMIT 16`,a.user_id,a.id,a.user_id).all();
    return c.json({items:rows.results});
  }
  const b=await c.body();
  if(pathDevice)id=str(b.messageId,"messageId",64);
  const lease=str(b.lease,"lease",64,32);
  requireThat(/^[A-Za-z0-9_-]+$/.test(lease),400,"invalid_lease");
  const h=await digest(lease);
  if(action==="claim"){
    const attempt=uid();
    await c.env.DB.batch([
      c.stmt(`UPDATE message_queue SET state='claimed',device_id=?,lease_hash=?,lease_until=unixepoch()+90,attempts=attempts+1,updated_at=unixepoch()
        WHERE message_id=? AND user_id=? AND state='queued' AND attempts<5 AND available_at<=unixepoch()
        AND ?=(${eligible}) AND NOT EXISTS(SELECT 1 FROM message_attempts WHERE lease_digest=?)`,a.id,h,id!,a.user_id,a.id,a.user_id,h),
      c.stmt(`INSERT INTO message_attempts(id,user_id,message_id,device_id,attempt_no,lease_digest)
        SELECT ?,user_id,message_id,device_id,attempts,lease_hash FROM message_queue WHERE message_id=? AND device_id=? AND state='claimed' AND lease_hash=?
        ON CONFLICT(message_id,attempt_no) DO NOTHING`,attempt,id!,a.id,h),
      c.stmt("UPDATE devices SET last_assigned_at=(SELECT coalesce(max(last_assigned_at),0)+1 FROM devices WHERE user_id=?) WHERE id=? AND EXISTS(SELECT 1 FROM message_attempts WHERE id=?)",a.user_id,a.id,attempt)
    ]);
    const row=await c.stmt(`SELECT m.id,m.recipient,m.body,q.attempts AS attempt,q.lease_until FROM messages m JOIN message_queue q ON m.id=q.message_id
      WHERE m.id=? AND q.device_id=? AND q.state='claimed' AND q.lease_hash=? AND q.lease_until>unixepoch()`,id!,a.id,h).first();
    requireThat(row,409,"claim_unavailable");return c.json(row);
  }
  const owner="message_id=? AND device_id=? AND lease_hash=?";
  if(action==="acknowledge"){
    const parts=integer(b.parts,"parts",1,32);
    const [fenced]=await c.env.DB.batch([
      c.stmt(`UPDATE message_queue SET state='dispatching',updated_at=unixepoch() WHERE ${owner} AND state='claimed' AND lease_until>unixepoch()
        AND EXISTS(SELECT 1 FROM devices WHERE id=? AND revoked_at IS NULL AND enabled=1 AND sim_ready=1 AND last_seen>=unixepoch()-120)`,id!,a.id,h,a.id),
      c.stmt(`UPDATE message_attempts SET dispatch_at=unixepoch(),part_count=? WHERE lease_digest=? AND dispatch_at IS NULL
        AND EXISTS(SELECT 1 FROM message_queue WHERE ${owner} AND state='dispatching')`,parts,h,id!,a.id,h)
    ]);
    const row=await c.stmt("SELECT part_count FROM message_attempts WHERE message_id=? AND device_id=? AND lease_digest=? AND dispatch_at IS NOT NULL",id!,a.id,h).first();
    requireThat(row?.part_count===parts,409,"acknowledgement_unavailable");
    return c.json({acknowledged:true,fresh:Boolean(fenced.meta.changes)});
  }
  if(b.kind==="preflight"){
    requireThat(typeof b.retryable==="boolean",400,"invalid_retryable");
    const [changed]=await c.env.DB.batch([
      c.stmt(`UPDATE message_attempts SET finished_at=unixepoch(),error_code='PREFLIGHT' WHERE lease_digest=? AND finished_at IS NULL AND dispatch_at IS NULL
        AND EXISTS(SELECT 1 FROM message_queue WHERE ${owner} AND state='claimed' AND lease_until>unixepoch())`,h,id!,a.id,h),
      c.stmt(`UPDATE message_queue SET state=CASE WHEN ? AND attempts<5 THEN 'queued' ELSE 'failed' END,device_id=NULL,lease_hash=NULL,lease_until=NULL,
        available_at=unixepoch()+min(300,5*(1<<(attempts-1))),updated_at=unixepoch()
        WHERE ${owner} AND state='claimed' AND EXISTS(SELECT 1 FROM message_attempts WHERE lease_digest=? AND error_code='PREFLIGHT')`,Number(b.retryable),id!,a.id,h,h)
    ]);
    const replay=await c.stmt("SELECT id FROM message_attempts WHERE message_id=? AND device_id=? AND lease_digest=? AND error_code='PREFLIGHT'",id!,a.id,h).first();
    requireThat(changed.meta.changes||replay,409,"preflight_unavailable");return c.json({recorded:true});
  }
  return partResult(c,id!,a.id,h,b);
}
async function partResult(c:Context,messageId:string,deviceId:string,hash:string,b:Record<string,unknown>){
  const index=integer(b.part,"part",0,31);
  requireThat(b.kind==="sent"||b.kind==="delivery",400,"invalid_kind");
  requireThat(b.outcome==="ok"||b.outcome==="failed",400,"invalid_outcome");
  const attempt=await c.stmt("SELECT id,part_count FROM message_attempts WHERE message_id=? AND device_id=? AND lease_digest=? AND dispatch_at IS NOT NULL",messageId,deviceId,hash).first<{id:string;part_count:number}>();
  requireThat(attempt && index<attempt.part_count,409,"attempt_unavailable");
  const column=b.kind==="sent"?"sent_result":"delivery_status",value=b.outcome==="ok"?1:0;
  const [write]=await c.env.DB.batch([
    c.stmt(`INSERT INTO attempt_parts(attempt_id,part_index,${column}) VALUES(?,?,?)
      ON CONFLICT(attempt_id,part_index) DO UPDATE SET ${column}=excluded.${column},updated_at=unixepoch()
      WHERE ${column} IS NULL OR ${column}=excluded.${column}`,attempt.id,index,value),
    c.stmt(`UPDATE message_queue SET state=(SELECT CASE
      WHEN count(*) FILTER(WHERE sent_result=0 OR delivery_status=0)>0 THEN 'failed'
      WHEN count(*) FILTER(WHERE sent_result=1 AND delivery_status=1)=? THEN 'delivered'
      WHEN count(*) FILTER(WHERE sent_result=1)=? THEN 'submitted' ELSE state END FROM attempt_parts WHERE attempt_id=?),
      updated_at=unixepoch() WHERE message_id=? AND device_id=? AND lease_hash=?`,attempt.part_count,attempt.part_count,attempt.id,messageId,deviceId,hash),
    c.stmt(`UPDATE message_attempts SET finished_at=coalesce(finished_at,unixepoch()) WHERE id=?
      AND EXISTS(SELECT 1 FROM message_queue WHERE message_id=? AND state IN ('submitted','delivered','failed'))`,attempt.id,messageId)
  ]);
  requireThat(write.meta.changes,409,"result_conflict");
  return c.json(await c.stmt("SELECT state FROM message_queue WHERE message_id=?",messageId).first());
}
