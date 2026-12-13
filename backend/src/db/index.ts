import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import * as schema from './schema/index.ts';

export type AppDatabase = PostgresJsDatabase<typeof schema>;

export interface DbHandle {
  db: AppDatabase;
  sql: Sql;
  close: () => Promise<void>;
}

export function createDbHandle(databaseUrl: string): DbHandle {
  const sql = postgres(databaseUrl, {
    max: 20,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
  });
  const db = drizzle(sql, { schema, casing: 'snake_case' });
  return {
    db,
    sql,
    close: () => sql.end({ timeout: 5 }),
  };
}

export { schema };
