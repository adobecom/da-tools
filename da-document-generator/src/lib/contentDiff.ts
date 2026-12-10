import { diffArrays } from 'diff';
import { readMetadataBlockFromDoc } from './metadata';

const GENERATED_KEYS = ['generated-batch', 'last-updated'] as const;
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'dd', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'head', 'header', 'hr', 'html', 'li', 'main', 'nav', 'ol', 'p',
  'pre', 'section', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
]);
const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr',
]);

export interface NormalizedContent {
  lines: string[];
  generatedMetadata: Record<string, string>;
}

export interface ContentComparison {
  status: 'new' | 'changed' | 'unchanged';
  before: NormalizedContent | null;
  after: NormalizedContent;
}

export interface DiffRow {
  before: string | null;
  after: string | null;
  beforeChanged: boolean;
  afterChanged: boolean;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function isBlock(node: ChildNode | null): boolean {
  return node instanceof Element && (BLOCK_TAGS.has(node.localName) || node.localName === 'br');
}

function textContent(node: ChildNode, preserveWhitespace: boolean): string {
  const text = node.textContent ?? '';
  if (preserveWhitespace) return text;
  if (node.parentElement?.localName === 'head' && !text.trim()) return '';
  let normalized = text.replace(/[ \t\r\n\f]+/g, ' ');
  if (isBlock(node.parentElement)) {
    if (!node.previousSibling || isBlock(node.previousSibling)) normalized = normalized.trimStart();
    if (!node.nextSibling || isBlock(node.nextSibling)) normalized = normalized.trimEnd();
  }
  return normalized;
}

export function normalizeContent(html: string): NormalizedContent {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const metadata = readMetadataBlockFromDoc(doc);
  const generatedMetadata: Record<string, string> = {};
  for (const key of GENERATED_KEYS) {
    if (key in metadata) generatedMetadata[key] = metadata[key];
  }
  for (const block of doc.querySelectorAll('div.metadata')) {
    for (const row of Array.from(block.children)) {
      const key = row.children[0]?.textContent?.trim().toLowerCase();
      if (GENERATED_KEYS.some((generated) => generated === key)) row.remove();
    }
    if (block.children.length === 0 && !block.textContent?.trim()) {
      const parent = block.parentElement;
      block.remove();
      // The builder creates a plain section wrapper when adding timestamp-only metadata.
      if (parent?.localName === 'div' && parent.attributes.length === 0
        && parent.children.length === 0 && !parent.textContent?.trim()) parent.remove();
    }
  }

  const lines: string[] = [];
  function visit(node: ChildNode, depth: number, preserveWhitespace = false) {
    const indent = '  '.repeat(depth);
    if (node.nodeType === Node.TEXT_NODE) {
      const text = textContent(node, preserveWhitespace);
      if (text) lines.push(...escapeHtml(text).split('\n').map((line) => `${indent}${line}`));
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.localName;
    const attributes = Array.from(node.attributes)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, value }) => {
        const normalized = name === 'class' ? value.split(/\s+/).filter(Boolean).sort().join(' ') : value;
        return ` ${name}="${escapeHtml(normalized)}"`;
      }).join('');
    lines.push(`${indent}<${tag}${attributes}>`);
    const whiteSpace = node instanceof HTMLElement ? node.style.whiteSpace : '';
    const preserve = preserveWhitespace || tag === 'pre' || tag === 'code' || tag === 'textarea'
      || tag === 'script' || tag === 'style'
      || (!!whiteSpace && whiteSpace !== 'normal' && whiteSpace !== 'nowrap');
    node.childNodes.forEach((child) => visit(child, depth + 1, preserve));
    if (!VOID_TAGS.has(tag)) lines.push(`${indent}</${tag}>`);
  }
  visit(doc.documentElement, 0);
  return { lines, generatedMetadata };
}

export function compareContent(currentHtml: string | null, proposedHtml: string): ContentComparison {
  const before = currentHtml === null ? null : normalizeContent(currentHtml);
  const after = normalizeContent(proposedHtml);
  return {
    before,
    after,
    status: before === null ? 'new'
      : before.lines.join('\n') === after.lines.join('\n') ? 'unchanged' : 'changed',
  };
}

export function contentDiffRows(comparison: ContentComparison): { rows: DiffRow[]; highlightsOmitted: boolean } {
  const before = comparison.before?.lines ?? [];
  const after = comparison.after.lines;
  const changes = diffArrays(before, after, { maxEditLength: 2000, timeout: 100 });
  if (!changes) return { rows: [], highlightsOmitted: true };

  const rows: DiffRow[] = [];
  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    if (!change.added && !change.removed) {
      rows.push(...change.value.map((line) => ({
        before: line, after: line, beforeChanged: false, afterChanged: false,
      })));
      continue;
    }
    const removed = change.removed ? change.value : [];
    let added = change.added ? change.value : [];
    if (change.removed && changes[index + 1]?.added) {
      added = changes[index + 1].value;
      index += 1;
    }
    for (let line = 0; line < Math.max(removed.length, added.length); line += 1) {
      rows.push({
        before: removed[line] ?? null,
        after: added[line] ?? null,
        beforeChanged: line < removed.length,
        afterChanged: line < added.length,
      });
    }
  }
  return { rows, highlightsOmitted: false };
}
