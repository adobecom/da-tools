import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  envFile: false,
  logLevel: 'silent',
  server: { middlewareMode: true },
});
after(() => server.close());

const { findDuplicateProductIdRowIds } = await server.ssrLoadModule('/src/lib/duplicates.ts');

const row = (_id, product_id, product_type, url_slug = `slug-${_id}`) => ({ _id, product_id, product_type, url_slug });

test('flags the same template ID within the same use case, even with different slugs', () => {
  const dupes = findDuplicateProductIdRowIds([row('0', 'T1', 'poster'), row('1', 'T1', 'poster'), row('2', 'T2', 'poster')]);
  assert.deepEqual([...dupes].sort(), ['0', '1']);
});

test('allows the same template ID across different use cases', () => {
  const dupes = findDuplicateProductIdRowIds([row('0', 'T1', 'poster'), row('1', 'T1', 'flyer')]);
  assert.equal(dupes.size, 0);
});

test('trims values, ignores blank IDs, and groups rows with no product type together', () => {
  const dupes = findDuplicateProductIdRowIds([
    row('0', ' T1 ', ''), row('1', 'T1', undefined), row('2', '', 'poster'), row('3', '  ', 'poster'),
  ]);
  assert.deepEqual([...dupes].sort(), ['0', '1']);
});
