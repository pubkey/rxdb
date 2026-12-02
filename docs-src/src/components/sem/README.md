# Data-Driven SEM Pages

SEM landingpages are built from sections. A page is a JSON object that lists its sections in order. The sections, their order, their text, and which ones are skipped all come from the data. There is no JSX in the data.

- `sem-page-types.ts`: the data format (`SemPageData`, `SemSection`).
- `sem-page-renderer.tsx`: renders a `SemPageData` with the components of `sem-sections.tsx`.
- `pages/*.ts`: the templates as data. Each one is shown at `/sem/templates/<key>`.
- `sem-remote.ts`, `sem-page-validate.ts` and `src/pages/sem/t.tsx`: the runtime page `/sem/t/?id=<slug>` that loads its data from the events worker.

## Page

```json
{
    "id": "my_page",
    "metaTitle": "RxDB - JavaScript Database on Top of IndexedDB",
    "metaDescription": "RxDB is a NoSQL database for JavaScript ...",
    "focused": true,
    "headerCta": { "label": "Quickstart", "href": "/quickstart.html" },
    "stickyCta": { "label": "Quickstart", "href": "/quickstart.html" },
    "sections": [ ... ],
    "variations": { ... }
}
```

- `focused` (default `true`) hides the docs navbar, footer and popup.
- `stickyCta` defaults to the primary button of the first hero. Set it to `false` to hide the mobile bar.
- Tracking ids default to `sem_<pageId>_<sectionId>_primary` and `..._secondary`. Set `trackingId` on a button to override it.

## Sections

Every section has an `id` (unique on the page), a `type`, and optionally `hidden: true` and `bg: "dark"`. Non-hero sections also accept a header: `eyebrow`, `title`, `lead`, `centered`.

| `type` | Main fields |
| --- | --- |
| `hero-split` | `title`, `text`, `bullets`, `notice`, `install`, `ctas`, `visual` |
| `hero-centered` | `title`, `text`, `install`, `ctas`, `visual` |
| `hero-video` | `title`, `text`, `video` (default: the main RxDB video), `install`, `ctas` |
| `hero-demo` | `title`, `text`, `ctas` (the offline-sync demo with two phones) |
| `hero-offer` | `title`, `text`, `stats`, `offer` (`title`, `items`, `cta`, `note`) |
| `proof-bar` | `items` (default: GitHub stars, Discord members, since 2016, license) |
| `logo-wall` | `title` |
| `features` | `items` (`title`, `text`, `href`), `columns` |
| `steps` | `steps` (`title`, `text`, `code`), `note` |
| `before-after` | `before`, `after` (`title`, `items`) |
| `decision` | `columns` (`title`, `items`, `highlight`) |
| `comparison` | `columns`, `rows` (`feature`, `values`: `true`, `false`, `"partial"` or text) |
| `mapping` | `head`, `rows` (pairs of text) |
| `code` | `panes` (`label`, `title`, `code`, `highlight`), `note` |
| `benchmark` | `charts` (`title`, `metric`, `storages`, `labels`, `highlight`, `source`) |
| `benchmark-full` | `dataset` (`browser`, `node`, `expo`, `opfs`), `chartTitle` |
| `testimonial` | `label` of an entry in `REVIEW_ITEMS` |
| `testimonials` | `labels` |
| `agent-prompt` | `agentPrompt` (`prompt`, `title`, `agents`: icon keys like `claude`, `cursor`, `copilot`) |
| `faq` | `items` (`question`, `answer`) |
| `final-cta` | `title`, `text`, `install`, `primary`, `secondary` |

The heroes and `final-cta` also accept `agentPrompt`: a box "Build with your agent" with a prompt the visitor copies into a coding agent. `{}` uses the default prompt "Set up RxDB and show me the performance difference: https://rxdb.info/llms.txt", `{ "prompt": "..." }` replaces it.

A hero `visual` is one of `code`, `code-tabs`, `benchmark`, `comparison`, `replication-diagram` or `image`.

Benchmark numbers are not part of the data. A chart names the storages (`"IndexedDB"`, `"Dexie.js"`, `"OPFS (Worker)"`, `"Expo SQLite"`, ...) and the metric, and the values are read from `performance-data.ts`. So a page can not show numbers that differ from the benchmark page.

## Text

Text fields are plain strings. The renderer creates text nodes only, never HTML, and supports:

- `**bold**` (in titles, bold words get the gradient)
- `` `code` ``
- `[link text](/path.html)`: only site-relative paths, `#anchors` and `https://` URLs. Other links are shown as plain text.

## Variations (a/b tests)

```json
"variations": {
    "a": {},
    "b": {
        "metaTitle": "...",
        "sections": {
            "hero": { "title": "The **Offline Database** for Field Apps" },
            "performance": null
        },
        "order": ["hero", "proof", "quote", "features", "final"]
    }
}
```

- `sections`: fields are merged into the section with that id. `null` removes the section.
- `order`: section ids in render order. Sections that are not listed are skipped.
- The letter rules of `getSemVariation()` apply: never reuse a letter, never change the copy of a published letter, retire a letter instead of deleting it.

## Runtime pages: `/sem/t/?id=<slug>`

The page loads `GET <CONVERSION_WORKER_URL>/api/sem-page/<slug>`. The worker has to answer with a `SemRemotePage`:

```json
{
    "template": "code-first",
    "sections": {
        "hero": { "title": "The **Offline Database** for Field Apps", "bullets": ["Works without signal", "Syncs later"] },
        "performance": null,
        "quote": { "label": "SafeEx" }
    },
    "order": ["hero", "quote", "features", "final"],
    "variations": { "a": {}, "b": { "sections": { "features": null } } }
}
```

- `template` (optional): one of the keys in `pages/index.ts`. The page starts as a copy of it.
- `page` (optional): top-level fields that replace the template's, for example `metaTitle` or a complete `sections` list for a page without a template.
- `sections`, `order`: same as in a variation, applied to the template.
- The page `id` for tracking is the slug with `-` replaced by `_`, unless `page.id` is set.

The data is validated in the browser before rendering (`sem-page-validate.ts`): known section types, unique ids, link targets, string lengths. Invalid data, a 404 or no answer within 3 seconds show the homepage instead.

`/sem/t/?template=<key>` renders a template without the worker.
