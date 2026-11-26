export type ReadPage<T> = { data: T[] | null; error: { message: string } | null };

/** Advance by the actual returned size, not the requested size: API ceilings may be lower. */
export async function readAllPages<T>(page: (from: number, to: number) => PromiseLike<ReadPage<T>>, size = 500): Promise<T[]> {
  if (!Number.isInteger(size) || size < 1) throw new Error("Invalid page size");
  const rows: T[] = [];
  for (;;) {
    const result = await page(rows.length, rows.length + size - 1);
    if (result.error) throw new Error(result.error.message);
    if (!result.data) throw new Error("The requested records could not be read");
    if (!result.data.length) return rows;
    rows.push(...result.data);
  }
}