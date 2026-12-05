-- Times are UTC Unix seconds. Composite references enforce tenant ownership.
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at)
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  label TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), revoked_at INTEGER,
  last_used_at INTEGER, use_count INTEGER NOT NULL DEFAULT 0 CHECK(use_count >= 0)
) STRICT;
CREATE INDEX api_keys_owner ON api_keys(user_id,created_at);
CREATE TABLE devices (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  priority INTEGER NOT NULL DEFAULT 0, last_assigned_at INTEGER,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  battery INTEGER CHECK(battery BETWEEN 0 AND 100),
  sim_ready INTEGER CHECK(sim_ready IN (0,1)), network TEXT,
  last_seen INTEGER, revoked_at INTEGER, created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(user_id,id)
) STRICT;
CREATE INDEX devices_routing ON devices(user_id,enabled,priority DESC,last_assigned_at,last_seen);
CREATE TABLE device_pairing_tokens (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id), label TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at), consumed_at INTEGER
) STRICT;
CREATE INDEX pairing_expiry ON device_pairing_tokens(expires_at);
CREATE TABLE device_events (
  id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
  kind TEXT NOT NULL, detail TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY(user_id,device_id) REFERENCES devices(user_id,id)
) STRICT;
CREATE INDEX device_events_history ON device_events(user_id,device_id,created_at);
CREATE TABLE messages (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL, recipient TEXT NOT NULL, body TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 9),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK(length(body) BETWEEN 1 AND 1600),
  CHECK(length(recipient) BETWEEN 3 AND 16 AND substr(recipient,1,1)='+'
    AND substr(recipient,2,1) BETWEEN '1' AND '9' AND substr(recipient,2) NOT GLOB '*[^0-9]*'),
  UNIQUE(user_id,idempotency_key), UNIQUE(user_id,id)
) STRICT;
CREATE INDEX messages_history ON messages(user_id,created_at DESC,id);
CREATE TABLE message_queue (
  message_id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN
    ('queued','claimed','dispatching','submitted','delivered','failed','unknown','cancelled')),
  device_id TEXT, lease_hash TEXT, lease_until INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  available_at INTEGER NOT NULL DEFAULT (unixepoch()), updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY(user_id,message_id) REFERENCES messages(user_id,id),
  FOREIGN KEY(user_id,device_id) REFERENCES devices(user_id,id),
  CHECK(state != 'claimed' OR (device_id IS NOT NULL AND lease_hash IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK(state NOT IN ('dispatching','submitted','delivered','unknown') OR device_id IS NOT NULL)
) STRICT;
CREATE INDEX queue_ready ON message_queue(user_id,state,available_at);
CREATE INDEX queue_expiry ON message_queue(state,lease_until);
CREATE TRIGGER enqueue_message AFTER INSERT ON messages BEGIN
  INSERT INTO message_queue(message_id,user_id) VALUES (NEW.id,NEW.user_id);
END;
CREATE TABLE message_attempts (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, message_id TEXT NOT NULL, device_id TEXT NOT NULL,
  attempt_no INTEGER NOT NULL CHECK(attempt_no BETWEEN 1 AND 5),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), dispatch_at INTEGER, finished_at INTEGER, error_code TEXT,
  UNIQUE(message_id,attempt_no),
  FOREIGN KEY(user_id,message_id) REFERENCES messages(user_id,id),
  FOREIGN KEY(user_id,device_id) REFERENCES devices(user_id,id)
) STRICT;
CREATE TABLE attempt_parts (
  attempt_id TEXT NOT NULL REFERENCES message_attempts(id), part_index INTEGER NOT NULL CHECK(part_index>=0),
  sent_result INTEGER, delivery_status INTEGER, updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY(attempt_id,part_index)
) STRICT;
CREATE TABLE incoming_messages (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, device_id TEXT NOT NULL,
  device_event_key TEXT NOT NULL, sender TEXT NOT NULL, body TEXT NOT NULL, received_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()), UNIQUE(device_id,device_event_key),
  FOREIGN KEY(user_id,device_id) REFERENCES devices(user_id,id)
) STRICT;
CREATE INDEX inbox_history ON incoming_messages(user_id,received_at DESC,id);
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY, user_id TEXT REFERENCES users(id), action TEXT NOT NULL,
  resource_id TEXT, request_id TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE INDEX audit_history ON audit_logs(user_id,created_at);
CREATE TABLE rate_windows (
  bucket_hash TEXT NOT NULL, window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1 CHECK(hits > 0), PRIMARY KEY(bucket_hash,window_start)
) STRICT;
CREATE INDEX rate_expiry ON rate_windows(window_start);
