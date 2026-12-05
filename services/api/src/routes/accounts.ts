import {Context,requireThat,str,uid,secret,digest,equal,hex,loopback,limit} from "../services/core.ts";
import {actor} from "../middleware/auth.ts";
async function derive(password:string,salt:string){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",iterations:100000,
    salt:new TextEncoder().encode(salt)},key,256)));
}
function cookie(c:Context,value:string,age:number){
  const secure=c.url.protocol==="https:"?"; Secure":"";
  c.headers.set("set-cookie","sms_session="+value+"; Path=/; HttpOnly; SameSite=Strict; Max-Age="+age+secure);
}
export async function account(c:Context,action:string){
  if(action==="me"||action==="logout"){
    const a=await actor(c,["session"]);
    if(action==="logout"){await c.stmt("DELETE FROM sessions WHERE token_hash=?",a.id).run();cookie(c,"",0);return c.json({ok:true});}
    return c.json(await c.stmt("SELECT id,email,created_at FROM users WHERE id=?",a.user_id).first());
  }
  await limit(c,"auth:"+action+":"+(c.req.headers.get("cf-connecting-ip")??"local"),10);
  const b=await c.body(),email=str(b.email,"email",254).trim().toLowerCase(),password=str(b.password,"password",256);
  requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),400,"invalid_email");
  if(action==="register"){
    if(c.env.REGISTRATION_SECRET || !loopback(c.url)){
      requireThat(c.env.REGISTRATION_SECRET && typeof b.invite==="string" && equal(await digest(b.invite),await digest(c.env.REGISTRATION_SECRET)),403,"invite_required");
    }
    requireThat(password.length>=12,400,"password_too_short");
    const salt=secret(),id=uid(),encoded="pbkdf2-sha256$100000$"+salt+"$"+await derive(password,salt);
    const inserted=await c.stmt("INSERT INTO users(id,email,password_hash) VALUES(?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id",id,email,encoded).first();
    requireThat(inserted,409,"email_unavailable");return c.json({id,email},201);
  }
  const user=await c.stmt("SELECT id,password_hash FROM users WHERE email=?",email).first<{id:string;password_hash:string}>();
  const fields=user?.password_hash.split("$");
  const hash=await derive(password,fields?.[2]??"dummy-login-lookup");
  requireThat(user && fields && equal(hash,fields[3]),401,"invalid_login");
  const token=secret();
  await c.stmt("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,unixepoch()+86400)",await digest(token),user.id).run();
  cookie(c,token,86400);return c.json({id:user.id,email});
}
export async function keys(c:Context,id?:string){
  const a=await actor(c,["session"]);
  if(c.req.method==="GET")return c.json({items:(await c.stmt("SELECT id,label,prefix,created_at,revoked_at,last_used_at,use_count FROM api_keys WHERE user_id=? ORDER BY created_at DESC,id LIMIT 50 OFFSET ?",a.user_id,c.page()).all()).results});
  if(id){
    const row=await c.stmt("UPDATE api_keys SET revoked_at=coalesce(revoked_at,unixepoch()) WHERE id=? AND user_id=? RETURNING id",id,a.user_id).first();
    requireThat(row,404,"key_missing");return c.json({ok:true});
  }
  const label=str((await c.body()).label,"label",80),key="sms_key_"+secret(),keyId=uid();
  await c.stmt("INSERT INTO api_keys(id,user_id,label,token_hash,prefix) VALUES(?,?,?,?,?)",keyId,a.user_id,label,await digest(key),key.slice(0,14)).run();
  return c.json({id:keyId,key},201);
}
