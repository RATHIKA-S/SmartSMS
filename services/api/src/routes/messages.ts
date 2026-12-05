import {Context,requireThat,str,uid,integer} from "../services/core.ts";
import {actor} from "../middleware/auth.ts";
export const messageView=`SELECT m.id,m.recipient,m.body,m.priority,m.created_at,q.state,q.device_id,q.attempts,q.updated_at
  FROM messages m JOIN message_queue q ON m.id=q.message_id`;
export async function messages(c:Context,id?:string,action?:string){
  const a=await actor(c,["session","key"]);
  if(action){
    const retry=action==="retry";
    const predicate=retry?`state='failed' AND attempts<5 AND NOT EXISTS
      (SELECT 1 FROM message_attempts a WHERE a.message_id=message_queue.message_id AND a.dispatch_at IS NOT NULL)`:"state IN ('queued','claimed')";
    const row=await c.stmt(`UPDATE message_queue SET state=?,device_id=NULL,lease_hash=NULL,lease_until=NULL,available_at=unixepoch(),updated_at=unixepoch()
      WHERE message_id=? AND user_id=? AND ${predicate} RETURNING state`,retry?"queued":"cancelled",id!,a.user_id).first();
    requireThat(row,409,"transition_unavailable");return c.json(row);
  }
  if(c.req.method==="GET"){
    if(id){
      const row=await c.stmt(messageView+" WHERE m.user_id=? AND m.id=?",a.user_id,id).first();
      requireThat(row,404,"message_missing");
      const attempts=await c.stmt("SELECT attempt_no,device_id,created_at,dispatch_at,finished_at,error_code,part_count FROM message_attempts WHERE message_id=? ORDER BY attempt_no",id).all();
      return c.json({...row,history:attempts.results});
    }
    return c.json({items:(await c.stmt(messageView+" WHERE m.user_id=? ORDER BY m.created_at DESC,m.id LIMIT 50 OFFSET ?",a.user_id,c.page()).all()).results});
  }
  const b=await c.body(),key=str(c.req.headers.get("idempotency-key"),"idempotency_key",128,8);
  const number=str(b.recipient,"recipient",16),body=str(b.body,"body",1600),priority=integer(b.priority??0,"priority",0,9);
  requireThat(/^\+[1-9]\d{1,14}$/.test(number) && body.trim().length,400,"invalid_message");
  const inserted=await c.stmt("INSERT INTO messages(id,user_id,idempotency_key,recipient,body,priority) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,idempotency_key) DO NOTHING",uid(),a.user_id,key,number,body,priority).run();
  const row=await c.stmt(messageView+" WHERE m.user_id=? AND m.idempotency_key=?",a.user_id,key).first();
  requireThat(row && row.recipient===number && row.body===body && row.priority===priority,409,"idempotency_conflict");
  return c.json(row,inserted.meta.changes?202:200);
}
export async function inbox(c:Context){
  if(c.req.method==="GET"){
    const a=await actor(c,["session","key"]);
    return c.json({items:(await c.stmt("SELECT id,device_id,sender,body,received_at FROM incoming_messages WHERE user_id=? ORDER BY received_at DESC,id LIMIT 50 OFFSET ?",a.user_id,c.page()).all()).results});
  }
  const a=await actor(c,["device"]),b=await c.body(),key=str(b.eventKey,"eventKey",128,8);
  const sender=str(b.sender,"sender",80),body=str(b.body,"body",4000),ts=integer(b.receivedAt,"receivedAt",0,Math.floor(Date.now()/1000)+86400);
  const inserted=await c.stmt("INSERT INTO incoming_messages(id,user_id,device_id,device_event_key,sender,body,received_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(device_id,device_event_key) DO NOTHING",uid(),a.user_id,a.id,key,sender,body,ts).run();
  const row=await c.stmt("SELECT id,sender,body,received_at FROM incoming_messages WHERE device_id=? AND device_event_key=?",a.id,key).first();
  requireThat(row && row.sender===sender && row.body===body && row.received_at===ts,409,"event_conflict");
  return c.json({id:row.id},inserted.meta.changes?201:200);
}
