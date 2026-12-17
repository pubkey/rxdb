# TanStack DB + RxDB: Durable, Offline-First Persistence & Sync

> Add durable offline storage and real backend sync to TanStack DB with the official RxDB collection. See how to wire RxDB under TanStack DB's live queries.

import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';
import { HeadlineWithIcon } from '@site/src/components/headline-with-icon';



**TanStack DB** is a reactive client store that gives you live queries and optimistic mutations over so called collections. It keeps all data in memory, and it delegates persistence and networking to the collection type you choose. [RxDB](https://rxdb.info/) is a [local-first](https://rxdb.info/articles/local-first-future.html.md) NoSQL database with durable [storage engines](https://rxdb.info/rx-storage.html.md) and a mature [Sync Engine](https://rxdb.info/replication.html.md) for replicating with any backend. The official `@tanstack/rxdb-db-collection` package connects the two: RxDB owns storage and sync, TanStack DB sits on top as the in-memory query layer. This page explains how the integration works, walks through a complete setup, and links to guides for every platform and backend.

## How the Integration Works

TanStack DB collections are in-memory by design. When you reload the page, the memory is gone, and TanStack DB itself does not talk to your backend. Both jobs belong to the collection implementation. The [RxDB collection](https://tanstack.com/db/latest/docs/collections/rxdb-collection) fills that role with a real database underneath: data is stored durably in [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) or any other [RxStorage](https://rxdb.info/rx-storage.html.md), and replication runs through RxDB's [Sync Engine](https://rxdb.info/replication.html.md).

The integration forms two independent loops:

- **A durability and sync loop**, managed by RxDB. It writes documents to disk and replicates them with your backend, including retries, [conflict handling](https://rxdb.info/transactions-conflicts-revisions.html.md) and resuming after being offline.
- **A reactive UI loop**, managed by TanStack DB. It mirrors the current state of the RxDB collection in memory and runs live queries and optimistic mutations against it.

Data exists in both layers on purpose. RxDB stores it durably on disk, TanStack DB holds a copy in memory for fast queries. Writes on the TanStack DB collection are persisted to RxDB, and every change in RxDB, no matter if it came from another browser tab, from replication or from direct RxDB code, streams back into the TanStack DB collection through RxDB's change feed.

## What RxDB Adds Under TanStack DB

### 1. Durable, Storage-Agnostic Persistence

RxDB abstracts the storage layer behind the [RxStorage](https://rxdb.info/rx-storage.html.md) interface. The same application code runs on [localStorage](https://rxdb.info/rx-storage-localstorage.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md) in the browser, or [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) on [React Native](https://rxdb.info/articles/tanstack-db/tanstack-db-react-native.html.md), [Electron](https://rxdb.info/articles/tanstack-db/tanstack-db-electron.html.md) and [Capacitor](https://rxdb.info/articles/tanstack-db/tanstack-db-capacitor.html.md). Switching storages is a configuration change, not a rewrite. See [How to Persist TanStack DB to IndexedDB & OPFS](https://rxdb.info/articles/tanstack-db/persist-tanstack-db-indexeddb.html.md) for the browser setup.

### 2. Replication with Any Backend

RxDB's [Sync Engine](https://rxdb.info/replication.html.md) has been battle-tested for years and ships plugins for [GraphQL](https://rxdb.info/articles/tanstack-db/tanstack-db-graphql.html.md), [CouchDB](https://rxdb.info/articles/tanstack-db/tanstack-db-couchdb-sync.html.md), [Supabase](https://rxdb.info/articles/tanstack-db/tanstack-db-supabase-offline.html.md), [HTTP/REST](https://rxdb.info/replication-http.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md) and even serverless [peer-to-peer replication over WebRTC](https://rxdb.info/articles/tanstack-db/tanstack-db-p2p-webrtc.html.md). Replication is configured on the RxDB collection and TanStack DB picks up the results automatically. The general pattern is described in [How to Sync TanStack DB with Your Backend](https://rxdb.info/articles/tanstack-db/sync-tanstack-db.html.md).

### 3. Offline-First Behavior

Because all reads and writes go against the [local database](https://rxdb.info/articles/local-database.html.md) first, the app keeps working without a network connection. Replication resumes from a checkpoint when the client comes back online, and [conflicts](https://rxdb.info/articles/tanstack-db/tanstack-db-conflict-resolution.html.md) are resolved with a pluggable conflict handler. The full pattern is described in [Building an Offline-First App with TanStack DB and RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-offline-first.html.md).

### 4. Multi-Tab Support

When the user opens your app in multiple browser tabs, RxDB shares one durable store across them and uses [leader election](https://rxdb.info/leader-election.html.md) so that replication runs in exactly one tab. Changes made in one tab stream into the TanStack DB collections of all other tabs. See [Multi-Tab Sync for TanStack DB with RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-multi-tab.html.md).

### 5. Encryption, Migrations and Other Database Features

RxDB brings features that a cache or in-memory store does not have: [encryption of local data](https://rxdb.info/articles/tanstack-db/tanstack-db-encryption.html.md), [schema migrations](https://rxdb.info/migration-schema.html.md) for when your data model changes, [compression](https://rxdb.info/key-compression.html.md), [attachments](https://rxdb.info/rx-attachment.html.md) and [backup](https://rxdb.info/backup.html.md). All of them apply to the data that backs your TanStack DB collections.

## Setup

The following example builds a todo app collection. It runs in the browser with the free [localStorage-based storage](https://rxdb.info/rx-storage-localstorage.html.md); any other [RxStorage](https://rxdb.info/rx-storage.html.md) works the same way.

### Install the Packages

```bash
npm install rxdb rxjs @tanstack/react-db @tanstack/rxdb-db-collection
```

TanStack DB also ships bindings for Vue, Solid, Svelte and Angular. The RxDB collection works with all of them because it plugs into the framework-independent `createCollection()`.

### Create an RxDatabase and RxCollection

```ts
import { createRxDatabase, addRxPlugin } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

// (optional) add dev-mode checks, recommended during development
import { RxDBDevModePlugin } from 'rxdb/plugins/dev-mode';
addRxPlugin(RxDBDevModePlugin);

const db = await createRxDatabase({
    name: 'mydb',
    storage: getRxStorageLocalstorage()
});

await db.addCollections({
    todos: {
        schema: {
            title: 'todos',
            version: 0,
            type: 'object',
            primaryKey: 'id',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean', default: false }
            },
            required: ['id', 'name', 'done']
        }
    }
});
```

### Wrap the RxCollection in a TanStack DB Collection

```ts
import { createCollection } from '@tanstack/react-db';
import { rxdbCollectionOptions } from '@tanstack/rxdb-db-collection';

const todosCollection = createCollection(
    rxdbCollectionOptions({
        rxCollection: db.todos,
        startSync: true // start ingesting RxDB data immediately
    })
);
```

`todosCollection` is now a normal TanStack DB collection. It loads its initial state from disk and stays in sync with RxDB from then on.

### Query and Mutate from Your Components

```tsx
import { useLiveQuery, eq } from '@tanstack/react-db';

function TodoList() {
    // Live query: re-renders whenever a matching document changes.
    const { data: openTodos } = useLiveQuery((q) =>
        q
            .from({ todo: todosCollection })
            .where(({ todo }) => eq(todo.done, false))
    );

    return (
        <ul>
            {openTodos.map((todo) => (
                <li
                    key={todo.id}
                    onClick={() =>
                        // Optimistic update: instant in the UI, persisted to RxDB.
                        todosCollection.update(todo.id, (draft) => {
                            draft.done = true;
                        })
                    }
                >
                    {todo.name}
                </li>
            ))}
        </ul>
    );
}

// Inserts and deletes work the same way:
todosCollection.insert({ id: 'todo-1', name: 'buy milk', done: false });
todosCollection.delete('todo-1');
```

Mutations apply to the in-memory state instantly and are persisted to RxDB in the background. When persisting fails, TanStack DB rolls the optimistic state back.

### (Optional) Replicate with Your Backend

Replication is set up on the RxDB collection, not on the TanStack DB collection. This example uses the generic [replication protocol](https://rxdb.info/replication.html.md) with custom pull and push handlers; the [GraphQL](https://rxdb.info/articles/tanstack-db/tanstack-db-graphql.html.md), [CouchDB](https://rxdb.info/articles/tanstack-db/tanstack-db-couchdb-sync.html.md) and [Supabase](https://rxdb.info/articles/tanstack-db/tanstack-db-supabase-offline.html.md) guides show ready-made plugins instead.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';

const replicationState = replicateRxCollection({
    collection: db.todos,
    replicationIdentifier: 'todos-to-https://example.com/api/sync',
    live: true,
    pull: {
        handler: async (checkpoint, batchSize) => {
            const response = await fetch(
                `https://example.com/api/sync/pull?checkpoint=${encodeURIComponent(
                    JSON.stringify(checkpoint)
                )}&limit=${batchSize}`
            );
            return await response.json();
        }
    },
    push: {
        handler: async (rows) => {
            const response = await fetch('https://example.com/api/sync/push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(rows)
            });
            return await response.json();
        }
    }
});
```

Documents pulled from the backend land in RxDB and stream into the TanStack DB collection automatically. Local writes are pushed back to the backend by RxDB. TanStack DB does not have to know that replication exists.

## Configuration Options

`rxdbCollectionOptions()` accepts the following options:

- `rxCollection` (required): The [RxCollection](https://rxdb.info/rx-collection.html.md) that backs this TanStack DB collection.
- `id` (optional): Unique identifier for the collection.
- `schema` (optional): A [Standard Schema](https://standardschema.dev/) for validation on the TanStack DB side. RxDB already validates against its [JSON schema](https://rxdb.info/rx-schema.html.md), so this is only useful to unify error handling across your TanStack DB collections.
- `startSync` (optional, default: `true`): Whether the collection starts ingesting RxDB data immediately.
- `syncBatchSize` (optional, default: `1000`): How many documents are fetched per batch during the initial load from RxDB into memory. Larger values mean fewer round trips to the storage but more memory per batch. This only affects the initial load; ongoing changes are streamed one by one through RxDB's change feed.

Writes on the TanStack DB collection are persisted through RxDB's write methods: inserts use `bulkUpsert()`, updates use `incrementalPatch()` and deletes use `bulkRemove()`. When a write fails, for example on a schema validation error, the optimistic state in TanStack DB is rolled back.

## When TanStack DB Alone Is Enough

TanStack DB is not helpless without RxDB, and it would be dishonest to claim otherwise. It ships its own persistence and sync options:

- The `@tanstack/db-sqlite-persistence-core` package with adapters for the browser (wa-sqlite), Node.js, Electron, Expo, React Native and Capacitor persists collections to SQLite.
- The `@tanstack/offline-transactions` package queues mutations while offline.
- The localStorage collection covers small local-only state.
- The Electric, PowerSync and TrailBase collections sync with their respective backends.

When your app only needs to survive a reload on one platform, or when you are already committed to Electric or PowerSync as a sync service, those options are a good fit and you do not need RxDB.

The RxDB collection is the better choice when you want a full database under your store: one storage abstraction across browser, mobile and desktop, replication that works with [any backend](https://rxdb.info/articles/tanstack-db/sync-tanstack-db.html.md) instead of a specific sync service, [multi-tab](https://rxdb.info/articles/tanstack-db/tanstack-db-multi-tab.html.md) leader election, [encryption](https://rxdb.info/articles/tanstack-db/tanstack-db-encryption.html.md), [conflict resolution](https://rxdb.info/articles/tanstack-db/tanstack-db-conflict-resolution.html.md) and [schema migrations](https://rxdb.info/migration-schema.html.md). You also keep direct access to the underlying RxDB collection for indexed queries and [partial sync](https://rxdb.info/partial-sync.html.md) of large datasets.

## All TanStack DB + RxDB Guides

**Persistence and storage:**

- [How to Persist TanStack DB to IndexedDB & OPFS](https://rxdb.info/articles/tanstack-db/persist-tanstack-db-indexeddb.html.md)
- [TanStack DB with SQLite: Native & WASM Storage via RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-sqlite.html.md)
- [TanStack DB with PGlite: Postgres-in-Browser Storage](https://rxdb.info/articles/tanstack-db/tanstack-db-pglite.html.md)
- [Encrypting Local Data in TanStack DB with RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-encryption.html.md)

**Sync and offline:**

- [How to Sync TanStack DB with Your Backend](https://rxdb.info/articles/tanstack-db/sync-tanstack-db.html.md)
- [Building an Offline-First App with TanStack DB and RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-offline-first.html.md)
- [TanStack DB + GraphQL: Offline-First Sync with RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-graphql.html.md)
- [TanStack DB + Supabase: Adding True Offline Support](https://rxdb.info/articles/tanstack-db/tanstack-db-supabase-offline.html.md)
- [Sync TanStack DB with CouchDB & Self-Hosted Backends](https://rxdb.info/articles/tanstack-db/tanstack-db-couchdb-sync.html.md)
- [Peer-to-Peer Sync for TanStack DB with WebRTC & RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-p2p-webrtc.html.md)
- [Conflict Resolution in TanStack DB with RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-conflict-resolution.html.md)
- [Multi-Tab Sync for TanStack DB with RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-multi-tab.html.md)

**Platforms:**

- [TanStack DB in React Native & Expo: Offline Storage Guide](https://rxdb.info/articles/tanstack-db/tanstack-db-react-native.html.md)
- [TanStack DB in Electron: A Local Database for Desktop Apps](https://rxdb.info/articles/tanstack-db/tanstack-db-electron.html.md)
- [TanStack DB with Capacitor & Ionic: Offline Storage Guide](https://rxdb.info/articles/tanstack-db/tanstack-db-capacitor.html.md)
- [Building an Offline PWA with TanStack DB and RxDB](https://rxdb.info/articles/tanstack-db/tanstack-db-pwa.html.md)

**Background:**

- [What Is TanStack DB? A Beginner's Guide with Persistence](https://rxdb.info/articles/tanstack-db/what-is-tanstack-db.html.md)
- [Outgrowing TanStack Query's Offline Persistence? Use RxDB](https://rxdb.info/articles/tanstack-db/tanstack-query-offline-persistence-upgrade.html.md)

## FAQ

No. TanStack DB keeps collection data in memory and delegates persistence to the collection implementation. TanStack ships SQLite persistence adapters for some platforms, and the **[RxDB collection](https://tanstack.com/db/latest/docs/collections/rxdb-collection)** persists data through any [RxStorage](https://rxdb.info/rx-storage.html.md) like IndexedDB, OPFS or SQLite.

Yes, intentionally. RxDB stores the data durably on disk while TanStack DB holds an in-memory copy for fast live queries. This duplication is what makes UI queries instant while keeping **[local-first](https://rxdb.info/articles/local-first-future.html.md)** persistence and sync.

Usually not. TanStack DB queries run entirely in memory, so RxDB indexes do not affect them. Indexes still matter when you query the **[RxCollection](https://rxdb.info/rx-collection.html.md)** directly, when replication uses filtered selectors, or when you load only a subset of the data into memory.

Yes. The `rxdbCollectionOptions()` function targets the framework-independent collection API of TanStack DB, so it works with every official framework binding. Only the `useLiveQuery` import changes, for example to `@tanstack/vue-db`. **[RxDB](https://rxdb.info/rx-database.html.md)** itself is framework-agnostic as well.

The `@tanstack/rxdb-db-collection` package requires `rxdb` version `16.17.2` or later as a peer dependency. No extra RxDB plugin is needed; the integration builds on the public **[RxCollection](https://rxdb.info/rx-collection.html.md)** API.

## Follow Up

- Read the official [RxDB collection documentation](https://tanstack.com/db/latest/docs/collections/rxdb-collection) at TanStack.
- Start with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).
- Learn how the [RxDB Sync Engine](https://rxdb.info/replication.html.md) replicates with any backend.
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐.
- Join the [RxDB Discord](/chat/) to discuss your setup.
