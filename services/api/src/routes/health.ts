import type { Health } from "../../../../packages/contracts/src/index.ts";
import { schemaReady } from "../repositories/readiness.ts";

export async function health(db: D1Database): Promise<Health> {
  if (!(await schemaReady(db))) throw new Error("Migration required");
  return {service: "SmartSMS", database: "ready", schema: 2};
}
