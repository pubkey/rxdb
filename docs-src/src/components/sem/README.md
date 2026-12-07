# Data-Driven SEM Pages

SEM landingpages are built from sections. A page is a JSON object that lists its sections in order. The sections, their order, their text, and which ones are skipped all come from the data. There is no JSX in the data.

- `sem-page-types.ts`: the data format (`SemPageData`, `SemSection`).
- `sem-page-renderer.tsx`: renders a `SemPageData` with the components of `sem-sections.tsx`.
- `pages/*.ts`: the templates as data. Each one is shown at `/sem/templates/<key>`.
- `sem-page-changes.ts`: applies variations and remote changes (add, change or remove, order).
- `sem-remote.ts`, `sem-page-validate.ts` and `src/pages/sem/t.tsx`: the runtime page `/sem/t/?id=<slug>` that loads its data from the events worker.
- `docs-src/scripts/sem-page.ts` (`npm run sem`): command line tool to list, validate and preview pages.
- `/sem/showroom` (`showroom-entries.ts`): every section and block type in one or more versions, each with its data. Add an entry there when you add a new type.

## Example Pages

Six complete keyword pages show how the section and block types are combined, and how a/b tests are written. Use them as a reference when you write a new page.

- **SQLite sync** at `/sem/preview/sqlite-sync`: data in [`pages/sqlite-sync.ts`](./pages/sqlite-sync.ts), route in [`src/pages/sem/preview/sqlite-sync.tsx`](../../pages/sem/preview/sqlite-sync.tsx).
- **Supabase offline** at `/sem/preview/supabase-offline`: data in [`pages/supabase-offline.ts`](./pages/supabase-offline.ts), route in [`src/pages/sem/preview/supabase-offline.tsx`](../../pages/sem/preview/supabase-offline.tsx).
- **Firestore alternative** at `/sem/preview/firestore-alternative`: data and route in [`src/pages/sem/preview/firestore-alternative.tsx`](../../pages/sem/preview/firestore-alternative.tsx).
- **IndexedDB performance** at `/sem/preview/indexeddb-performance`: data and route in [`src/pages/sem/preview/indexeddb-performance.tsx`](../../pages/sem/preview/indexeddb-performance.tsx). For visitors with a slow app: causes first, then the measured fix.
- **Offline-ready apps** at `/sem/preview/offline-ready-apps`: data and route in [`src/pages/sem/preview/offline-ready-apps.tsx`](../../pages/sem/preview/offline-ready-apps.tsx). The visitor turns off the network in the `offline-toggle` block first, the explanation follows.
- **Reduce server costs** at `/sem/preview/reduce-server-costs`: data and route in [`src/pages/sem/preview/reduce-server-costs.tsx`](../../pages/sem/preview/reduce-server-costs.tsx). For visitors who pay for one API request per interaction: the `request-counter` block counts the requests first.

Add `?variation=<letter>` to the URL of a preview or template page to see one variation, for example `/sem/preview/sqlite-sync/?variation=b`. The letter is not stored as the visitor's assignment.

Each page has the control `a` and two variations that use a different kind of change:

| Page | `b` | `c` |
| --- | --- | --- |
| SQLite sync | changed hero copy (`sections`) | new section order, one section skipped (`order`) |
| Supabase offline | new agent prompt section (`add`) | footer look (`finalCtaStyle`) |
| Firestore alternative | search keyword in the hero (`keywords`) | swapped call to action, one section removed (`sections` with `null`) |
| IndexedDB performance | hero copy that names the symptom (`sections`) | live benchmark directly after the proof bar (`order`) |
| Offline-ready apps | offline test right after the hero, proof bar skipped (`order`) | replication diagram instead of code in the hero (nested field in `sections`) |
| Reduce server costs | hero copy that leads with the cost (`sections`) | footer look (`finalCtaStyle`) |

Every example page also has the variation `d`, which renders the same hero content as `hero-centered` instead of `hero-split` (`sections` with a changed `type`).

## Page

```json
{
    "id": "my_page",
    "metaTitle": "RxDB - JavaScript Database on Top of IndexedDB",
    "metaDescription": "RxDB is a NoSQL database for JavaScript ...",
    "focused": true,
    "stickyCta": { "label": "Quickstart", "href": "/quickstart.html" },
    "sections": [ ... ],
    "variations": { ... }
}
```

- `focused` (default `true`) hides the docs footer and popup. The docs navbar is always shown.
- `stickyCta` defaults to the primary button of the first hero. Set it to `false` to hide the mobile bar.
- `finalCtaStyle` sets the look of every `final-cta` section that has no own `style`: `dark` (default), `gradient`, `card`, `split` or `minimal`.
- Tracking ids default to `sem_<pageId>_<sectionId>_primary` and `..._secondary`. Set `trackingId` on a button to override it.

## Sections

Every section has an `id` (unique on the page), a `type`, and optionally `hidden: true` and `bg: "dark"`. Non-hero sections also accept a header: `eyebrow`, `title`, `lead`, `centered`.

| `type` | Main fields |
| --- | --- |
| `hero-split` | `title`, `text`, `bullets`, `notice`, `install`, `ctas`, `visual` |
| `hero-centered` | `title`, `text`, `bullets`, `install`, `ctas`, `visual` |
| `hero-video` | `title`, `text`, `video` (default: the main RxDB video), `install`, `ctas` |
| `hero-demo` | `title`, `text`, `ctas` (the offline-sync demo with two phones) |
| `hero-offer` | `title`, `text`, `stats`, `offer` (`title`, `items`, `cta`, `note`) |
| `trophy` | `name`: `github`, `discord`, `twitter`, `mongodb`, `supabase` or `tanstack`. The trophy of the homepage, placed on the border between the sections before and after it |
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
| `agent-prompt` | `agentPrompt` (`prompt`, `title`). Always shows the icons of all agents in `agent-icons.ts` |
| `blocks` | `blocks`, `aside` (right column), `hero` (render as the page H1 with hero background) |
| `announcement` | `text`, `href`, `linkText` (thin bar, usually added before the hero) |
| `faq` | `items` (`question`, `answer`) |
| `final-cta` | `title`, `text`, `install`, `agentPrompt`, `primary`, `secondary`, `blocks`, `style` (`dark` default, `gradient`, `card`, `split`, `minimal`) |

The heroes and `final-cta` also accept `agentPrompt`: a box "Build with your agent" with a prompt the visitor copies into a coding agent. `{}` uses the default prompt "Set up RxDB and show me the performance difference: https://rxdb.info/llms.txt", `{ "prompt": "..." }` replaces it and `{ "title": "..." }` replaces the "Build with your agent" text.

## Blocks

Blocks are the components inside a section. A section of type `blocks` renders any list of blocks in the given order, and `hero-split` / `hero-centered` accept a `blocks` list that replaces their fixed fields below the text. So new layouts can be built from data without new section types.

| Block `type` | Fields |
| --- | --- |
| `heading` | `text`, `level` (2 or 3) |
| `text` | `text`, `size` (`lead`, `normal`, `small`) |
| `bullets` | `items`, rendered with `CheckedList` like on the homepage |
| `notice` | `title`, `text` |
| `install` | `command` (default `npm install rxdb rxjs`) |
| `agent-prompt` | `prompt`, `title` |
| `ctas` | `primary`, `secondary`, `note` |
| `stats` | `items` (`value`, `label`) |
| `visual` | `visual` (see below) |
| `video` | `video` (default: the main RxDB video). `video.thumbnail` sets the teaser image, the main video uses `/files/video-teasers/tj7AaDDHv2g.svg` |
| `demo` | the offline-sync demo with two phones |
| `testimonial` | `label` |
| `features` | `items`, `columns` |
| `faq` | `items` |
| `logos` | `title` |
| `case-study` | `label` (entry in `REVIEW_ITEMS`), `result`, `href`, `linkText` |
| `github-stars` | `label` (button with the current GitHub star count) |
| `pricing` | `tiers` (optional list). Each entry is a tier id (`free`, `pro`, `pro-plus`, `corporate`) or an object `{ id, name, description, priceSub, features, notIncluded, cta, href, recommended }` that changes the content of that card. Price and request form always come from the id. Renders the same pricing cards as the premium page |
| `animation` | `name` of a docs animation in `src/components/animations/index.ts`, `caption` |
| `code-diff` | `title`, `before`, `after` (line diff, removed lines red, added lines green) |
| `benchmark-live` | `documents` (100 to 50000, default 100), `buttonLabel`. Runs RxDB with the Dexie.js storage in the visitor's browser after a click |
| `goal-router` | `options` (2 to 6, each `title`, `text`, `href`) |
| `two-step-cta` | `label`, `question`, `options` (2 to 6, each `label`, `href`) |
| `storage-quiz` | none. Tabs per runtime with the free and the Premium storages, following `docs/rx-storage.md` |
| `not-for` | `items` (`title`, `text`): honest cases where RxDB is the wrong choice |
| `testimonial-wall` | `labels` (default: all entries of `REVIEW_ITEMS`) |
| `agent-setup` | `title`, `intro`, `steps`: multi-line setup prompt for coding agents |
| `sync-simulation` | none. Two clients and a server, one goes offline and catches up, labeled as a simulation |
| `latency-compare` | `latencyMs` (50 to 3000, default 300), `localTitle`, `serverTitle`. The same todo list twice, a click updates the local list at once and the other one after a simulated round trip, both show the measured time |
| `offline-toggle` | `localTitle`, `serverTitle`. A network switch for two simulated apps: going offline, adding todos and reloading shows the server-first app fail while the local-first app queues the writes and syncs them when online |
| `request-counter` | `localTitle`, `serverTitle`. A small todo app with two counters: the requests of a server-first app (one per read, a write plus a refetch per change) and of the same app with RxDB sync (local reads, one push per second). Clicks through random interactions without end while it is in view, with a restart button |
| `cost-calculator` | `pricePerMillionReads` (needs `priceHref`), `priceLabel`, `priceHref`. Sliders for users, reads and changes, compares the monthly read cost of cloud-first and local-first. Default price: Firestore reads in us-central1 |
| `data-flow-pipeline` | `stages` (`label`, `text`, `code`, `output`). One tab per stage of a document: insert, store, query, observe, render, replicate |
| `compat-grid` | `groups` (`title`, `items` with `label`, `href`, `icon`). Default: runtimes, frameworks, storages, sync backends |
| `metric-story-cards` | `items` (`metric`, `text`, `label` from REVIEW_ITEMS, `href`, `source`). Every number needs a `source` or `href` |
| `inline-proof` | `title`, `text`, `label` from REVIEW_ITEMS, `excerpt` (must be a part of the quote). A claim with the quote that backs it |
| `security-trust` | `items` (`title`, `text`, `href`, `icon`: `encryption`, `storage`, `replication`, `code`, `github`). Default: four facts about where the data lives |
| `book-a-call` | `title`, `text`, `url` (default: `BOOK_A_CALL_FORM_URL` in `sem-blocks-more.tsx`), `buttonLabel`. Opens the Pipedrive request form in a modal, where the visitor describes the project. |
| `migrate-from` | `items` (`label`, `href`, `icon`, `text`). Default: PouchDB, Dexie.js, Firestore, Realm, WatermelonDB |

Benchmark charts (`benchmark` sections and `benchmark` visuals) accept `"race": true` to animate the bars at real proportions with a replay button.

A hero `visual` is one of `code`, `code-tabs`, `benchmark`, `comparison`, `replication-diagram` or `image`. Lines in `code-tabs` must not be longer than 62 characters, the validator reports longer lines and the component throws.

Benchmark numbers are not part of the data. A chart names the storages (`"IndexedDB"`, `"Dexie.js"`, `"OPFS (Worker)"`, `"Expo SQLite"`, ...) and the metric, and the values are read from `performance-data.ts`. So a page can not show numbers that differ from the benchmark page.

## Keyword Insertion

Any text can contain `{keyword|Default}`. When the URL has `kw` or `utm_term` (set it in the ad's final URL, for example `?utm_term={keyword}` in Google Ads) and the value matches an entry of the page's `keywords` list, the placeholder shows that keyword. Otherwise it shows the default.

```json
"keywords": ["React", "React Native", "Vue", "Angular"],
"sections": [{
    "id": "hero",
    "type": "hero-centered",
    "title": "The Database for **{keyword|JavaScript}** Apps"
}]
```

- Only keywords from the list are shown, in the spelling of the list. A crafted link can not put other text on the page.
- Every placeholder needs a default, the validator reports `{keyword}` without one.
- `keywords` can be changed per variation.
- The server render shows the default, the keyword appears after the page loaded.

## Text

Text fields are plain strings. The renderer creates text nodes only, never HTML, and supports:

- `**bold**` (in titles, bold words get the gradient)
- `` `code` ``
- `[link text](/path.html)`: only site-relative paths, `#anchors` and `https://` URLs. Other links are shown as plain text.

Texts describe RxDB and the visitor's problem, never the page itself. Do not write sentences that explain the UI, like "The video loads only after the click.", "Press the button to start." or "The blocks below replace the buttons.".

## CSS Class Names

Every element on a rendered page can be matched to its data:

- Each section is wrapped in `rxui-section-<type>` with `data-section-id="<id>"`, for example `rxui-section-hero-split`.
- Each block is wrapped in `rxui-block-<type>`, for example `rxui-block-storage-quiz`.
- Each component has its own `rxui-` class on its root element, for example `rxui-install-command`, `rxui-agent-prompt`, `rxui-testimonial-grid`, `rxui-final-cta rxui-final-cta-dark`.

New components get an `rxui-` class too.

## Changes and Variations (a/b tests)

Variations and remote pages describe changes to a base page. They are applied in this order:

1. `add`: new sections, each `{ "section": {...}, "after": "<id>" }` or `"before": "<id>"`. Without both, the section is appended.
2. `sections`: fields are shallow-merged into the section with that id (nested objects like `ctas` are replaced as a whole). `null` for a section removes the section, `null` for a field removes that field, for example `{ "final": { "install": null } }`. Added sections can be changed too.
3. `order`: section ids in render order. Sections that are not listed are skipped.

`metaTitle`, `metaDescription`, `stickyCta` and `finalCtaStyle` can be changed as well. So the footer look can be a/b tested without knowing the section id:

```json
"variations": {
    "a": {},
    "b": { "finalCtaStyle": "card" },
    "c": { "finalCtaStyle": "split" }
}
```

The content of the footer is changed the same way as any other section. A `blocks` list replaces its install box, agent prompt and buttons.

```json
"variations": {
    "a": {},
    "b": {
        "metaTitle": "...",
        "add": [{
            "after": "proof",
            "section": {
                "id": "agent",
                "type": "blocks",
                "blocks": [{ "type": "agent-prompt" }]
            }
        }],
        "sections": {
            "hero": { "title": "The **Offline Database** for Field Apps" },
            "performance": null
        },
        "order": ["hero", "proof", "agent", "quote", "features", "final"]
    }
}
```

- The letter rules of `getSemVariation()` apply: never reuse a letter, never change the copy of a published letter, retire a letter instead of deleting it.

## Runtime pages: `/sem/t/?id=<slug>`

The page loads `GET <CONVERSION_WORKER_URL>/api/sem-page/<slug>`. The worker has to answer with a `SemRemotePage`:

```json
{
    "template": "code-first",
    "sections": {
        "hero": {
            "title": "The **Offline Database** for Field Apps",
            "bullets": ["Works without signal", "Syncs later"]
        },
        "performance": null,
        "quote": { "label": "SafeEx" }
    },
    "order": ["hero", "quote", "features", "final"],
    "variations": { "a": {}, "b": { "sections": { "features": null } } }
}
```

- `template` (optional): one of the keys in `pages/index.ts`. The page starts as a copy of it.
- `page` (optional): top-level fields that replace the template's, for example `metaTitle` or a complete `sections` list for a page without a template.
- `add`, `sections`, `order`: the same changes as in a variation, applied to the template.
- The page `id` for tracking is the slug with `-` replaced by `_`, unless `page.id` is set.

The data is validated in the browser before rendering (`sem-page-validate.ts`): known section types, unique ids, link targets, string lengths. Invalid data, a 404 or no answer within 3 seconds show the homepage instead.

`/sem/t/?template=<key>` renders a template without the worker.

## Workflow for Agents

Agents create and a/b test pages by writing JSON, never by editing components. Run these commands in `docs-src/`:

1. `npm run sem -- templates` lists the templates with their section ids and types.
2. `npm run sem -- show code-first` prints a template as a starting point.
3. Write a remote page JSON: start from a template and use `add`, `sections` and `order`, or define `page.sections` from scratch. Put each a/b test idea into its own variation letter.
4. `npm run sem -- validate page.json` checks the file and prints the section order of every variation. Fix every reported error.
5. `npm run sem -- url page.json b 3000` prints a localhost URL that renders variation `b` on the dev server (`npm run start`), for screenshots. The `preview` parameter only works on localhost.
6. Publish the JSON to the events worker under a slug. The page is live at `/sem/t/?id=<slug>`.

The JSON of a runtime page is stored in the Cloudflare KV store of the events worker, not in this repository. Only the templates in `pages/` and the [example pages](#example-pages) live in the repository.

Rules:

- Use only the section and block types listed above. New types need a code change in `sem-page-types.ts`, `sem-page-renderer.tsx` and the type maps in `sem-page-validate.ts` (TypeScript fails until all three are updated).
- Section ids are lowercase (`a-z`, `0-9`, `-`, `_`) and unique on the page.
- Links only go to `/paths`, `#anchors` or `https://` URLs.
- Never change the copy of a variation letter that was published. Add a new letter instead.
- Copy follows the documentation style rules in the root `CLAUDE.md`: no em dashes, no banned words, verifiable claims only.
