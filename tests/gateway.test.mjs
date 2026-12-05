import {test} from "node:test";
import assert from "node:assert/strict";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {mkdtempSync,rmSync,readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../services/api/src/index.ts";
import {demo} from "../scripts/demo.mjs";

function app(t,filename=":memory:"){
  const now=Math.floor(Date.now()/1000);
  function connect(){
    const sql=new DatabaseSync(filename);
    sql.exec("PRAGMA foreign_keys=ON");
    sql.function("unixepoch",()=>now);
    return sql;
  }
  let db=connect();
  t.after(()=>db.close());
  function reopen(){db.close();db=connect();}
  for(const file of ["0001_initial","0002_gateway"])
    db.exec(readFileSync(new URL("../database/migrations/"+file+".sql",import.meta.url),"utf8"));
  function prepare(sql,args=[]){
    return {
      bind:(...values)=>prepare(sql,values),
      first:()=>db.prepare(sql).get(...args)??null,
      all:()=>({results:db.prepare(sql).all(...args)}),
      run:()=>({meta:{changes:db.prepare(sql).run(...args).changes}})
    };
  }
  const env={DB:{prepare,batch:stmts=>{
    db.exec("BEGIN");try{const rows=stmts.map(s=>s.run());db.exec("COMMIT");return rows;}
    catch(e){db.exec("ROLLBACK");throw e;}
  }}};
  const fetcher=(url,init)=>worker.fetch(new Request(url,init),env);
  async function call(method,path,body,auth={},status=200,headers={}){
    const r=await fetcher("http://localhost/api/"+path,{method,headers:{"content-type":"application/json","x-smartsms-client":"cli",...auth,...headers},body:body===undefined?undefined:JSON.stringify(body)});
    const data=await r.json();assert.equal(r.status,status,path+" "+JSON.stringify(data));return {data,r};
  }
  async function user(email="owner@test.invalid"){
    const credentials={email,password:"correct-long-password"};
    await call("POST","auth/register",credentials,{},201);
    const {r}=await call("POST","auth/login",credentials);
    return {cookie:r.headers.get("set-cookie").split(";")[0]};
  }
  async function phone(u,label="Gateway"){
    const {data:p}=await call("POST","devices/pairing",{label},u,201);
    const {data:d}=await call("POST","devices/pair",{code:p.code},{},201);
    const token={authorization:"Bearer "+d.token};
    await call("POST","devices/"+d.id+"/heartbeat",{enabled:true,simReady:true,network:"wifi",battery:82},token);
    return {id:d.id,token};
  }
  async function message(u,key=crypto.randomUUID()){
    const {data}=await call("POST","messages",{recipient:"+12025550100",body:"test"},u,202,{"idempotency-key":key});
    return data.id;
  }
  async function claim(d,id,lease=crypto.randomUUID()){
    await call("POST","gateway/jobs/"+id+"/claim",{lease},d.token);return lease;
  }
  return {db,env,fetcher,call,user,phone,message,claim,reopen};
}
test("local demo executes both directions against Worker and persistent SQL",async t=>{
  const a=app(t);assert.equal((await demo(a.fetcher)).submitted,1);
});
test("sessions, logout, credential validation and browser origin",async t=>{
  const a=app(t),u=await a.user();
  await a.call("GET","auth/me",undefined,u);
  await a.call("POST","auth/login",{email:"owner@test.invalid",password:"wrong"},{},401);
  await a.call("POST","auth/logout",undefined,u,403,{origin:"https://untrusted.invalid"});
  await a.call("POST","auth/logout",undefined,u);await a.call("GET","auth/me",undefined,u,401);
  await a.call("POST","auth/register",{email:"a",password:"bad"},{},400);
});
test("pairing code is single-use under concurrent requests and enforces expiry",async t=>{
  const a=app(t),u=await a.user();
  const newCode=async()=>(await a.call("POST","devices/pairing",{label:"phone"},u,201)).data.code;
  const code=await newCode();
  const request=()=>a.fetcher("http://localhost/api/devices/pair",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code})});
  const responses=await Promise.all([request(),request()]);assert.deepEqual(responses.map(x=>x.status).sort(),[201,409]);
  const expired=await newCode();a.db.exec("UPDATE device_pairing_tokens SET created_at=0,expires_at=1");
  await a.call("POST","devices/pair",{code:expired},{},409);
});
test("API keys can enqueue, never administer; duplicates, validation, revocation and rate limit",async t=>{
  const a=app(t),u=await a.user(),{data:key}=await a.call("POST","api-keys",{label:"CI"},u,201);
  const token={authorization:"Bearer "+key.key},headers={"idempotency-key":"repeat-key"};
  const id=await a.message(token,"repeat-key");
  assert.equal((await a.call("POST","messages",{recipient:"+12025550100",body:"test"},token,200,headers)).data.id,id);
  await a.call("POST","messages",{recipient:"+12025550100",body:"changed"},token,409,headers);
  await a.call("POST","messages",{recipient:"bad",body:"bad"},token,400,headers);
  await a.call("GET","devices",undefined,token,403);
  // The 4 authorized attempts above, including validation errors, use this minute's budget.
  for(let i=0;i<56;i++)await a.call("GET","messages",undefined,token);
  await a.call("GET","messages",undefined,token,429);
  await a.call("DELETE","api-keys/"+key.id,undefined,u);
  await a.call("GET","messages",undefined,token,401);
});
test("routing accounts for priority, heartbeat age, revocation and tenant",async t=>{
  const a=app(t),u=await a.user(),d=await a.phone(u),other=await a.phone(u,"fallback"),id=await a.message(u);
  await a.call("PATCH","devices/"+d.id,{priority:9},u);
  await a.call("POST","gateway/jobs/"+id+"/claim",{lease:crypto.randomUUID()},other.token,409);
  a.db.prepare("UPDATE devices SET last_seen=0 WHERE id=?").run(d.id);
  await a.claim(other,id);
  const stranger=await a.user("other@test.invalid");
  await a.call("GET","messages/"+id,undefined,stranger,404);
  await a.call("DELETE","devices/"+other.id,undefined,u);
  await a.call("GET","gateway/jobs",undefined,other.token,401);
});
test("claim replay, stale fencing, cancel and capped retry",async t=>{
  const a=app(t),u=await a.user(),d=await a.phone(u),id=await a.message(u),lease=await a.claim(d,id);
  await a.claim(d,id,lease);
  assert.equal(a.db.prepare("SELECT attempts FROM message_queue").get().attempts,1);
  for(let n=1;n<=5;n++){
    a.db.exec("UPDATE message_queue SET lease_until=0");
    await a.call("GET","gateway/jobs",undefined,d.token);
    const q=a.db.prepare("SELECT * FROM message_queue").get();
    assert.equal(q.state,n===5?"failed":"queued");
    if(n<5){assert.ok(q.available_at>q.updated_at);a.db.exec("UPDATE message_queue SET available_at=0");await a.claim(d,id);}
  }
  await a.call("POST","devices/"+d.id+"/acknowledge",{messageId:id,lease,parts:1},d.token,409);
  await a.call("POST","messages/"+id+"/retry",undefined,u,409);
  const next=await a.message(u);await a.call("POST","messages/"+next+"/cancel",undefined,u);
  await a.call("POST","gateway/jobs/"+next+"/claim",{lease:crypto.randomUUID()},d.token,409);
});
test("multipart and late callbacks reconcile unknown without a second dispatch",async t=>{
  const a=app(t),u=await a.user(),d=await a.phone(u),id=await a.message(u),lease=await a.claim(d,id);
  const ack=()=>a.call("POST","devices/"+d.id+"/acknowledge",{messageId:id,parts:2,lease},d.token);
  assert.equal((await ack()).data.fresh,true);assert.equal((await ack()).data.fresh,false);
  a.db.exec("UPDATE message_queue SET updated_at=0");
  await worker.scheduled({},a.env);
  assert.equal((await a.call("GET","messages/"+id,undefined,u)).data.state,"unknown");
  await a.call("POST","messages/"+id+"/retry",undefined,u,409);
  const result=async(kind,part,outcome="ok",status=200)=>(await a.call("POST","gateway/jobs/"+id+"/result",{lease,kind,part,outcome},d.token,status)).data.state;
  assert.equal(await result("delivery",0),"unknown");
  await result("sent",1);assert.equal(await result("sent",0),"submitted");
  assert.equal(await result("delivery",1),"delivered");assert.equal(await result("delivery",1),"delivered");
  await result("delivery",1,"failed",409);
});
test("only a proven pre-dispatch failure permits manual retry",async t=>{
  const a=app(t),u=await a.user(),d=await a.phone(u),id=await a.message(u),lease=await a.claim(d,id);
  await a.call("POST","gateway/jobs/"+id+"/result",{lease,kind:"preflight",retryable:false},d.token);
  assert.equal((await a.call("POST","messages/"+id+"/retry",undefined,u)).data.state,"queued");
  const again=await a.claim(d,id);
  await a.call("POST","devices/"+d.id+"/acknowledge",{messageId:id,lease:again,parts:1},d.token);
  await a.call("POST","gateway/jobs/"+id+"/result",{lease:again,kind:"sent",part:0,outcome:"failed"},d.token);
  await a.call("POST","messages/"+id+"/retry",undefined,u,409);
});
test("incoming deduplication, collision rejection and scoped analytics",async t=>{
  const a=app(t),u=await a.user(),d=await a.phone(u),b={sender:"SENDER",body:"reply",receivedAt:10,eventKey:"evt-12345"};
  await a.call("POST","gateway/incoming-sms",b,d.token,201);
  await a.call("POST","gateway/incoming-sms",b,d.token);
  await a.call("POST","gateway/incoming-sms",{...b,body:"changed"},d.token,409);
  assert.equal((await a.call("GET","inbox",undefined,u)).data.items.length,1);
  const other=await a.user("other@test.invalid");
  assert.equal((await a.call("GET","analytics/overview",undefined,other)).data.incoming,0);
  await a.call("GET","analytics/messages?period=week",undefined,u);
});
test("racing claims return one lease and equal-priority phones rotate",async t=>{
  const a=app(t),u=await a.user(),one=await a.phone(u),two=await a.phone(u);
  const first=one.id<two.id?one:two,second=first===one?two:one,id=await a.message(u);
  const request=()=>a.fetcher("http://localhost/api/gateway/jobs/"+id+"/claim",{
    method:"POST",headers:{"content-type":"application/json",...first.token},body:JSON.stringify({lease:crypto.randomUUID()})});
  const res=await Promise.all([request(),request()]);assert.deepEqual(res.map(r=>r.status).sort(),[200,409]);
  assert.equal(a.db.prepare("SELECT count(*) AS n FROM message_attempts").get().n,1);
  const next=await a.message(u);await a.claim(second,next);
});
test("remote registration is closed without an invite and session uses Secure",async t=>{
  const a=app(t),credentials={email:"test@example.invalid",password:"correct-example-password"};
  function post(action,b){return a.fetcher("https://sms.example.invalid/api/auth/"+action,{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)});}
  assert.equal((await post("register",credentials)).status,403);
  a.env.REGISTRATION_SECRET=crypto.randomUUID();
  assert.equal((await post("register",{...credentials,invite:a.env.REGISTRATION_SECRET})).status,201);
  assert.match((await post("login",credentials)).headers.get("set-cookie"),/; Secure/);
});

test("persisted queue survives database reopen before claim, after acknowledgement and after receipt",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"sms-reopen-"));
  try {
    await t.test("replayed requests keep one attempt and one delivery",async sub=>{
      const a=app(sub,join(dir,"state.sqlite"));
      const owner=await a.user(), id=await a.message(owner);
      a.reopen();
      const phone=await a.phone(owner);
      const poll=async()=>(await a.call("GET","gateway/jobs",undefined,phone.token)).data.items;
      assert.equal((await poll())[0].id,id);
      const lease=await a.claim(phone,id);
      const ack=async()=>(await a.call("POST","devices/"+phone.id+"/acknowledge",
        {messageId:id,lease,parts:1},phone.token)).data;
      assert.equal((await ack()).fresh,true);
      a.reopen();
      assert.equal((await ack()).fresh,false);
      assert.deepEqual(await poll(),[]);
      const result=async kind=>(await a.call("POST","gateway/jobs/"+id+"/result",
        {lease,part:0,kind,outcome:"ok"},phone.token)).data.state;
      assert.equal(await result("sent"),"submitted");
      assert.equal(await result("delivery"),"delivered");
      a.reopen();
      assert.equal(await result("delivery"),"delivered");
      const {data}=await a.call("GET","messages/"+id,undefined,owner);
      assert.equal(data.attempts,1);
      assert.equal(data.history.length,1);
    });
  } finally {rmSync(dir,{recursive:true,force:true});}
});
