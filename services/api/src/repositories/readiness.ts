export async function schemaReady(db: D1Database): Promise<boolean> {
  // A read checks the actual migration, without relying on seed or customer data.
  const row = await db.prepare(
    "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='index' AND name='attempt_lease') AS ready"
  ).first<{ready: number}>();
  return row?.ready === 1;
}
