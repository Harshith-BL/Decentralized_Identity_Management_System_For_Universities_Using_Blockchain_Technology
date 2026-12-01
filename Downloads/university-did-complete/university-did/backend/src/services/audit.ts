import { db } from "../db";

export async function audit(actorEmail: string, action: string, entityType: string, entityId: string, details?: unknown) {
  await db.auditLog.create({
    data: { actorEmail, action, entityType, entityId, details: (details ?? undefined) as any },
  });
}
