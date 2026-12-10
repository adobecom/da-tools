# DA Document Generator

A generic DA tool: fill a template document's `{{placeholder}}` tokens from a spreadsheet (CSV/XLSX) or JSON file and write the resulting documents to DA. A more general sibling of the [pdp-document-generator](../pdp-document-generator/), with the product-specific logic stripped out.

Opens in DA at: **https://da.live/app/adobecom/da-tools/da-document-generator/dist/index**

## What it does

1. **Data** — upload a CSV/XLSX/JSON file or choose **Use JSON URL** to fetch published JSON (an array of objects or a DA sheet `{ "data": [...] }`). URL loading requires unauthenticated, cross-origin access; DA credentials are never sent to the data URL. Each column becomes a `{{column}}` token; pick which rows to generate.
2. **Template & target** — point at a DA template document (path or URL). The tool fetches it, lists its `{{tokens}}`, and flags any token with no matching data column. Choose the output directory and the data column that names each document.
3. **Review changes** — each output path shows **New**, **Changed**, **Unchanged**, or **Comparison failed**. **View diff** expands a read-only, side-by-side comparison of current DA source and proposed output. Text, links, images, block structure, and authored metadata are compared; formatting noise and generated timestamps are excluded, with timestamps shown separately. **Refresh comparison** re-reads DA without writing anything.
4. **Generate** — writes the exact reviewed HTML for each selected row (versioning any existing doc first), then preview / publish per row or in bulk. Generation waits for successful comparisons; read errors and duplicate output paths block it. Input changes invalidate comparisons. Existing source is re-read before writing; a changed, newly created, or deleted document blocks that row, as does a failed backup. Reset results to prepare another generation.

Enable **Generate only new or changed documents** to create missing paths and update only paths with
detected content differences. Unchanged documents are skipped without backups or writes and are excluded
from bulk actions. Generated timestamps and formatting noise do not count as differences. The option is
off by default; if every selected document is unchanged, Generate is disabled with a no-changes message.

The comparison uses **DA source**, not the published page. Source rechecks are conservative and include
timestamp/formatting changes. They are not an atomic lock: another edit between the final read and write
can still race with generation.

## Remembered inputs

Steps 1-3 remember the last template path, data-source mode, successfully loaded JSON URL, output
directory, and document-name column in this browser's local storage. On reopening in URL mode, the tool
fetches that URL again without credentials and selects the freshly loaded rows. It never restores old
dataset contents, row selections, generation results, permissions, or DA tokens. Local files must be
selected again. A remembered document-name column must exist and contain values in the selected rows
before generation is enabled.

Settings are scoped to the tool's browser origin (including the feature-branch host), not shared across
devices or branches. Blocked/corrupt browser storage shows a warning; the current inputs remain usable.

## Rendered diffs: investigation

**Recommended next view: an authored-content diff**, alongside the existing HTML view. Render the same
stored review snapshots as headings, paragraphs, links, images and DA blocks (editor-style tables), with
inline insertions/deletions and outlines for changed blocks. This stays read-only, needs no preview
publication, and is more useful to authors than HTML tags. It requires a sanitized DOM renderer and
structure-aware diffing; links/media must resolve against the target document's site/path. Preserve a
separate explanation for changed link URLs, image sources and metadata, which text-only diffs miss.

DA already has relevant prior art in its [authored comparison renderer](https://da.live/blocks/canvas/ew-comparison/comparison.js)
and [HTML diff presentation](https://da.live/blocks/edit/prose/diff/generate-diff.js). These are internal
modules rather than stable APIs to import directly. The [SDK's `openComparison`](https://da.live/nx/utils/sdk.js)
accepts existing source paths or editor/preview/live operands, not arbitrary proposed HTML; the
[standalone app shell](https://da.live/nx/blocks/shell/panels.js) does not route comparison actions. The
editor's comparison can also save its document, so it is not a drop-in read-only pre-generation review.

**A fully styled page/pixel diff is possible but substantially larger.** DA source is not the final
EDS page: matching the delivered layout needs the target site's CSS, block decoration/runtime,
asset resolution and a fixed viewport. Pixel comparisons also need stable fonts, images and disabled
animations. A faithful proposed-page preview needs an isolated rendering pipeline; silently writing
temporary DA documents just to preview would violate the current read-only comparison contract.

## What gets written

Each generated document is the template with its `{{tokens}}` filled in from the row — nothing else from your data is added:

- **`{{token}}` substitution** — every `{{column}}` in the template is replaced with that row's value: in the body, in link URLs (e.g. set a link's URL to `{{marquee-cta-link}}`), and in the template's own Metadata block. Columns the template doesn't reference are ignored, and nothing else in the template is rewritten.
- **Metadata** — the template's Metadata block is kept as authored (with its `{{tokens}}` filled). The tool adds only `generated-batch` (one shared ISO timestamp per proposed batch) and `last-updated` (per doc), creating a Metadata block if the template has none. These timestamps are assigned when the proposed output is prepared and frozen with the reviewed HTML. To put a data value into page metadata (e.g. `title`, `description`, `sheet-powered`), add a `key | {{column}}` row to the template's Metadata block.

Documents are fully baked at generation time — they don't rely on the site's runtime `content-replace.js` to fill tokens.

## Local dev

```bash
npm install
echo "VITE_DA_TOKEN=your_token_here" > .env.local   # needed for DA calls when run outside da.live
npm run dev      # port 3000
npm test         # content diff, review, and generation safeguards
npm run build    # compiles to ./dist (commit the result)
```

Production builds must not include a local token: use `VITE_DA_TOKEN= npm run build` if a local
environment file supplies one. Hosted tools obtain the token from the da.live SDK.

Built output lives in `dist/` (committed) and is served at `/da-document-generator/dist/`. See the repo-level [../SERVING.md](../SERVING.md) for how serving works.

## Reuse

The DA API layer (`src/api/daApi.ts`), metadata-block builder (`src/lib/metadata.ts`), `applyTemplate` (`src/lib/generate.ts`), concurrency helper, token bootstrap, action hooks, and status pills are copied from `pdp-document-generator`. The tool-specific logic lives in `src/lib/buildDoc.ts` (the document builder + output-path resolution + QA) and `src/components/`.
