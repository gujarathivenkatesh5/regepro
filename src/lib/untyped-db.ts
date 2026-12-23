// Typed query-builder shim for VPS-migration tables not yet present in the
// auto-generated Supabase `Database` type (`src/integrations/supabase/types.ts`).
// Zero `any` types: callers pass an explicit row interface or fall back to `DbRow`.

export type JsonValue =
  string | number | boolean | null | { [key: string]: JsonValue } | JsonValue[];

export type DbRow = Record<string, unknown>;

export interface DbError {
  message: string;
  code?: string;
}

export interface DbListResponse<T> {
  data: T[] | null;
  error: DbError | null;
  count: number | null;
}

export interface DbSingleResponse<T> {
  data: T | null;
  error: DbError | null;
}

export interface UntypedQueryBuilder<T = DbRow> extends PromiseLike<DbListResponse<T>> {
  select: (
    columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ) => UntypedQueryBuilder<T>;
  insert: (values: DbRow | DbRow[]) => UntypedQueryBuilder<T>;
  update: (values: DbRow) => UntypedQueryBuilder<T>;
  upsert: (
    values: DbRow | DbRow[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ) => UntypedQueryBuilder<T>;
  delete: () => UntypedQueryBuilder<T>;
  eq: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  neq: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  in: (column: string, values: unknown[]) => UntypedQueryBuilder<T>;
  is: (column: string, value: boolean | null) => UntypedQueryBuilder<T>;
  not: (column: string, operator: string, value: unknown) => UntypedQueryBuilder<T>;
  gte: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  lte: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  gt: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  lt: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  ilike: (column: string, pattern: string) => UntypedQueryBuilder<T>;
  or: (filters: string) => UntypedQueryBuilder<T>;
  contains: (column: string, value: unknown) => UntypedQueryBuilder<T>;
  order: (
    column: string,
    options?: { ascending?: boolean; nullsFirst?: boolean },
  ) => UntypedQueryBuilder<T>;
  limit: (count: number) => UntypedQueryBuilder<T>;
  range: (from: number, to: number) => UntypedQueryBuilder<T>;
  single: () => PromiseLike<DbSingleResponse<T>>;
  maybeSingle: () => PromiseLike<DbSingleResponse<T>>;
}

export interface UntypedDbClient {
  from: <T = DbRow>(table: string) => UntypedQueryBuilder<T>;
}

export function asUntypedDb(client: unknown): UntypedDbClient {
  return client as UntypedDbClient;
}
