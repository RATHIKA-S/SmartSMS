import {Context,requireThat} from "../services/core.ts";
import {actor} from "../middleware/auth.ts";
import {deviceView} from "./devices.ts";
export async function analytics(c:Context,view:string){
  const a=await actor(c,["session","key"]);
  if(view==="devices")return c.json({items:(await c.stmt(deviceView+" WHERE d.user_id=? ORDER BY d.name,d.id LIMIT 50 OFFSET ?",a.user_id,c.page()).all()).results});
  if(view==="messages"){
    const period=c.url.searchParams.get("period")??"day";
    const formats:Record<string,string>={day:"%Y-%m-%d",week:"%Y-%W",month:"%Y-%m"};
    requireThat(Object.hasOwn(formats,period),400,"invalid_period");
    const rows=await c.stmt(`SELECT strftime(?,m.created_at,'unixepoch') AS bucket,count(*) AS total,
      count(*) FILTER(WHERE q.state='delivered') AS delivered,count(*) FILTER(WHERE q.state='failed') AS failed
      FROM messages m JOIN message_queue q ON q.message_id=m.id WHERE m.user_id=? GROUP BY bucket ORDER BY bucket DESC LIMIT 90`,formats[period],a.user_id).all();
    return c.json({period,items:rows.results});
  }
  const totals=await c.stmt(`SELECT count(*) AS total,count(*) FILTER(WHERE state IN ('queued','claimed','dispatching')) AS pending,
    count(*) FILTER(WHERE state='delivered') AS delivered,count(*) FILTER(WHERE state='failed') AS failed,
    count(*) FILTER(WHERE state='unknown') AS unknown,count(*) FILTER(WHERE state='cancelled') AS cancelled,
    (SELECT count(*) FROM incoming_messages WHERE user_id=?) AS incoming,
    (SELECT count(DISTINCT a.message_id) FROM message_attempts a WHERE a.user_id=? AND a.part_count=
      (SELECT count(*) FROM attempt_parts p WHERE p.attempt_id=a.id AND p.sent_result=1)) AS submitted
    FROM message_queue WHERE user_id=?`,a.user_id,a.user_id,a.user_id).first<Record<string,number>>();
  requireThat(totals,500,"query_failed");return c.json({...totals,submissionRate:totals.total?totals.submitted/totals.total:0,failureRate:totals.total?totals.failed/totals.total:0});
}
