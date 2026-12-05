import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import api from "../services/api/src/index.ts";

const sql = file => readFileSync(new URL("../database/"+file,import.meta.url),"utf8");
function database(t, migrate=true) {
  const db = new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec("PRAGMA foreign_keys=ON");
  if (migrate) {
    db.exec(sql("migrations/0001_initial.sql"));
    db.exec(sql("migrations/0002_gateway.sql"));
  }
  return db;
}
function fixture(db) {
  db.exec(`INSERT INTO users(id,email,password_hash) VALUES('a','a@test.invalid','test'),('b','b@test.invalid','test');
    INSERT INTO devices(id,user_id,name,token_hash) VALUES('p','b','phone','test-only');`);
}
function enqueue(db, id="m", owner="a", key="k", number="+919000000000") {
  db.prepare("INSERT INTO messages(id,user_id,idempotency_key,recipient,body) VALUES (?,?,?,?,?)")
    .run(id,owner,key,number,"consented test fixture");
}
function request(db, path="/api/health", method="GET") {
  // SQLite executes the actual SQL. Only the D1 transport is adapted for this test.
  return api.fetch(new Request("http://localhost"+path,{method}),{
    DB:{prepare:sql=>({first:async()=>db.prepare(sql).get()})}
  });
}
test("migrated database answers the Worker readiness contract",async t=>{
  const res=await request(database(t));
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{service:"SmartSMS",database:"ready",schema:2});
});
test("unmigrated database returns a redacted traceable error",async t=>{
  const res=await request(database(t,false));
  assert.equal(res.status,503);
  assert.deepEqual(await res.json(),{error:{code:"database_unavailable",requestId:res.headers.get("x-request-id")}});
});
test("routing distinguishes unknown path from unsupported method",async t=>{
  const db=database(t);
  assert.equal((await request(db,"/")).status,404);
  const res=await request(db,"/api/health","POST");
  assert.equal(res.status,405); assert.equal(res.headers.get("allow"),"GET");
});
test("insert enqueues exactly once per tenant and idempotency key",t=>{
  const db=database(t); fixture(db); enqueue(db);
  assert.throws(()=>enqueue(db,"m2"),/UNIQUE/);
  enqueue(db,"m3","b");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM message_queue WHERE state='queued'").get().n,2);
});
test("rollback removes both the original message and its queue job",t=>{
  const db=database(t); fixture(db); db.exec("BEGIN"); enqueue(db); db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM message_queue").get().n,0);
});
test("tenant ownership forbids assigning another account's phone",t=>{
  const db=database(t); fixture(db); enqueue(db);
  assert.throws(()=>db.exec("UPDATE message_queue SET device_id='p'"),/FOREIGN KEY/);
});
test("claims require a lease and an owner",t=>{
  const db=database(t); fixture(db); enqueue(db);
  assert.throws(()=>db.exec("UPDATE message_queue SET state='claimed'"),/CHECK/);
});
test("malformed recipient rejected before a job exists",t=>{
  const db=database(t); fixture(db);
  assert.throws(()=>enqueue(db,"m","a","k","+9112A"),/CHECK/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM message_queue").get().n,0);
});
test("development seed is idempotent and never queues an SMS",t=>{
  const db=database(t); const seed=sql("seeds/local.sql"); db.exec(seed); db.exec(seed);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM audit_logs").get().n,1);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM messages").get().n,0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
});
