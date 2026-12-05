import {Context,digest,requireThat,limit} from "../services/core.ts";
export type Actor={id:string;user_id:string;kind:"session"|"key"|"device"};
export async function actor(c:Context,allowed:Actor["kind"][]):Promise<Actor>{
  const auth=c.req.headers.get("authorization");
  const cookie=c.req.headers.get("cookie")?.match(/(?:^|;\s*)sms_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  let kind:Actor["kind"];
  let token:string;
  if(auth){
    const m=/^Bearer (sms_(key|dev)_[a-f0-9]{64})$/.exec(auth);
    requireThat(m,401,"invalid_credential");kind=m[2]==="key"?"key":"device";token=m[1];
  }else{requireThat(cookie,401,"authentication_required");kind="session";token=cookie;}
  requireThat(allowed.includes(kind),403,"wrong_credential_type");
  const sql=kind==="device"?"SELECT id,user_id FROM devices WHERE token_hash=? AND revoked_at IS NULL":
    kind==="key"?"UPDATE api_keys SET use_count=use_count+1,last_used_at=unixepoch() WHERE token_hash=? AND revoked_at IS NULL RETURNING id,user_id":
    "SELECT token_hash AS id,user_id FROM sessions WHERE token_hash=? AND expires_at>unixepoch()";
  const row=await c.stmt(sql,await digest(token)).first<{id:string;user_id:string}>();
  requireThat(row,401,"invalid_credential");
  await limit(c,kind+":"+row.id,kind==="key"?60:240);
  return {...row,kind};
}
