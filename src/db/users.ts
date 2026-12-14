import { getDb, isSqlConfigured } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string) {
  if (!isSqlConfigured()) {
    return null;
  }
  const db = getDb();
  if (!db) return null;

  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
        },
      })
      .returning();

    return result[0] || null;
  } catch (error) {
    console.warn('Database user upsert skipped:', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function getUsers() {
  if (!isSqlConfigured()) {
    return [];
  }
  const db = getDb();
  if (!db) return [];

  try {
    return await db.select().from(users);
  } catch (error) {
    console.warn('Database users query skipped:', error instanceof Error ? error.message : error);
    return [];
  }
}
