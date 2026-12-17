# Local Database - What It Is and How to Use One in JavaScript

> A local database like RxDB stores data on the user's device for instant queries and offline access. Learn how local databases work in JavaScript.

import {Faq, FaqItem} from '@site/src/components/faq';
import {Steps} from '@site/src/components/steps';
import {CenteredImage} from '@site/src/components/centered-image';
import {ComparisonTable} from '@site/src/components/comparison-table';
import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_BROWSER, PERFORMANCE_METRICS } from '@site/src/components/performance-data';

# Local Database

A **local database** stores data directly on the user's device instead of on a remote server. Common examples are [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) in native mobile apps, [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) as the raw browser storage API, and [RxDB](https://rxdb.info/) as a full local database for JavaScript applications. Your application reads and writes through the local database, so every query runs on the device without a network round trip, and the app keeps working when the device goes offline. RxDB adds [queries](https://rxdb.info/rx-query.html.md), [reactivity](https://rxdb.info/reactivity.html.md), and [replication](https://rxdb.info/replication.html.md) on top of the raw storage APIs of the browser, mobile, and [Node.js](https://rxdb.info/nodejs-database.html.md).

This page explains what a local database is, which options exist in JavaScript, where the raw storage APIs fall short, and how to run a local database in production.

## What is a Local Database?

A local database is a database engine that runs inside the application process on the client device. There is no database server to connect to and no network hop between your code and your data. The engine opens a file or a browser storage API, keeps indexes over the stored records, and answers queries from the same machine the user is holding. Well-known local databases are [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) as an embedded file database and [RxDB](https://rxdb.info/rx-database.html.md) as a local NoSQL database for JavaScript. The browser APIs IndexedDB and localStorage are the raw storage layers such a database builds on.

Two properties define a local database:

- **The data lives on the device**: records are written to disk on the client, in [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [localStorage](https://rxdb.info/rx-storage-localstorage.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), a [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) file, or a plain file on the [filesystem](https://rxdb.info/rx-storage-filesystem-node.html.md).
- **The application owns the database**: it starts and stops with your app, it needs no separate process, and it needs no credentials or connection pool.

Because of that, a read is a function call, not a request. The network becomes optional. The SQLite documentation describes the same idea for its engine: "the process that wants to access the database reads and writes directly from the database files on disk", and ["there is no intermediary server process"](https://www.sqlite.org/serverless.html).

When the device is online again, most local databases push the local changes to a backend and pull the remote ones, which is what makes the local copy useful across devices. This is the [offline-first](https://rxdb.info/offline-first.html.md) architecture: the local database, not the server, is the gateway for all persistent state changes in your application.

## What is Local Data?

Local data is data that is stored on the device where it is used: the phone, the laptop, or the browser profile of the user. The opposite is remote data, which is stored on a server and has to be requested over the network each time it is needed. A photo in the gallery of a phone is local data. The same photo in a cloud drive is remote data until it is downloaded.

A local database is the software that manages local data. It adds indexes, queries, and safe writes on top of the files or browser storage that hold the data.

## Local Database Options by Platform

The term "local database" covers different products depending on where the app runs:

| Platform | Common local databases | Notes |
| --- | --- | --- |
| Browser | [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [localStorage](https://rxdb.info/articles/localstorage.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), SQLite compiled to WebAssembly | MDN defines IndexedDB as ["a low-level API for client-side storage of significant amounts of structured data"](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) |
| Android | SQLite, Room | Room ["provides an abstraction layer over SQLite"](https://developer.android.com/training/data-storage/room) |
| iOS and macOS | SQLite, Core Data, SwiftData | Core Data and SwiftData are frameworks of Apple that persist to a local store |
| React Native, Capacitor, Electron, Tauri | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) through a native plugin | The JavaScript code talks to SQLite over a bridge |
| Node.js, Deno, Bun | SQLite, files on the [filesystem](https://rxdb.info/rx-storage-filesystem-node.html.md) | The database runs in the same process as the app |
| Windows development | SQL Server Express LocalDB | A local instance of SQL Server for developers, see the FAQ |
| All JavaScript runtimes | [RxDB](https://rxdb.info/rx-database.html.md) | Runs on top of the storages above and adds queries, reactivity, and sync |

SQLite is the engine behind most of these rows. Its authors estimate that ["there are over one trillion (1e12) SQLite databases in active use"](https://www.sqlite.org/mostdeployed.html).

## Local Database vs Remote Database

A remote database runs on a server you operate or rent. Every read and write travels over the network, so latency, packet loss, and downtime are part of each operation. A local database moves that work to the client.

| Property | Remote Database | Local Database |
| --- | --- | --- |
| Read latency | One network round trip per query | No network involved. 50 lookups by id take 7.9 ms on IndexedDB in the [measurements below](#local-database-performance) |
| Works offline | ❌ | ✅ |
| Data size | Bound by the server disk | Bound by the device. Browsers allow an origin [10% to 60% of the disk](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md) |
| Query load | Runs on your servers, scales with user count | Runs on the user's device, scales for free |
| Access control | Enforced in the database | Has to be enforced on the sync backend |
| Multi-user consistency | Strong, one source of truth | Eventual, needs [conflict resolution](https://rxdb.info/transactions-conflicts-revisions.html.md) |
| Aggregations over all users | ✅ | ❌ |

The two are not exclusive. Most production apps run both: a local database on the client for everything the user sees, and a remote database on the server as the durable source of truth that all clients replicate against.

## Key Benefits of a Local Database

- **Works offline**: all reads and writes go to the device, so the app stays usable without a connection. A sync-capable local database like [RxDB](https://rxdb.info/) queues local changes and [replicates](https://rxdb.info/replication.html.md) them when the network returns.
- **Instant data access**: a local query needs no network round trip. In the [measurements below](#local-database-performance), 50 lookups by id take 7.9 ms on IndexedDB, which is 0.16 ms per document.
- **Realtime UI**: a reactive local database such as RxDB pushes new [query results](https://rxdb.info/rx-query.html.md) to the UI whenever the underlying data changes, across all open browser tabs.
- **Less backend load**: every query answered on the device is a query your server never runs, which cuts hosting cost as the user count grows.
- **Simple setup**: there is no database server to install or operate. In JavaScript, `npm install rxdb rxjs` and one `createRxDatabase()` call give you a working local database.

## Types of Local Databases in JavaScript

JavaScript runtimes ship several storage APIs, and each has a different tradeoff between size, speed, and query support. RxDB runs on top of all of them through the [RxStorage](https://rxdb.info/rx-storage.html.md) layer, so the decision is a configuration change, not a rewrite.

- **[localStorage](https://rxdb.info/articles/localstorage.html.md)**: a synchronous key-value store with a limit of about 5 MB per origin. It blocks the main thread and has no indexes, but it is fast for small datasets and available everywhere.
- **[IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md)**: the standard browser database. It is asynchronous, transactional, supports secondary indexes, and stores [much more data](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md) than localStorage. The raw API is [low level and slow](https://rxdb.info/slow-indexeddb.html.md) for bulk operations.
- **[OPFS](https://rxdb.info/rx-storage-opfs.html.md)**: the Origin Private File System gives you file handles inside the browser sandbox. It is the fastest browser persistence option, and it needs a [Web Worker](https://rxdb.info/rx-storage-worker.html.md) for the synchronous access handles.
- **[SQLite](https://rxdb.info/rx-storage-sqlite.html.md)**: the default local database on mobile and desktop. It is used in [React Native](https://rxdb.info/react-native-database.html.md), [Capacitor](https://rxdb.info/capacitor-database.html.md), [Electron](https://rxdb.info/electron-database.html.md), and [Tauri](https://rxdb.info/tauri-database.html.md), and it also runs in the browser compiled to WebAssembly.
- **[Filesystem](https://rxdb.info/rx-storage-filesystem-node.html.md)**: in Node.js, Deno, and Bun a local database can write to disk in the same process. See the [Node.js database](https://rxdb.info/nodejs-database.html.md) page.
- **[Memory](https://rxdb.info/rx-storage-memory.html.md)**: a non-persistent [in-memory database](https://rxdb.info/articles/in-memory-nosql-database.html.md) for tests, short sessions, and caching layers.
- **[RxDB](https://rxdb.info/rx-database.html.md)**: a local-first NoSQL database for JavaScript. It is not another storage engine. It runs on top of the engines above and adds [Mango queries](https://rxdb.info/rx-query.html.md), observable results, [schema migrations](https://rxdb.info/migration-schema.html.md), [encryption](https://rxdb.info/encryption.html.md), and [replication](https://rxdb.info/replication.html.md).

A deeper comparison of the browser options with benchmarks is in the [browser storage](https://rxdb.info/articles/browser-storage.html.md) overview and in the [localStorage vs IndexedDB vs OPFS vs SQLite](https://rxdb.info/articles/localstorage-indexeddb-cookies-opfs-sqlite-wasm.html.md) article.

## Where Local Databases Are Used

- **Offline functionality**: field service tools, note apps, and [offline-first CRMs](https://rxdb.info/articles/offline-database.html.md) have to stay usable in a basement, on a plane, or in a truck. The user keeps writing, and the changes sync later.
- **Zero-latency interfaces**: when the data is already on the device, a click updates the UI in the same frame. There is no spinner, and no [optimistic UI](https://rxdb.info/articles/optimistic-ui.html.md) workaround is needed, because the write is real and local.
- **Realtime and collaboration**: chat apps, dashboards, and shared editors observe the local database and re-render when a change arrives, no matter whether it came from the user, from [another browser tab](https://rxdb.info/leader-election.html.md), or from the [replication](https://rxdb.info/replication.html.md).
- **Reduced backend cost**: every query answered on the client is a query your server never runs. This is one of the strongest arguments for a [local-first architecture](https://rxdb.info/articles/local-first-future.html.md) at scale.
- **[Progressive Web Apps](https://rxdb.info/articles/progressive-web-app-database.html.md)**: a service worker caches the code, and a local database caches the state. Together they make a web app behave like a native one.
- **Privacy**: data that is processed on the device does not have to leave it. Fields that must stay secret can be [encrypted](https://rxdb.info/encryption.html.md) at rest.

## Where the Raw Storage APIs Fall Short

IndexedDB, localStorage, and SQLite are storage engines. They store bytes and give them back. The trouble starts when you build an actual application on top of them. This is the gap a local database like [RxDB](https://rxdb.info/) closes: it adds queries, reactivity, schema migrations, encryption, and sync on top of the storage engine of your choice.

### 1. Queries

localStorage has no query support at all, so you end up parsing JSON and filtering arrays by hand. IndexedDB has indexes and cursors, but no query language: a filter over two fields with a sort is dozens of lines of cursor code, and you have to pick the right index yourself. RxDB gives you [MongoDB-style (Mango) queries](https://rxdb.info/rx-query.html.md) with a [query planner](https://rxdb.info/query-optimizer.html.md) that selects the index for you.

### 2. Reactivity

The raw APIs are request and response. When a document changes, nothing tells your UI. Most apps work around this with manual refetching after every write, which misses changes from other tabs and from the sync process. A local database with [observable queries](https://rxdb.info/reactivity.html.md) emits a new result set whenever a matching document changes, and RxDB uses the [EventReduce algorithm](https://github.com/pubkey/event-reduce) to compute the new result on the CPU instead of re-running the query.

### 3. Schemas and Migrations

Every client device carries its own copy of the data, so a schema change has to run on every device, at unpredictable times, and possibly across several app versions at once. Doing this by hand is where local-first projects lose data. RxDB validates documents against a [JSON schema](https://rxdb.info/rx-schema.html.md) and runs versioned [migrations](https://rxdb.info/migration-schema.html.md) on startup.

### 4. Synchronization and Conflicts

Two users edit the same document while both are offline. When they reconnect, someone has to decide what the document looks like now. A transaction cannot help here, because it is not possible to hold a lock across maybe-offline client devices. You need [revisions, checkpoints, and a conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md). RxDB ships this as the [Sync Engine](https://rxdb.info/replication.html.md), with plugins for [HTTP](https://rxdb.info/replication-http.html.md), [WebSocket](https://rxdb.info/replication-websocket.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), [CouchDB](https://rxdb.info/replication-couchdb.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [NATS](https://rxdb.info/replication-nats.html.md), and [peer-to-peer WebRTC](https://rxdb.info/replication-webrtc.html.md).

### 5. Encryption

IndexedDB writes plain text to the user's disk. There is no flag to turn that off. Anyone with file access to the profile folder can read every record. The [encryption plugin](https://rxdb.info/encryption.html.md) encrypts the fields you flag before they hit the disk and decrypts them on read, which matters for tokens, health data, and anything else you would not want on a stolen laptop. The details are in the [IndexedDB encryption](https://rxdb.info/articles/indexeddb/indexeddb-encryption.html.md) guide.

### 6. Multi-Tab Behavior

A user opens your app in three tabs. Each tab has its own JavaScript process and its own view of the data, and each one runs its own replication. RxDB elects a [leader tab](https://rxdb.info/leader-election.html.md) so the sync runs once, and broadcasts changes to the other tabs so all of them stay consistent.

## How to Use RxDB as Your Local Database

RxDB (Reactive Database) is a local-first, NoSQL database for JavaScript applications. It runs in the browser, Node.js, Electron, React Native, Capacitor, Deno, and Bun. The following setup gives you a persistent local database with typed documents, reactive queries, and a sync target.

### Install RxDB

```bash
npm install rxdb rxjs
```

### Create the Database

Pick an [RxStorage](https://rxdb.info/rx-storage.html.md) for your runtime. The localStorage-based storage is the simplest browser default, and swapping it for [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), or [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) later is a one-line change.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const db = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage()
});
```

### Define a Schema

The schema is [JSON schema](https://rxdb.info/rx-schema.html.md). It defines the fields, the indexes, and the primary key, and RxDB uses it to validate every write.

```ts
await db.addCollections({
    todos: {
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                // the primary key must have a maxLength
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean', default: false },
                dueAt: { type: 'string', format: 'date-time', maxLength: 30 }
            },
            required: ['id', 'name', 'done', 'dueAt'],
            indexes: ['dueAt']
        }
    }
});
```

### Write and Query Locally

Inserts and queries run on the device. There is no `await fetch()` in this code path.

```ts
await db.todos.insert({
    id: 'todo1',
    name: 'Learn RxDB',
    done: false,
    dueAt: '2026-01-01T10:00:00.000Z'
});

const openTodos = await db.todos.find({
    selector: { done: { $eq: false } }
}).exec();
// > [RxDocument]
```

### Observe the Data

Subscribe to a query and the callback fires again on every change, whether it came from this tab, another tab, or the replication.

```ts
db.todos.find({
    selector: { done: { $eq: false } }
}).$.subscribe(openTodos => {
    // re-render the list, the local database pushed the update
    console.log('open todos: ' + openTodos.length);
});
```

### Sync With a Backend

The [replication](https://rxdb.info/replication.html.md) runs in the background. Your UI keeps reading from the local database while the sync catches up.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';

replicateRxCollection({
    collection: db.todos,
    replicationIdentifier: 'todos-http-replication',
    live: true,
    pull: {
        handler: async (checkpoint) => fetch(
            'https://example.com/api/todos/pull?' +
            new URLSearchParams({ checkpoint: JSON.stringify(checkpoint) })
        ).then(res => res.json())
    },
    push: {
        handler: async (rows) => fetch('https://example.com/api/todos/push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rows)
        }).then(res => res.json())
    }
});
```

The same code runs in [React](https://rxdb.info/articles/react-database.html.md), [Angular](https://rxdb.info/articles/angular-database.html.md), [Vue](https://rxdb.info/articles/vue-database.html.md), and [Svelte](https://rxdb.info/svelte.html.md). Only the binding between the observable and the component changes.

## Local Database Performance

The main performance win of a local database is that the network is gone. What remains is the difference between the storage engines, and that difference is large. The chart below shows the same operations run against different browser storages (lower is better).

You can reproduce these numbers with the [performance test suite](https://rxdb.info/rx-storage-performance.html.md). Three things matter most in practice:

- **Batch your writes**: one bulk write of 500 documents is much cheaper than 500 single writes, because each transaction has a fixed overhead.
- **Index what you sort and filter on**: an unindexed query has to scan the whole collection, and on a client device that scan happens on the same thread that paints the UI.
- **Keep the dataset bounded**: sync only the documents a user needs, and run the [cleanup plugin](https://rxdb.info/cleanup.html.md) so deleted documents do not pile up.

For large datasets, [key compression](https://rxdb.info/key-compression.html.md) saves up to 40% disk space, and moving the storage into a [Web Worker](https://rxdb.info/rx-storage-worker.html.md) keeps the main thread free.

## When a Local Database Is the Wrong Choice

A local database is not free. In these cases a server-side database is the better tool:

- **The dataset does not fit on the device.** Browsers cap the storage per origin, with [10 GiB as the default limit in Firefox](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md), and the first sync has to download all of the data. Local-first works when the dataset per user is bounded.
- **You need aggregations over all users.** Reports across the whole dataset belong on the server, because no client has all of the data.
- **The data must never be on the client.** Anything on a user's device can be extracted from it. Encryption raises the bar, but data the user must never see should not be replicated to them.
- **Strong consistency is a hard requirement.** Bank transfers and seat reservations need a single authority. Offline clients cannot provide one.

For everything else, the [downsides of offline-first](https://rxdb.info/downsides-of-offline-first.html.md) page lists the tradeoffs in detail.

## FAQ

A **local database** is a database that runs on the user's own device inside the application process, instead of on a remote server. It stores records in browser storage like [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) or in a file such as [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), and it answers queries without any network access. Because there is no round trip, reads and writes are answered on the device, and the application keeps working when the device is offline. [RxDB](https://rxdb.info/) is a local database for JavaScript applications that runs on these storage layers and adds queries, reactivity, and [replication](https://rxdb.info/replication.html.md).

Local data is data that is stored on the device where it is used, like the phone, the laptop, or the browser of the user. It can be read without a network connection. Remote data is stored on a server and has to be requested over the network.

LocalDB is a Microsoft product and not a general term. The documentation defines it: ["Microsoft SQL Server Express LocalDB is a feature of SQL Server Express targeted to developers."](https://learn.microsoft.com/en-us/sql/database-engine/configure-windows/sql-server-express-localdb) It starts a SQL Server instance on the machine of the developer when the app connects, so code can be written and tested without a full SQL Server installation. It is not built to be shipped inside of a web or mobile app.

No. A local database runs inside of the application process and reads and writes files or browser storage on the same device. A server is only needed when the data has to be [synced](https://rxdb.info/replication.html.md) between devices or users. A database server that runs on `localhost` during development is a different thing: it is still a separate server process, only on the same machine.

**[RxDB](https://rxdb.info/rx-database.html.md)** is a local database built for JavaScript. It runs in the browser, Node.js, Electron, React Native, Capacitor, Deno, and Bun, stores data through swappable [RxStorage](https://rxdb.info/rx-storage.html.md) engines like IndexedDB, OPFS, and SQLite, and adds MongoDB-style (Mango) queries, observable results, [encryption](https://rxdb.info/encryption.html.md), and [replication](https://rxdb.info/replication.html.md). When you only need raw storage without queries or sync, IndexedDB in the browser and SQLite on mobile are the built-in options.

Instant data access without a network. Queries and writes are handled on the device, so the UI updates immediately and the app stays usable during connection drops. You also move the query load off your servers and onto the user's hardware, which reduces backend cost and bandwidth. An [offline-first](https://rxdb.info/offline-first.html.md) application requires a local database to function without a network connection.

A **local database** runs on the user's device and answers every query locally. A **cloud database** runs on remote servers, needs an active connection for each request, and is centralized. Local databases give you zero latency, offline capability, and cheap horizontal scaling because each client does its own work. Cloud databases give you unlimited storage, aggregations across all users, and strong consistency. Most production apps use both and connect them with [replication](https://rxdb.info/replication.html.md).

For small datasets, the [localStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md) is the simplest option with the smallest bundle. For anything bigger, use an [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) or [OPFS](https://rxdb.info/rx-storage-opfs.html.md) based storage, because they store far more data and do not block the main thread. **[RxDB](https://rxdb.info/rx-database.html.md)** runs on all of them through the [RxStorage](https://rxdb.info/rx-storage.html.md) layer, so you can start with localStorage and switch later without changing your application code.

Yes. Working offline is the reason local databases exist. All reads and writes go to the device, so the app behaves the same with or without a connection. The changes made while offline are queued and sent to the backend by a background [replication](https://rxdb.info/replication.html.md) process once connectivity returns, and any [conflicts](https://rxdb.info/transactions-conflicts-revisions.html.md) are resolved by a conflict handler you define.

It depends on the runtime. `localStorage` is limited to about 5 MiB per origin. IndexedDB and OPFS share a quota that is a part of the total disk size: up to 60% per origin in Chrome and Safari, and 10% with a cap of 10 GiB in Firefox, as described in the [IndexedDB storage limit](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md) article. On mobile and desktop, [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) is bound only by the disk of the device.

No, not by default. IndexedDB, localStorage, and plain SQLite files store data as plain text on disk, and anyone with file access to the device can read them. The RxDB [encryption plugin](https://rxdb.info/encryption.html.md) encrypts the fields you mark in the schema before they are written and decrypts them on read. See the [IndexedDB encryption](https://rxdb.info/articles/indexeddb/indexeddb-encryption.html.md) guide for how this works in the browser.

An **embedded database** (such as [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) or [RxDB](https://rxdb.info/rx-database.html.md)) is linked into the application itself instead of running as a separate service. Use one for client-side applications such as mobile apps, [Electron](https://rxdb.info/electron-database.html.md) desktop binaries, or [Progressive Web Apps](https://rxdb.info/articles/progressive-web-app-database.html.md) that need low-latency data access and offline behavior, and when you want to avoid operating a separate database cluster. See the [embedded database](https://rxdb.info/articles/embedded-database.html.md) article for details.

For JavaScript and TypeScript applications, **[RxDB](https://rxdb.info/rx-database.html.md)** provides offline-first synchronization with automated [conflict resolution](https://rxdb.info/transactions-conflicts-revisions.html.md) against [CouchDB](https://rxdb.info/replication-couchdb.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), [HTTP](https://rxdb.info/replication-http.html.md) endpoints, or peer-to-peer networks via [WebRTC](https://rxdb.info/replication-webrtc.html.md). Other options in the ecosystem are PouchDB, WatermelonDB, and cloud SDKs like Firebase Firestore and Supabase. A comparison of them is in the [alternatives](https://rxdb.info/alternatives.html.md) list.

For traditional server clusters, PostgreSQL or MongoDB are the standard. For [Node.js](https://rxdb.info/nodejs-database.html.md) tools, edge deployments, and standalone applications, an embedded engine like **[SQLite](https://rxdb.info/rx-storage-sqlite.html.md)** or **[RxDB's filesystem storage](https://rxdb.info/rx-storage-filesystem-node.html.md)** gives you low-latency access inside the same process, without an external database dependency.

A **document-oriented database** such as RxDB stores data as [JSON documents](https://rxdb.info/articles/json-database.html.md), which map directly onto JavaScript objects and tolerate evolving data models. A **relational local database** such as [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) organizes data into rows and columns with a fixed schema and is optimized for JOIN queries. For client-side applications, documents usually win because serialization to the UI and to the sync protocol is trivial. The reasoning is explained on the [why NoSQL](https://rxdb.info/why-nosql.html.md) page.

## Follow Up

- Build a working local database in a few minutes with the [Quickstart Tutorial](https://rxdb.info/quickstart.html.md).
- Add a sync server to the local database with the guide [How to Build a Local-First App with Sync](https://rxdb.info/articles/how-to-build-local-first-app.html.md).
- Read how a local database changes the architecture of an app in the [local-first](https://rxdb.info/articles/local-first-future.html.md) article.
- Compare RxDB with [other local database solutions](https://rxdb.info/alternatives.html.md) to find the fit for your requirements.
- Check the code on [GitHub](/code/).
- Ask questions in the [community chat](/chat/).
