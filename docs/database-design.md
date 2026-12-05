# Database design

The authoritative column-by-column specification, including every type, constraint, default and index, is in the numbered files under database/migrations. IDs supplied by application code are text. Local ledger IDs use SQLite integer primary keys. All times are UTC Unix seconds. Nullable event times mean the event has not been observed.

~~~mermaid
erDiagram
 users ||--o{ sessions : authenticates
 users ||--o{ api_keys : issues
 users ||--o{ device_pairing_tokens : authorizes
 users ||--o{ devices : owns
 users ||--o{ messages : creates
 users o|--o{ audit_logs : generates
 devices ||--o{ device_events : reports
 devices ||--o{ incoming_messages : receives
 messages ||--|| message_queue : enqueues
 devices o|--o{ message_queue : claims
 messages ||--o{ message_attempts : records
 devices ||--o{ message_attempts : executes
 message_attempts ||--o{ attempt_parts : comprises
~~~

| Record | Identity, lifecycle and lookup |
|---|---|
| users | UUID and case-insensitive unique email. Encoded password hash includes algorithm parameters and salt. |
| sessions | Digest of a random opaque token. Indexed by owner and expiry. |
| api_keys | Public ID and display prefix, unique secret digest, revocation and usage counters. |
| devices | Unique token digest and tenant-scoped ID. Eligibility combines enabled, unrevoked, fresh heartbeat and SIM readiness. |
| device_pairing_tokens | Unique code digest, expiry and consumption time. Part 2 must consume atomically with device creation. |
| device_events | Tenant/device key, event type, redacted detail and creation time. |
| messages | Immutable destination and body, creation time, tenant-scoped idempotency key and priority. |
| message_queue | Exactly one job created on message insert. Holds the authoritative state, device, lease and retry eligibility time. |
| message_attempts | One record per claim number and message. Associates a known device and dispatch timestamp. |
| attempt_parts | Unique attempt and part index. Holds individual SMS submission and delivery evidence. |
| incoming_messages | Unique device/event key, sender, contents, carrier timestamp and server insertion time. |
| audit_logs | Action, resource, request correlation ID and optional user. |
| rate_windows | Independent hashed scope and start of a fixed window. Increment atomically, expire old windows. |

A composite foreign key protects the device and message ownership boundaries. The insert trigger creates a job in the same transaction as the message. QUEUED is the state at insertion. SQLite checks enforce field validity. Conditional writes in Part 2 must enforce allowed transitions, lease fencing and revocation.

### Migrations and recovery

Apply numbered files in order through Wrangler. Keep previously applied SQL immutable. For production, first verify a D1 recovery point or export, apply the migration to a separate staging database, run readiness and ownership tests, then apply to the intended remote database. To correct a deployed schema, add a forward migration. If data restoration is necessary, pause writers and gateway dispatch, restore to a separate database and reconcile device journals before reopening sending. Restoring an old queue after an SMS was transmitted can cause duplicate sends. The local seed is optional and must never be applied to production.

Migration 0002 adds attempt part counts, unique lease digests and device pairing redemption IDs, plus lifecycle audit and cancellation triggers. See docs/part-2.md for upgrade and recovery context.
