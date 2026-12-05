ALTER TABLE message_attempts ADD COLUMN part_count INTEGER CHECK(part_count BETWEEN 1 AND 32);
ALTER TABLE device_pairing_tokens ADD COLUMN paired_device_id TEXT;
CREATE UNIQUE INDEX pairing_device ON device_pairing_tokens(paired_device_id) WHERE paired_device_id IS NOT NULL;
CREATE INDEX attempts_device ON message_attempts(device_id,created_at);
CREATE INDEX queue_owned ON message_queue(device_id,state);
CREATE TRIGGER audit_job_state AFTER UPDATE OF state ON message_queue
WHEN NEW.state <> OLD.state BEGIN
  INSERT INTO audit_logs(user_id,action,resource_id,request_id)
  VALUES(NEW.user_id,'message.' || NEW.state,NEW.message_id,lower(hex(randomblob(16))));
END;
CREATE TRIGGER audit_device_created AFTER INSERT ON devices BEGIN
  INSERT INTO device_events(user_id,device_id,kind) VALUES(NEW.user_id,NEW.id,'paired');
END;
CREATE TRIGGER audit_device_revoked AFTER UPDATE OF revoked_at ON devices
WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN
  INSERT INTO device_events(user_id,device_id,kind) VALUES(NEW.user_id,NEW.id,'revoked');
END;
ALTER TABLE message_attempts ADD COLUMN lease_digest TEXT;
CREATE UNIQUE INDEX attempt_lease ON message_attempts(lease_digest);
CREATE TRIGGER audit_account AFTER INSERT ON users BEGIN
  INSERT INTO audit_logs(user_id,action,resource_id,request_id) VALUES(NEW.id,'user.registered',NEW.id,lower(hex(randomblob(16))));
END;
CREATE TRIGGER audit_login AFTER INSERT ON sessions BEGIN
  INSERT INTO audit_logs(user_id,action,request_id) VALUES(NEW.user_id,'session.created',lower(hex(randomblob(16))));
END;
CREATE TRIGGER audit_key_created AFTER INSERT ON api_keys BEGIN
  INSERT INTO audit_logs(user_id,action,resource_id,request_id) VALUES(NEW.user_id,'key.created',NEW.id,lower(hex(randomblob(16))));
END;
CREATE TRIGGER audit_key_revoked AFTER UPDATE OF revoked_at ON api_keys WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN
  INSERT INTO audit_logs(user_id,action,resource_id,request_id) VALUES(NEW.user_id,'key.revoked',NEW.id,lower(hex(randomblob(16))));
END;
CREATE TRIGGER close_cancelled_claim AFTER UPDATE OF state ON message_queue WHEN NEW.state='cancelled' AND OLD.state='claimed' BEGIN
  UPDATE message_attempts SET finished_at=unixepoch(),error_code='CANCELLED' WHERE message_id=NEW.message_id AND attempt_no=OLD.attempts;
END;
