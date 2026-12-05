# Part 2 API

All paths below follow /api. Times are UTC Unix seconds. Content-Type application/json is required for JSON request bodies. Bodies are limited to 16 KiB. Lists return {"items":[...]} with up to 50 rows and accept ?offset=0 unless specified. Errors use {"error":{"code":"invalid_login","requestId":"..."}} and X-Request-Id. Responses use Cache-Control: no-store.

**S** means user session cookie, **K** an API key bearer, **D** a gateway bearer. Keys can read/write messages and read inbox/analytics. Only a session can issue credentials or administer phones. On mutating browser requests use the configured origin. A CLI that sends a session cookie without Origin must send X-SmartSMS-Client: cli. External production URLs require HTTPS. Origin checking assumes a single trusted browser origin.

| Method and path | Access | JSON request or parameter | Success response |
|---|---|---|---|
| GET /health | Public | — | 200 {service:"SmartSMS",database:"ready",schema:2} |
| POST /auth/register | Public, remote invite | {email,password,invite?}; password 12–256 characters | 201 {id,email} |
| POST /auth/login | Public | {email,password} | 200 {id,email} and 24-hour HttpOnly SameSite=Strict cookie, Secure over HTTPS |
| POST /auth/logout | S | No body | 200 {ok:true}; session deleted |
| GET /auth/me | S | — | 200 {id,email,created_at} |
| POST /devices/pairing | S | {label} | 201 {code,expiresIn:300,qrPayload,qrSvg} |
| POST /devices/pair | Public, valid code | {code} | 201 {id,token}; displayed once |
| GET /devices | S | offset | 200 device list |
| GET /devices/:id | S | — | 200 device with last 20 events |
| PATCH /devices/:id | S | {priority:0..9} | 200 {id,priority} |
| DELETE /devices/:id | S | No body | 200 {ok:true}; soft revocation |
| POST /devices/:id/heartbeat | D, own device | {enabled,simReady,network,battery?,errorCode?} | 200 {ok:true} |
| POST /messages | S/K | {recipient,body,priority?}, required Idempotency-Key header | 202 message; 200 on identical replay |
| GET /messages | S/K | offset | 200 message list, newest creation first |
| GET /messages/:id | S/K | — | 200 message with history array |
| POST /messages/:id/cancel | S/K | No body; queued or claimed only | 200 {state:"cancelled"} |
| POST /messages/:id/retry | S/K | No body; failed before dispatch and below attempt cap | 200 {state:"queued"} |
| GET /gateway/jobs | D | Up to 16 eligible jobs, highest message priority first | 200 {items:[{id,priority}]} |
| POST /gateway/jobs/:id/claim | D | {lease}; unique random value generated and journaled by client | 200 {id,recipient,body,attempt,lease_until} |
| POST /devices/:id/acknowledge | D, own device | {messageId,lease,parts:1..32} | 200 {acknowledged:true,fresh:true}; matching replay returns fresh:false |
| POST /gateway/jobs/:id/result | D | {lease,kind:"sent" or "delivery",part,outcome:"ok" or "failed"} | 200 {state} |
| POST /gateway/jobs/:id/result | D | {lease,kind:"preflight",retryable:boolean} before dispatch | 200 {recorded:true} |
| POST /gateway/incoming-sms | D | {eventKey,sender,body,receivedAt} | 201 {id}; identical replay 200 |
| GET /inbox | S/K | offset | 200 list of {id,device_id,sender,body,received_at} |
| GET /analytics/overview | S/K | — | 200 totals, submissionRate and failureRate |
| GET /analytics/messages | S/K | ?period=day, week or month | 200 {period,items:[{bucket,total,delivered,failed}]}; latest 90 nonempty buckets |
| GET /analytics/devices | S/K | offset | 200 device health and completed-attempt counts |
| POST /api-keys | S | {label} | 201 {id,key}; save key now |
| GET /api-keys | S | offset | 200 list with prefix, use_count and timestamps |
| DELETE /api-keys/:id | S | No body | 200 {ok:true} |

### Concrete example

~~~http
POST /api/messages HTTP/1.1
Authorization: Bearer <generated API key>
Content-Type: application/json
Idempotency-Key: demo-order-001

{"recipient":"+12025550100","body":"Test message","priority":3}
~~~

Typical HTTP 202 response:

~~~json
{"id":"a-generated-uuid","recipient":"+12025550100","body":"Test message","priority":3,"created_at":1796126400,"state":"queued","device_id":null,"attempts":0,"updated_at":1796126400}
~~~

The demo script in scripts/demo.mjs provides an executable request/response workflow for pairing, transmission and receiving. Its isolated account uses simulated callbacks. It never calls a modem.

### Validation, errors and replay

- 400 invalid field or JSON, 401 missing/expired/revoked credential, 403 wrong role, wrong device, invalid browser origin or missing invitation, 404 unknown record/route, 405 unsupported method, 409 lifecycle or deduplication conflict, 413 oversized body, 415 wrong content type, 429 minute budget exhausted, 500 unexpected internal error, 503 migration/readiness failure.
- Registration and login each allow 10 attempts per IP per fixed UTC minute. Pair redemption allows 12 per IP. Authenticated requests allow 60 per API key and 240 per session/device per minute. Retry-After gives seconds until the next window. API key use_count counts recognized credential attempts before the rate check. Locally anonymous requests share the local IP bucket.
- Send accepts E.164-shaped recipients, nonblank text up to 1,600 JavaScript UTF-16 code units and priority 0–9. Keys are 8–128 characters. Reuse with different recipient, body or priority yields 409.
- Heartbeat network is wifi, cellular, ethernet, other or unknown. Battery is nullable, otherwise 0–100. A fresh heartbeat is at most 120 seconds old. Device response flags are SQLite integers 0/1. Incoming senders may be alphanumeric. Incoming event keys are 8–128 characters. Reuse with changed content yields 409.
- Claim lease is a 32–64 character random URL-safe string; a fresh UUID per attempt works. Retry a timed-out claim with its original lease. The live claim expires after 90 seconds. Lease hashes and device IDs fence callbacks. Manual retry never resets the five-claim cap.
- A fresh acknowledgement permits one journaled local modem call. A replay is evidence of a previous acknowledgement. A client that cannot prove the modem call never started must surface an uncertain outcome. It must never re-invoke the modem solely because an HTTP request timed out.
- Part indices start at zero. Upload terminal delivery results only. Preserve intermediate carrier reports in the handset journal. The first terminal result per field wins. Identical events replay safely; contradictory results return 409. A single confirmed part failure makes the aggregate failed, even when some parts may have reached the handset. Automatic resend is disabled once dispatch was acknowledged.
- After 15 minutes without progress, dispatching becomes unknown on the next scheduled sweep or gateway poll. Late results still reconcile it. Submitted may persist indefinitely without a delivery report. Expired pre-dispatch claims use exponential backoff starting at 5 seconds; the fifth failure is terminal.
- Analytics group creation times in UTC, with Monday-based year/week (%Y-%W). Empty buckets are omitted. Rates divide successful submissions or terminal failures by all outgoing messages. A later delivery failure may count in both submitted and failed. Zero denominator returns zero.
