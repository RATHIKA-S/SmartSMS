-- Local development only. One diagnostic event, no accounts, tokens or SMS.
INSERT INTO audit_logs(action,request_id)
SELECT 'demo.schema_ready','local-seed'
WHERE NOT EXISTS (SELECT 1 FROM audit_logs WHERE request_id='local-seed');
