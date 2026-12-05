// A demonstration account with a unique email ensures the simulated job cannot reach a real gateway.
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
export async function demo(fetcher=fetch,origin="http://127.0.0.1:8787"){
  const email=randomUUID()+"@demo.invalid", password=randomUUID()+randomUUID();
  let cookie="";
  async function call(method,path,body,credential="",extra={}){
    const headers={"content-type":"application/json","x-smartsms-client":"cli",...extra};
    if(credential)headers.authorization="Bearer "+credential;
    else if(cookie)headers.cookie=cookie;
    const r=await fetcher(origin+"/api/"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok)throw new Error(method+" "+path+" HTTP "+r.status+" "+JSON.stringify(data));
    if(r.headers.has("set-cookie"))cookie=r.headers.get("set-cookie").split(";")[0];
    return data;
  }
  await call("POST","auth/register",{email,password});
  await call("POST","auth/login",{email,password});
  const pair=await call("POST","devices/pairing",{label:"Simulated handset"});
  const phone=await call("POST","devices/pair",{code:pair.code});
  const d="devices/"+phone.id;
  await call("POST",d+"/heartbeat",{enabled:true,simReady:true,battery:80,network:"wifi"},phone.token);
  const msg=await call("POST","messages",{recipient:"+12025550100",body:"Simulated carrier test"}, "",{"idempotency-key":randomUUID()});
  const job="gateway/jobs/"+msg.id;
  const list=await call("GET","gateway/jobs",undefined,phone.token);
  assert.equal(list.items[0].id,msg.id);
  const lease=randomUUID();
  await call("POST",job+"/claim",{lease},phone.token);
  await call("POST",d+"/acknowledge",{messageId:msg.id,parts:1,lease},phone.token);
  const sent=await call("POST",job+"/result",{lease,kind:"sent",part:0,outcome:"ok"},phone.token);
  assert.equal(sent.state,"submitted");
  const receipt=await call("POST",job+"/result",{lease,kind:"delivery",part:0,outcome:"ok"},phone.token);
  assert.equal(receipt.state,"delivered");
  await call("POST","gateway/incoming-sms",{eventKey:randomUUID(),sender:"+12025550100",body:"Simulated reply",receivedAt:Math.floor(Date.now()/1000)},phone.token);
  const summary=await call("GET","analytics/overview");
  assert.equal(summary.delivered,1);assert.equal(summary.incoming,1);
  await call("DELETE",d);await call("POST","auth/logout");
  return summary;
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  console.log("Local test account, simulated results only.");
  console.log(await demo());
}
