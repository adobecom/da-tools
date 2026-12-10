import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { compareContent } from '../lib/contentDiff';
import ContentDiffPanel from './ContentDiffPanel';

it('displays source markup as inert text, including links, images, and scripts', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const comparison = compareContent(null,
    '<main><a href="/target">Link</a><img src="/image.png"><script>window.diffExecuted = true</script></main>');
  try {
    await act(async () => root.render(<ContentDiffPanel comparison={comparison} />));
    expect(container.textContent).toContain('href="/target"');
    expect(container.textContent).toContain('src="/image.png"');
    expect(container.textContent).toContain('window.diffExecuted = true');
    expect(container.querySelector('a, img, script')).toBeNull();
    expect(container.textContent).toContain('No existing DA document');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
