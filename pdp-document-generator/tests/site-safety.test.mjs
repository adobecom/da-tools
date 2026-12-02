import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const sentinel = 'synthetic-production-token-regression-marker';
// Otherwise the module-loading dev server sets NODE_ENV=development for the later build.
process.env.NODE_ENV = 'production';
const server = await createServer({
  root,
  configFile: false,
  envFile: false,
  logLevel: 'silent',
  server: { middlewareMode: true },
  define: { 'import.meta.env.VITE_DA_TOKEN': JSON.stringify(sentinel) },
});
after(() => server.close());

const { SITES, isPathWithinSite, isConfigWithinSite } = await server.ssrLoadModule('/src/sites.ts');
const { rowToOutputPath } = await server.ssrLoadModule('/src/lib/generate.ts');
const { getToken, setToken } = await server.ssrLoadModule('/src/api/daApi.ts');

test('allows normal paths, extensions, nested slugs and encoded spaces for both sites', () => {
  for (const site of Object.values(SITES)) {
    for (const suffix of ['', '/', '/drafts/print', '/drafts/item.html', '/config.json', '/drafts/my%20item']) {
      assert.equal(isPathWithinSite(`${site.daRoot}${suffix}`, site), true, suffix);
    }
    assert.equal(isPathWithinSite(`${site.daRoot}-other/drafts`, site), false);
    const other = Object.values(SITES).find((candidate) => candidate !== site);
    assert.equal(isPathWithinSite(other.daRoot, site), false);
  }
});

test('rejects traversal and ambiguous URL syntax in output slugs and config paths', () => {
  const attacks = [
    '..', '.', '%2e%2e', '%2E%2E', '.%2e', '%2e.', '%2e',
    '%2f..', '%5c..', '..\\other', '%', '%ZZ', '%E0%A4',
    '?ignored/../../other', '#ignored/../../other', '%3fquery', '%23fragment',
    '.\t.', '.%09.', '%00',
  ];
  for (const site of Object.values(SITES)) {
    for (const attack of attacks) {
      const path = `${site.daRoot}/${attack}/other-repo/document`;
      assert.equal(isPathWithinSite(path, site), false, path);
      assert.equal(isConfigWithinSite({
        productType: 'test',
        templatePath: `${site.daRoot}/template`,
        outputDir: path,
      }, site), false, path);
      assert.equal(isConfigWithinSite({
        productType: 'test',
        templatePath: path,
        outputDir: site.daRoot,
      }, site), false, path);
      const output = rowToOutputPath({ _id: '1', url_slug: `${attack}/other-repo/document` }, site.daRoot);
      assert.equal(isPathWithinSite(output, site), false, output);
    }
  }
});

test('authentication uses only explicitly initialized tokens and clears to null', () => {
  assert.equal(getToken(), null);
  setToken('synthetic-runtime-token');
  assert.equal(getToken(), 'synthetic-runtime-token');
  setToken(null);
  assert.equal(getToken(), null);
});

test('production application does not embed a build-time local token', async () => {
  const result = await build({
    root,
    envFile: false,
    logLevel: 'silent',
    define: { 'import.meta.env.VITE_DA_TOKEN': JSON.stringify(sentinel) },
    build: { write: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((bundle) => bundle.output);
  for (const output of outputs) {
    const contents = output.type === 'chunk' ? output.code : String(output.source);
    assert.equal(contents.includes(sentinel), false, output.fileName);
  }
});
