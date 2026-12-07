import type { CsvRow } from '../types';

/**
 * Rows that repeat a template ID (`product_id`) within the same use case (`product_type`,
 * which maps to a product folder). The same template ID across different use cases is allowed.
 */
export function findDuplicateProductIdRowIds(rows: CsvRow[]): Set<string> {
  const byUseCaseAndId = new Map<string, string[]>();
  for (const row of rows) {
    const id = row['product_id']?.trim();
    if (!id) continue;
    const key = JSON.stringify([row['product_type']?.trim() ?? '', id]);
    const ids = byUseCaseAndId.get(key);
    if (ids) ids.push(row._id);
    else byUseCaseAndId.set(key, [row._id]);
  }
  return new Set([...byUseCaseAndId.values()].filter((ids) => ids.length > 1).flat());
}
