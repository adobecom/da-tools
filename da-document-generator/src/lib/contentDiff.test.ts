import { describe, expect, it } from 'vitest';
import { compareContent, contentDiffRows } from './contentDiff';
import { buildBakedDoc } from './buildDoc';

describe('content comparison', () => {
  it('ignores formatting, attribute/class order, and generated-only metadata', () => {
    const current = '<head><title>Test</title><meta name="description" content="Test"></head><main><div><p class="b a" title="Title">Hello world</p></div></main>';
    const template = '<head>\n<title>Test</title>\n<meta content="Test" name="description">\n</head><main>\n  <div>\n    <p title="Title" class="a b"> Hello   world </p>\n  </div>\n</main>';
    const proposed = buildBakedDoc(template, {}, { generatedBatch: '2026-01-01T00:00:00Z' });
    const comparison = compareContent(current, proposed);
    expect(comparison.status).toBe('unchanged');
    expect(comparison.after.generatedMetadata['generated-batch']).toBe('2026-01-01T00:00:00Z');
    expect(comparison.after.lines.join('\n')).not.toContain('last-updated');
  });

  it.each([
    ['text', '<p>Old</p>', '<p>New</p>'],
    ['link URL', '<a href="/old">Read</a>', '<a href="/new">Read</a>'],
    ['image', '<img src="/old.png" alt="Old">', '<img src="/new.png" alt="New">'],
    ['block structure', '<div class="hero"><p>Hello</p></div>', '<div class="cards"><p>Hello</p></div>'],
    ['metadata', '<div class="metadata"><div><div>title</div><div>Old</div></div></div>',
      '<div class="metadata"><div><div>title</div><div>New</div></div></div>'],
  ])('highlights meaningful changes to %s', (_, current, proposed) => {
    const comparison = compareContent(`<main>${current}</main>`, `<main>${proposed}</main>`);
    const { rows } = contentDiffRows(comparison);
    expect(comparison.status).toBe('changed');
    expect(rows.some((row) => row.beforeChanged)).toBe(true);
    expect(rows.some((row) => row.afterChanged)).toBe(true);
  });

  it('preserves significant inline and preformatted whitespace', () => {
    expect(compareContent('<p>Hello <a>world</a></p>', '<p>Hello<a>world</a></p>').status).toBe('changed');
    expect(compareContent('<pre>a  b\nc</pre>', '<pre>a b\nc</pre>').status).toBe('changed');
    expect(compareContent('<code>a  b</code>', '<code>a b</code>').status).toBe('changed');
    expect(compareContent('<span style="white-space: pre">a  b</span>', '<span style="white-space: pre">a b</span>').status).toBe('changed');
  });

  it('treats only missing source as new, not an empty existing file', () => {
    expect(compareContent(null, '<main>New</main>').status).toBe('new');
    expect(compareContent('', '<main>New</main>').status).toBe('changed');
  });

  it('shows an explicit full-document fallback for very large differences', () => {
    const comparison = compareContent('<main>Old</main>',
      `<main>${Array.from({ length: 2500 }, (_, index) => `<p>${index}</p>`).join('')}</main>`);
    expect(contentDiffRows(comparison).highlightsOmitted).toBe(true);
    expect(comparison.before?.lines.join('\n')).toContain('Old');
    expect(comparison.after.lines.join('\n')).toContain('2499');
  });
});
