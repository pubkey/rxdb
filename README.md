<p align="center">
  <a href="https://rxdb.info/?github=readme">
    <img src="./docs-src/static/files/logo/logo_text_animated.svg" width="380px" alt="RxDB - JavaScript Database" />
  </a>
</p>

<h3 align="center">
  The <a href="https://rxdb.info/articles/local-first-future.html?github=readme">local-first</a> database that runs on every JavaScript runtime and replicates with your existing backend
</h3>

<p align="center">
  <a href="https://rxdb.info/quickstart.html?github=readme"><b>Quickstart</b></a>
  &nbsp;·&nbsp;
  <a href="https://rxdb.info/install.html?github=readme"><b>Documentation</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/pubkey/rxdb/tree/master/examples"><b>Examples</b></a>
  &nbsp;·&nbsp;
  <a href="https://rxdb.info/chat?github=readme"><b>Discord</b></a>
  &nbsp;·&nbsp;
  <a href="https://rxdb.info/premium/?github=readme"><b>Premium</b></a>
</p>

<p align="center">
  <a href="https://github.com/pubkey/rxdb/releases"><img src="https://img.shields.io/github/v/release/pubkey/rxdb?color=%23e6008d&label=version&sort=semver&style=flat-square" alt="RxDB version" /></a>
  <a href="https://www.npmjs.com/package/rxdb"><img src="https://img.shields.io/npm/dm/rxdb?color=%238d2089&label=npm%20downloads&style=flat-square" alt="npm downloads per month" /></a>
  <a href="https://github.com/pubkey/rxdb/stargazers"><img src="https://img.shields.io/github/stars/pubkey/rxdb?color=%235f2688&style=flat-square" alt="GitHub stars" /></a>
  <a href="https://github.com/pubkey/rxdb/blob/master/LICENSE.txt"><img src="https://img.shields.io/github/license/pubkey/rxdb?color=%23555555&style=flat-square" alt="Apache-2.0 license" /></a>
  <a href="https://rxdb.info/chat?github=readme"><img src="https://img.shields.io/discord/969553741705539624?label=discord&style=flat-square&color=5a66f6" alt="RxDB Discord" /></a>
</p>

<br />

## What is RxDB?

RxDB (short for **R**eactive **D**ata**b**ase) is a [local-first](https://rxdb.info/articles/local-first-future.html?github=readme), NoSQL database for JavaScript applications. It runs in the browser, Node.js, Electron, React Native, Capacitor, Deno, and Bun.

Your app reads and writes to a database on the device, so it keeps working offline and queries do not wait for a server. Reactive means that you can not only query the current state, but **subscribe** to all state changes, like the result of a query or even a single field of a document. The [Sync Engine](https://rxdb.info/replication.html?github=readme) replicates the data with your own backend in [realtime](https://rxdb.info/articles/realtime-database.html?github=readme).

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage()
});

await myDatabase.addCollections({
    todos: {
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean', default: false }
            },
            required: ['id', 'name', 'done']
        }
    }
});

// Reactive query: emits a new result whenever a matching document changes.
myDatabase.todos
    .find({ selector: { done: false } })
    .$.subscribe(todos => console.log(todos.length + ' open todos'));

await myDatabase.todos.insert({ id: 'todo1', name: 'Learn RxDB' });
// > 1 open todos
```

<p align="center">
  <a href="https://rxdb.info/?github=readme&video=tj7AaDDHv2g">
    <img src="./docs-src/static/files/video-teasers/tj7AaDDHv2g-animated.svg" width="640" alt="Watch the video: RxDB in 100 Seconds" />
  </a>
  <br />
  <a href="https://rxdb.info/?github=readme&video=tj7AaDDHv2g">▶ Watch "RxDB in 100 Seconds"</a>
</p>

## <img height="20" src="./docs-src/static/files/icons/readme/wifi.svg" alt="" />&nbsp;&nbsp;Realtime Multiplayer Applications

A write on one device shows up in the UI of all other devices, browser tabs, and users. You do not have to write code for that. The query subscribes to the local database and the replication keeps the local databases in sync.

<p align="center">
  <a href="https://rxdb.info/replication.html?github=readme">
    <img src="./docs-src/static/files/animations/realtime-sync.svg" alt="Two RxDB clients stay in sync in realtime" />
  </a>
</p>

## <img height="20" src="./docs-src/static/files/icons/readme/replication.svg" alt="" />&nbsp;&nbsp;Replicate with Your Existing Infrastructure

RxDB provides a **battle-tested** [Sync Engine](https://rxdb.info/replication.html?github=readme) for realtime replication with your existing infrastructure. You do not have to use a specific cloud or backend database. The protocol works by implementing [two HTTP endpoints](https://rxdb.info/replication-http.html?github=readme) on your server, one to pull and one to push changes. A third endpoint that streams changes is optional and adds realtime updates.

There are also plugins that replicate with these backends out of the box:

[GraphQL](https://rxdb.info/replication-graphql.html?github=readme) ·
[CouchDB](https://rxdb.info/replication-couchdb.html?github=readme) ·
[WebSocket](https://rxdb.info/replication-websocket.html?github=readme) ·
[WebRTC (P2P)](https://rxdb.info/replication-webrtc.html?github=readme) ·
[Supabase](https://rxdb.info/replication-supabase.html?github=readme) ·
[Firestore](https://rxdb.info/replication-firestore.html?github=readme) ·
[MongoDB](https://rxdb.info/replication-mongodb.html?github=readme) ·
[Appwrite](https://rxdb.info/replication-appwrite.html?github=readme) ·
[NATS](https://rxdb.info/replication-nats.html?github=readme) ·
[Google Drive](https://rxdb.info/replication-google-drive.html?github=readme) ·
[Microsoft OneDrive](https://rxdb.info/replication-microsoft-onedrive.html?github=readme) ·
[WebDAV](https://rxdb.info/replication-webdav.html?github=readme) ·
[RxServer](https://rxdb.info/rx-server.html?github=readme)

## <img height="20" src="./docs-src/static/files/icons/readme/storage.svg" alt="" />&nbsp;&nbsp;Flexible Storage Layer

RxDB is based on a [storage interface](https://rxdb.info/rx-storage.html?github=readme) that enables you to swap out the underlying storage engine. This increases **code reuse** because the same database code runs in different JavaScript environments. Switching storages is a configuration change, not a rewrite.

| Environment | Storages |
| --- | --- |
| Browser | [localStorage](https://rxdb.info/rx-storage-localstorage.html?github=readme), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html?github=readme), [OPFS](https://rxdb.info/rx-storage-opfs.html?github=readme), [Dexie.js](https://rxdb.info/rx-storage-dexie.html?github=readme), [WebWorker](https://rxdb.info/rx-storage-worker.html?github=readme), [SharedWorker](https://rxdb.info/rx-storage-shared-worker.html?github=readme) |
| Mobile and desktop | [SQLite](https://rxdb.info/rx-storage-sqlite.html?github=readme), [Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html?github=readme), [Node.js Filesystem](https://rxdb.info/rx-storage-filesystem-node.html?github=readme) |
| Server | [MongoDB](https://rxdb.info/rx-storage-mongodb.html?github=readme), [FoundationDB](https://rxdb.info/rx-storage-foundationdb.html?github=readme) |
| Everywhere | [Memory](https://rxdb.info/rx-storage-memory.html?github=readme), [Memory Mapped](https://rxdb.info/rx-storage-memory-mapped.html?github=readme), [Remote](https://rxdb.info/rx-storage-remote.html?github=readme) |

Some of these storages are part of [RxDB Premium](https://rxdb.info/premium/?github=readme). The page [Storage per Runtime](https://rxdb.info/storage-per-runtime.html?github=readme) lists for each runtime which storage is free and which is paid. The premium storages are faster than the free SQLite storage of the core.

No matter what kind of runtime you have, as long as it runs JavaScript, it can run RxDB:

<table>
  <tr>
    <td align="center" width="110">
      <a href="https://rxdb.info/articles/browser-database.html?github=readme"><img height="28" src="https://cdnjs.cloudflare.com/ajax/libs/browser-logos/39.2.2/chrome/chrome_48x48.png" alt="" /><br />Browsers</a>
    </td>
    <td align="center" width="110">
      <a href="https://rxdb.info/nodejs-database.html?github=readme"><img height="28" src="./docs-src/static/files/icons/nodejs.svg" alt="" /><br />Node.js</a>
    </td>
    <td align="center" width="110">
      <a href="https://rxdb.info/electron-database.html?github=readme"><img height="28" src="./docs-src/static/files/icons/electron.svg" alt="" /><br />Electron</a>
    </td>
    <td align="center" width="110">
      <a href="https://rxdb.info/react-native-database.html?github=readme"><img height="28" src="./docs-src/static/files/icons/react.svg" alt="" /><br />React Native</a>
    </td>
    <td align="center" width="110">
      <a href="https://rxdb.info/capacitor-database.html?github=readme"><img height="28" src="./docs-src/static/files/icons/capacitor.svg" alt="" /><br />Capacitor</a>
    </td>
    <td align="center" width="110">
      <a href="https://github.com/pubkey/rxdb/tree/master/examples/flutter"><img height="28" src="./docs-src/static/files/icons/flutter.svg" alt="" /><br />Flutter</a>
    </td>
    <td align="center" width="110">
      <a href="https://github.com/herefishyfish/rxdb-nativescript"><img height="28" src="./docs-src/static/files/icons/nativescript.svg" alt="" /><br />NativeScript</a>
    </td>
  </tr>
</table>

## <img height="20" src="./docs-src/static/files/icons/readme/gear.svg" alt="" />&nbsp;&nbsp;All the Features That You Need

RxDB has been developed since 2016. Over that time it has gained a set of features and plugins that covers what a local-first app needs, so you do not have to build these parts on your own.

| Feature | What it does |
| --- | --- |
| [Replication](https://rxdb.info/replication.html?github=readme) | Syncs the local database with any backend in realtime |
| [Conflict Handling](https://rxdb.info/transactions-conflicts-revisions.html?github=readme) | Resolves conflicting writes of multiple clients with a custom handler |
| [CRDT](https://rxdb.info/crdt.html?github=readme) | Merges concurrent changes without a conflict handler |
| [Storages](https://rxdb.info/rx-storage.html?github=readme) | Stores the data in the storage engine that fits your runtime |
| [Schema Validation](https://rxdb.info/schema-validation.html?github=readme) | Validates each document against its JSON schema |
| [Migration](https://rxdb.info/migration-schema.html?github=readme) | Migrates the stored documents when the schema changes |
| [Encryption](https://rxdb.info/encryption.html?github=readme) | Encrypts document fields before they are written to disk |
| [Compression](https://rxdb.info/key-compression.html?github=readme) | Reduces the size of the stored and replicated documents |
| [Attachments](https://rxdb.info/rx-attachment.html?github=readme) | Stores binary data like images together with a document |
| [Population](https://rxdb.info/population.html?github=readme) | Loads the documents that a document references |
| [Signals](https://rxdb.info/reactivity.html?github=readme) | Exposes query results as signals, refs, or other reactive primitives of your framework |
| [State](https://rxdb.info/rx-state.html?github=readme) | Keeps reactive, persistent app state without a schema |
| [Local Documents](https://rxdb.info/rx-local-document.html?github=readme) | Stores settings and metadata next to a collection |
| [ORM](https://rxdb.info/orm.html?github=readme) | Adds your own methods to documents and collections |
| [Middleware](https://rxdb.info/middleware.html?github=readme) | Runs hooks before and after inserts, saves, and removes |
| [Backup](https://rxdb.info/backup.html?github=readme) | Writes the database state to the filesystem |
| [Logging](https://rxdb.info/logger.html?github=readme) | Logs the operations of the storage layer |
| [Server](https://rxdb.info/rx-server.html?github=readme) | Serves collections to clients over REST and replication endpoints |
| [TanStack DB](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html?github=readme) | Uses RxDB as a persistent, synced collection in TanStack DB |

## <img height="20" src="./docs-src/static/files/icons/readme/quote.svg" alt="" />&nbsp;&nbsp;Used in Production

RxDB has more than 23,000 [GitHub stars](https://github.com/pubkey/rxdb/stargazers) and more than 500,000 [npm downloads](https://www.npmjs.com/package/rxdb) per month (December 2026). It is used in [thousands of projects](https://github.com/pubkey/rxdb/network/dependents), from inspection apps that have to work without a connection to AI chat apps.

> We use RxDB as one shared data layer for our web and mobile apps. There is one schema, the same logic and the same database on both platforms. We even stream AI responses straight into RxDB and render them with live queries, and it is fast enough.
>
> [Venice.ai](https://venice.ai/), USA ([case study](https://rxdb.info/articles/case-studies/venice-ai.html?github=readme))

> We use RxDB because it works across multiple platforms and we need to store of a great deal of data, some users have tens of thousands of documents! RxDB was the only cross-platform, offline-first solution with good enough performance to meet our needs.
>
> [Readwise](https://readwise.io/), USA

> We rely on RxDB to manage all our data in one place. Our custom store became unwieldy, so we switched to RxDB for schema migrations, real-time replication, conflict resolution, and reactive programming. Its push and pull handlers also integrate smoothly with our existing APIs.
>
> [myAgro](https://myagro.org/), Africa

[Read more reviews](https://rxdb.info/?github=readme#reviews) or [add yours](https://forms.gle/7taae27VqLXqd4sF6).

## <img height="20" src="./docs-src/static/files/icons/readme/quickstart.svg" alt="" />&nbsp;&nbsp;Get Started

Install RxDB and RxJS:

```bash
npm install rxdb rxjs
```

Or copy this prompt into your coding agent (Claude Code, Cursor, Copilot, Codex) and let it do the setup:

```text
Set up RxDB in this project: install rxdb and rxjs, create a database
with a todos collection, and show a reactive query that updates when
a todo changes. Use the RxDB docs at https://rxdb.info/llms.txt
```

Then follow the [quickstart](https://rxdb.info/quickstart.html?github=readme), read the [documentation](https://rxdb.info/install.html?github=readme), or start from one of the [example projects](https://github.com/pubkey/rxdb/tree/master/examples) for Angular, React, Vue, Svelte, React Native, Electron, Ionic, Tauri, Flutter, Node.js, GraphQL, and Supabase.

## <img height="20" src="./docs-src/static/files/icons/readme/github.svg" alt="" />&nbsp;&nbsp;Support and Contribute

- Leave a star ⭐ on this repository.
- [Join the Discord](https://rxdb.info/chat?github=readme) to get help and to talk with other RxDB users.
- [Read this when you have found a bug](./orga/bug-checklist.md).
- [Check out how you can contribute to this project](https://rxdb.info/contribution.html?github=readme).
- [Get RxDB Premium](https://rxdb.info/premium/?github=readme) for faster storages on all runtimes and more plugins. The premium plugins fund the work on the open-source core.
- Follow RxDB on [LinkedIn](https://www.linkedin.com/company/rxdb/) and [Twitter](https://twitter.com/rxdbjs), or subscribe to the [newsletter](https://rxdb.info/newsletter?github=readme).

## License

The RxDB core is licensed under [Apache-2.0](https://github.com/pubkey/rxdb/blob/master/LICENSE.txt).

<!-- 
  There are many websites that just exact-copy the readme of github projects.
  This generates free backlinks so we add some links here to pages
  that we need to rank better.
-->

<details>
<summary>More articles about RxDB</summary>

[Angular Database](https://rxdb.info/articles/angular-database.html), [Frontend Database](https://rxdb.info/articles/frontend-database.html), [localStorage](https://rxdb.info/articles/localstorage.html), [React Database](https://rxdb.info/articles/react-database.html), [Browser Database](https://rxdb.info/articles/browser-database.html), [React Native Database](https://rxdb.info/react-native-database.html), [PWA Database](https://rxdb.info/articles/progressive-web-app-database.html), [In-memory NoSQL database](https://rxdb.info/articles/in-memory-nosql-database.html), [JSON database](https://rxdb.info/articles/json-database.html), [Angular IndexedDB](https://rxdb.info/articles/angular-indexeddb.html), [React IndexedDB](https://rxdb.info/articles/react-indexeddb.html), [Optimistic UI](https://rxdb.info/articles/optimistic-ui.html), [local database](https://rxdb.info/articles/local-database.html), [React Native Encryption](https://rxdb.info/articles/react-native-encryption.html), [Vue Database](https://rxdb.info/articles/vue-database.html), [jQuery Database](https://rxdb.info/articles/jquery-database.html), [Vue IndexedDB](https://rxdb.info/articles/vue-indexeddb.html), [Firestore Alternative](https://rxdb.info/articles/firestore-alternative.html), [Firebase Realtime Database Alternative](https://rxdb.info/articles/firebase-realtime-database-alternative.html), [Ionic Storage](https://rxdb.info/articles/ionic-storage.html), [Electron SQLite](https://rxdb.info/articles/electron-sqlite.html), [SQLite Sync](https://rxdb.info/articles/sqlite-sync.html), [TanStack DB Offline](https://rxdb.info/articles/tanstack-db/tanstack-db-offline-first.html), [DDIL Database](https://rxdb.info/articles/ddil-database.html), [Local-First Database Alternatives](https://rxdb.info/alternatives.html), [JavaScript Vector Database](https://rxdb.info/articles/javascript-vector-database.html), [Browser Storage](https://rxdb.info/articles/browser-storage.html), [JSON-Based Database](https://rxdb.info/articles/json-based-database.html), [Mobile Database](https://rxdb.info/articles/mobile-database.html), [React Storage](https://rxdb.info/articles/reactjs-storage.html), [llms.txt](https://rxdb.info/llms.txt)

</details>
