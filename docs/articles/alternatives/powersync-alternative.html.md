# RxDB as a PowerSync Alternative for JavaScript Local-First Apps

> Compare RxDB and PowerSync for local-first JavaScript apps. Learn why RxDB offers lower browser latency, flexible storage, and an Apache 2.0 license.

import {Faq, FaqItem} from '@site/src/components/faq';



PowerSync looks attractive when you already run Postgres or MongoDB on the server and want a managed sync engine on top. For JavaScript teams the practical picture is more mixed. The browser client runs on top of WASM SQLite which adds read and write latency, the FSL source-available license restricts shipping competing products, and the server-authoritative model leaves little room to plug in a custom backend or non-SQL query layer.

RxDB takes a different route. It is a [local-first](https://rxdb.info/offline-first.html.md) JavaScript database that stays storage-agnostic, runs MongoDB-style queries against [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), [Dexie](https://rxdb.info/rx-storage-dexie.html.md), or [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), and lets you bring your own backend over [HTTP](https://rxdb.info/replication-http.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), or any other transport. RxDB is licensed under Apache 2.0, so commercial use is unrestricted.

## A Short History of PowerSync

PowerSync is built by JourneyApps, a South African company that ran an internal sync platform for years before publishing PowerSync as a standalone product around 2023. The first public version targeted Postgres, using logical replication and a change data capture (CDC) pipeline to stream row updates into a sync service. Clients embed a SQLite database, downloaded as a WASM build in the browser or as native SQLite on Flutter, Kotlin, and Swift.

Since the initial release the team has added a MongoDB backend connector, expanded the TypeScript-first SDKs for web and React Native, and tightened the integration with Supabase. The whole stack is published under the Functional Source License (FSL), a source-available license that converts to Apache 2.0 after two years. Until that conversion happens, you may not use PowerSync to build a product that competes with PowerSync itself or with the JourneyApps Platform.

## What is RxDB?

RxDB is a [reactive](https://rxdb.info/reactivity.html.md), [local-first](https://rxdb.info/articles/local-first-future.html.md) JavaScript database. Each [collection](https://rxdb.info/rx-collection.html.md) is defined by a JSON [schema](https://rxdb.info/rx-schema.html.md), stored on a pluggable storage layer, and queried with a Mango (MongoDB-style) query API. Every [query](https://rxdb.info/rx-query.html.md) is observable, so UI components re-render automatically when underlying data changes, locally or through a sync. The [replication protocol](https://rxdb.info/replication.html.md) is transport-agnostic, which means you can sync with Postgres, Mongo, Couch, Firestore, or any custom REST or GraphQL service, without changing how the application code reads or writes data.

## PowerSync Limitations for JavaScript Teams

### WASM SQLite Latency in the Browser

The PowerSync web client is a WASM build of SQLite that persists into IndexedDB or OPFS. Each query crosses the JavaScript and WASM boundary, decodes a SQLite result set, and returns rows back to the main thread. Benchmarks across local-first databases show that this layered approach adds milliseconds per query compared to a JavaScript-native engine that reads typed objects directly from IndexedDB or OPFS. For interactive UIs that observe many small queries the overhead compounds. RxDB sidesteps the WASM hop by running the query planner in JavaScript and going straight to the storage layer. See [Slow IndexedDB](https://rxdb.info/slow-indexeddb.html.md) for the underlying constraints and the strategies RxDB uses to stay fast.

### Server-Authoritative Model

PowerSync places business logic, conflict resolution, and access rules on the central Postgres or Mongo server through Sync Rules. This works well when the server is the unambiguous source of truth and you are happy to express policy in SQL. It is more restrictive when you want client-side conflict handlers, offline writes that merge with custom logic, or a backend that is not a single managed Postgres or Mongo cluster. RxDB lets you define a [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) per collection, run logic on the client, and choose any backend shape.

### Source-Available License

PowerSync ships under FSL, which forbids using the software to build a product that competes with PowerSync or the JourneyApps Platform for two years after each release. For agencies, platform vendors, and SaaS products that might overlap with sync tooling, this clause matters. RxDB is Apache 2.0, with no field-of-use restriction.

### SQL-Only Query DSL

PowerSync queries are SQL strings. That suits backend teams that already think in SQL, but it means schema migrations, type generation, and reactive bindings all flow through string parsing. RxDB queries are plain objects, type-checked against the schema, and composable in JavaScript:

```ts
const query = myDatabase.todos.find({
  selector: {
    done: false,
    priority: { $gte: 2 }
  },
  sort: [{ dueAt: 'asc' }]
});
```

Both projects are under active development. As of December 10, 2026, [the PowerSync JavaScript SDK](https://github.com/powersync-ja/powersync-js) has 742 GitHub stars while [RxDB](https://github.com/pubkey/rxdb) has 23,449.

## Why RxDB Works Well as a PowerSync Alternative

### Storage-Agnostic Client

RxDB separates the database API from the storage engine. You can pick the storage that fits the runtime:

- [IndexedDB storage](https://rxdb.info/rx-storage-indexeddb.html.md) for broad browser support.
- [OPFS storage](https://rxdb.info/rx-storage-opfs.html.md) for low-latency file system access in modern browsers.
- [Dexie storage](https://rxdb.info/rx-storage-dexie.html.md) when you want a familiar IndexedDB wrapper.
- [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md) for Node.js, Electron, Capacitor, or React Native.

Switching storages is a configuration change, not a rewrite.

### MongoDB-Style Queries with Reactivity

[RxQuery](https://rxdb.info/rx-query.html.md) accepts Mango selectors and returns observable results. Subscribing to a query gives you a stream of updates that fires whenever a matching document is inserted, updated, or deleted, locally or via [replication](https://rxdb.info/replication.html.md). This pairs naturally with React, Vue, Svelte, Angular, or any other framework that consumes observables.

### Bring Your Own Backend

RxDB does not require a managed sync server. The [HTTP replication](https://rxdb.info/replication-http.html.md) plugin handles the protocol details, and you provide pull and push handlers that talk to whatever endpoint you have, including a Postgres-backed REST API, a Mongo Atlas function, or a [GraphQL](https://rxdb.info/replication-graphql.html.md) gateway. You can also combine multiple replications, for example a server sync plus a peer-to-peer WebRTC sync, on the same collection.

### Apache 2.0 Licensing

The core RxDB engine is Apache 2.0. Premium plugins are available, but the base library imposes no field-of-use limits.

### First-Class Multi-Tab Support

RxDB coordinates writes and query state across multiple browser tabs through a leader election and broadcast channel system, so opening the app in two tabs does not duplicate sync work or produce inconsistent UI state.

## Code Sample: Schema and Mango Query

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';

const myDatabase = await createRxDatabase({
  name: 'mydatabase',
  storage: getRxStorageIndexedDB()
});

await myDatabase.addCollections({
  todos: {
    schema: {
      title: 'todo schema',
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        done: { type: 'boolean', default: false },
        dueAt: { type: 'string', format: 'date-time', maxLength: 30 },
        priority: { type: 'integer', minimum: 0, maximum: 10, multipleOf: 1 }
      },
      required: ['id', 'name', 'done', 'dueAt', 'priority'],
      indexes: ['dueAt', ['done', 'priority']]
    }
  }
});

// Observable Mango query
myDatabase.todos.find({
  selector: { done: false, priority: { $gte: 2 } },
  sort: [{ dueAt: 'asc' }]
}).$.subscribe(results => {
  console.log('open high-priority todos:', results.length);
});
```

The IndexedDB RxStorage is part of [RxDB Premium ](/premium/). The free [Dexie.js RxStorage](https://rxdb.info/rx-storage-dexie.html.md) also stores data in IndexedDB. Swap in `getRxStorageDexie()` from `rxdb/plugins/storage-dexie` and the rest of the code stays the same.

## Code Sample: HTTP Replication With a Postgres-Backed REST API

The handler shape below maps cleanly onto a Postgres backend. The pull handler returns documents whose `updated_at` is greater than the checkpoint, and the push handler upserts incoming rows and reports any server-side conflicts.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';

const replication = replicateRxCollection({
  collection: myDatabase.todos,
  replicationIdentifier: 'todos-postgres-rest',
  live: true,
  pull: {
    async handler(checkpoint, batchSize) {
      const since = checkpoint ? checkpoint.updatedAt : '1970-01-01T00:00:00Z';
      const res = await fetch(
        `/api/todos/pull?since=${encodeURIComponent(since)}&limit=${batchSize}`
      );
      const body = await res.json();
      return {
        documents: body.documents,
        checkpoint: body.checkpoint
      };
    }
  },
  push: {
    async handler(changeRows) {
      const res = await fetch('/api/todos/push', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(changeRows)
      });
      // Server returns the documents that lost a conflict
      return await res.json();
    }
  }
});

replication.error$.subscribe(err => console.error('sync error', err));
```

The REST endpoints can wrap any Postgres query you like, including row-level security, computed columns, and stored procedures. The same pattern applies to MongoDB, Supabase, or a service mesh in front of multiple databases.

## When PowerSync Makes Sense

PowerSync is a strong fit when:

- The team is SQL-first and wants to keep writing SQL on both client and server.
- The backend is already Postgres or Mongo and you want managed CDC without writing pull and push handlers.
- The product targets Kotlin or Swift in addition to web, or Flutter without a JavaScript runtime in between, and you want a single vendor SDK across all of them.
- The license terms are acceptable for the product you are building.

If those constraints match, PowerSync gives you a coherent path. If you need browser-first performance, a NoSQL query model, custom backends, or unrestricted licensing, RxDB is the better tool.

## FAQ

RxDB queries run in JavaScript directly against [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) or [OPFS](https://rxdb.info/rx-storage-opfs.html.md), so each read returns typed objects without crossing a WASM boundary or decoding a SQLite result set. PowerSync executes queries inside a WASM SQLite build that persists to the same browser primitives, which adds extra serialization on every read and write. See [Slow IndexedDB](https://rxdb.info/slow-indexeddb.html.md) for the underlying constraints both engines have to work around.

Yes. RxDB does not ship a built-in Postgres connector, but the [HTTP replication](https://rxdb.info/replication-http.html.md) plugin lets you put any REST service in front of Postgres and stream changes both ways. You can also use [GraphQL replication](https://rxdb.info/replication-graphql.html.md) with PostGraphile, Hasura, or a custom resolver layer.

PowerSync is source-available under the Functional Source License (FSL), which permits non-competing use and converts to Apache 2.0 two years after each release. There is also a hosted cloud tier with usage-based pricing. RxDB core is Apache 2.0 with no field-of-use restriction.

Yes for Flutter, no for Kotlin and Swift. RxDB targets JavaScript and TypeScript runtimes, including the browser, Node.js, Electron, Capacitor, and [React Native](https://rxdb.info/react-native-database.html.md). For Flutter, the [rxdb Dart package](https://rxdb.info/articles/flutter-database.html.md) runs RxDB inside of QuickJS and stores the data in SQLite, so queries, observables, and replication handlers are written in Dart. PowerSync ships native SDKs for Flutter, Kotlin, and Swift, so if those platforms are required without a JavaScript runtime in between, PowerSync covers more ground.

RxDB schemas are versioned. When you bump the version of a [collection schema](https://rxdb.info/rx-schema.html.md), you provide a migration strategy that maps documents from the previous version to the new one. The migration runs on the client when the database opens. PowerSync handles migrations through SQL DDL on the server plus client schema definitions that mirror the SQL tables.

## Comparison Table

| Topic | RxDB | PowerSync |
| --- | --- | --- |
| License | Apache 2.0 | FSL, source-available, two-year delayed Apache 2.0 |
| Client storage | Pluggable: [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), [Dexie](https://rxdb.info/rx-storage-dexie.html.md), [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), memory | WASM SQLite in browser, native SQLite elsewhere |
| Query language | Mango (MongoDB-style) JSON queries | SQL strings |
| Reactivity | Observable queries via RxJS | Watched SQL queries |
| Backend | Bring your own via [HTTP](https://rxdb.info/replication-http.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), WebRTC, Firestore, CouchDB | Managed sync service connected to Postgres or MongoDB |
| Conflict resolution | Per-collection custom handler on the client | Server-authoritative through Sync Rules |
| Client SDKs | JavaScript and TypeScript across browser, Node.js, Electron, [React Native](https://rxdb.info/react-native-database.html.md), plus [Flutter](https://rxdb.info/articles/flutter-database.html.md) via a Dart package | JavaScript, Flutter, Kotlin, Swift |
| Multi-tab | Built-in leader election and broadcast | Limited, depends on storage configuration |
| Self-hosting | Full client and replication code is open source | Self-hosted service available, gated by FSL terms |

## Follow Up

If your stack is JavaScript-first, runs in the browser, or needs a backend shape that PowerSync does not cover out of the box, RxDB is worth a closer look. Start with the [Replication guide](https://rxdb.info/replication.html.md), explore the [HTTP replication](https://rxdb.info/replication-http.html.md) plugin, and read [The Local-First Future](https://rxdb.info/articles/local-first-future.html.md) for the broader context. For real-time UI patterns, see [Realtime Database](https://rxdb.info/articles/realtime-database.html.md).

More resources:

- [RxDB Sync Engine](https://rxdb.info/replication.html.md)
- [HTTP Replication](https://rxdb.info/replication-http.html.md)
- [GraphQL Replication](https://rxdb.info/replication-graphql.html.md)
- [RxQuery API](https://rxdb.info/rx-query.html.md)
- [RxDB GitHub Repository](/code/)
