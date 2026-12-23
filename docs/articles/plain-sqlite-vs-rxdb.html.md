# Why Not Just Use SQLite? Plain SQLite vs RxDB on SQLite

> Compare plain SQLite with RxDB on top of SQLite. What you have to build yourself for live queries, sync, conflicts and migrations, and when plain SQLite is enough.

import {Faq, FaqItem} from '@site/src/components/faq';



**Plain SQLite** is the default local database on Android, iOS, [Electron](https://rxdb.info/articles/electron-sqlite.html.md) and Node.js, and for many apps it is all you need. [RxDB](https://rxdb.info/) does not replace SQLite. With the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) your documents still live in a normal SQLite file, and RxDB adds [observable queries](https://rxdb.info/rx-query.html.md), a [Sync Engine](https://rxdb.info/replication.html.md), [conflict handling](https://rxdb.info/transactions-conflicts-revisions.html.md) and [schema migrations](https://rxdb.info/migration-schema.html.md) on top. So the real decision is not SQLite or RxDB. It is whether you write that layer yourself or use one that exists. This page shows what plain SQLite gives you, what you have to build on top of it for an offline app that syncs, and when plain SQLite is the better choice.

## What Plain SQLite Gives You

SQLite is a library that runs inside your process and reads and writes one file. It is fast and stable, and the SQLite team estimates that [over one trillion SQLite databases](https://www.sqlite.org/mostdeployed.html) are in active use. You get:

- **SQL**: Joins, aggregations (`GROUP BY`, `SUM`), subqueries and window functions.
- **Transactions**: ACID writes to a single file.
- **Indexes**: B-tree indexes on any column or expression.
- **JSON functions**: [JSON1](https://www.sqlite.org/json1.html) is built in, so you can store and query JSON columns.

What SQLite does not do is talk to anything outside the process. There is no server, no network protocol and no way for one part of your app to observe what another part wrote. Everything in the next section sits on top of SQLite in your own code.

## What You Have to Build on Top of Plain SQLite

Let's say you have an app that shows a list of todos, works offline, and syncs with your backend. Each user has a few thousand to tens of thousands of documents. With plain SQLite these are the parts you write and maintain yourself:

### 1. Live Queries

SQLite has no observable queries. The closest feature is [`sqlite3_update_hook()`](https://www.sqlite.org/c3ref/update_hook.html), which calls a function when a row changes, but only for writes on the same database connection, and it is not exposed by every SQLite binding. Writes from another connection, another process, or another browser tab or Electron window are not reported. So you add your own event system, decide which queries a write affects, and run them again.

In RxDB every query is an RxJS observable. A component subscribes to `.$` and gets a new result whenever a matching document changes, also when the write came from another tab, window, or the replication.

### 2. Sync With Your Backend

SQLite has no replication. The [Session Extension](https://www.sqlite.org/sessionintro.html) records changes into changeset blobs, but it is disabled by default and has no transport, no checkpoints and no retry. You have to track which local changes are not yet pushed, pull the server changes since the last checkpoint, and handle a device that was offline for a week. [SQLite Sync](https://rxdb.info/articles/sqlite-sync.html.md) explains these parts in detail.

In RxDB the [Sync Engine](https://rxdb.info/replication.html.md) does this with checkpoints and an offline queue. It replicates with [any HTTP backend](https://rxdb.info/replication-http.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), [CouchDB](https://rxdb.info/replication-couchdb.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md) and others. On master of the RxDB repository (December 18, 2026) the replication protocol and the replication plugin are 3,697 lines of TypeScript (`src/replication-protocol` and `src/plugins/replication`), covered by 118 test cases in `test/unit/replication-protocol.test.ts` and `test/unit/replication.test.ts`. This is the size of the code a rewrite to plain SQLite has to replace.

### 3. Conflict Handling

When two devices change the same record while offline, one of the writes conflicts on the server. The conflict handler of the Session Extension can only [omit or replace a row](https://www.sqlite.org/session/sqlite3changeset_apply.html), so it keeps one side and drops the other. Merging fields is up to you.

RxDB calls a [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) that you define per collection, so you can merge fields by your own rules.

### 4. Schema Migrations

With plain SQLite you write `ALTER TABLE` statements, track the schema version, and migrate the data on the device. When the app syncs, old clients still send data in the old shape, so the server has to accept both.

In RxDB the schema is a [JSON schema](https://rxdb.info/rx-schema.html.md) with a version number. The [migration plugin](https://rxdb.info/migration-schema.html.md) runs your migration strategies per document on the device. The migration code is 1,512 lines with 78 test cases in `test/unit/migration-schema.test.ts` (same date and commit).

### 5. Encryption on Disk

SQLite stores data as plain text. The official [SQLite Encryption Extension](https://www.sqlite.org/com/see.html) costs US $2000 for a perpetual source code license (sqlite.org, checked December 18, 2026). Free alternatives like SQLCipher exist but have to be compiled into your build.

RxDB encrypts the fields you mark in the schema with the [encryption plugin](https://rxdb.info/encryption.html.md) before they are written, on every storage.

### 6. The Same Code on Every Runtime

SQLite on the web needs a WebAssembly build and OPFS, which has [its own limits](https://rxdb.info/articles/rxdb-vs-sqlite-wasm-vs-pglite.html.md). If your app also runs in a browser, plain SQLite means a second data layer. In RxDB the [storage](https://rxdb.info/rx-storage.html.md) is a configuration option, so the same collections and queries run on SQLite in React Native, Capacitor or Electron and on IndexedDB or OPFS in the browser. See [storage per runtime](https://rxdb.info/storage-per-runtime.html.md) for which storage to use where.

## Code Sample: A Live Todo List

The following shows the same feature twice, a list of open todos that updates when data changes.

### Plain SQLite

```ts
import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';

const db = new DatabaseSync('todos.db');
db.exec(`CREATE TABLE IF NOT EXISTS todos(
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0
)`);

// SQLite does not tell you when data changes, so every write
// has to go through a function that emits an event.
const changes = new EventEmitter();
function insertTodo(id: string, name: string) {
    db.prepare('INSERT INTO todos (id, name) VALUES (?, ?)').run(id, name);
    changes.emit('todos');
}

function watchOpenTodos(onResult: (rows: unknown[]) => void) {
    const run = () => onResult(
        db.prepare('SELECT * FROM todos WHERE done = 0').all()
    );
    run();
    changes.on('todos', run);
}

watchOpenTodos(rows => console.log(rows.length));
insertTodo('todo1', 'Learn RxDB');
```

This works inside one process. A second window, a second tab, or the sync code that writes pulled documents does not go through `insertTodo()`, so the list does not update. Each of these needs more code.

### RxDB on SQLite

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLite,
    getSQLiteBasicsNodeNative
} from 'rxdb/plugins/storage-sqlite';
import { DatabaseSync } from 'node:sqlite';

const myDatabase = await createRxDatabase({
    name: 'tododb',
    storage: getRxStorageSQLite({
        sqliteBasics: getSQLiteBasicsNodeNative(DatabaseSync)
    })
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
            required: ['id', 'name']
        }
    }
});

// Reactive query: emits a new array whenever a matching document changes,
// no matter which part of the app or the replication wrote it.
myDatabase.todos
    .find({ selector: { done: false } })
    .$.subscribe(todos => console.log(todos.length));

await myDatabase.todos.insert({ id: 'todo1', name: 'Learn RxDB' });
```

To sync this collection, add one [replication](https://rxdb.info/replication-http.html.md) call with a pull and a push handler.

## Performance

RxDB stores each document as JSON in SQLite, so it adds a layer between your code and the SQL engine. How much that layer costs depends on the storage. The free `getRxStorageSQLite()` of the RxDB core and `getRxStoragePremiumSQLite()` of [RxDB Premium ](/premium/) were measured on the same `node:sqlite` module with 3000 documents per collection (December 17, 2026): 50 serial inserts took 644.79 ms on the core storage and 4.98 ms on the premium storage, and 50 serial reads by id took 481.4 ms and 1.81 ms. The full table is in [Core Version vs Premium Version](https://rxdb.info/rx-storage-sqlite.html.md#core-version-vs-premium-version), and [RxStorage Performance](https://rxdb.info/rx-storage-performance.html.md) compares all storages. You can reproduce the numbers with `runPerformanceTests()` from the RxDB repository.

Plain SQLite with hand-written SQL and the right indexes has no such layer. When raw query speed on one device is all your app needs, plain SQLite is the faster option.

## When Plain SQLite Is the Better Choice

- **The data never leaves the device**: Without sync, most of the work above does not exist.
- **Your data is relational**: When the app needs joins over many tables or aggregations, write SQL. RxDB is a document database with [MongoDB-style (Mango) queries](https://rxdb.info/rx-query.html.md) and has no joins.
- **One screen, no live updates**: When nothing has to react to writes from other parts of the app, an event system is not needed.
- **Reports and analytics**: Aggregations over a large local dataset are what SQL is made for.

RxDB is the better fit when the app has to work offline, sync with a backend, update the UI from live queries, and run the same data code on mobile, desktop and the web. Because RxDB keeps the data in SQLite, you do not give up the SQLite file format by using it.

## FAQ

It depends on what the app does with the data. Use SQLite directly when the data stays on the device and is relational. Use a layer on top when the app needs live queries, sync and conflict handling, because SQLite has none of these. **[RxDB](https://rxdb.info/rx-database.html.md)** is such a layer and stores its data in SQLite with the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md).

No. RxDB uses SQLite as one of its storages. The data stays in a SQLite file, and RxDB adds observable queries, replication, conflict handling, schema migrations and encryption. In the browser the same RxDB code runs on IndexedDB or OPFS instead. Read more about the **[SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md)**.

No. `getRxStorageSQLite()` of the RxDB core has no limit on the number of documents or write operations and can be used in production. RxDB 17.7.2 and older had a trial version with a limit of 500 documents. The **[RxDB Premium ](/premium/)** storage `getRxStoragePremiumSQLite()` is faster, see the [measurement](https://rxdb.info/rx-storage-sqlite.html.md#core-version-vs-premium-version).

Only partly. `sqlite3_update_hook()` reports row changes made on the same database connection, and not every SQLite binding exposes it. Changes from other connections, processes or browser tabs are not reported. **[RxDB](https://rxdb.info/rx-query.html.md)** queries are observables that emit on every matching change across tabs and windows.

Yes, for offline apps it is the biggest part of the work. You need change tracking, checkpoints, an offline queue, retries and conflict handling, and SQLite brings none of it. The **[RxDB Sync Engine](https://rxdb.info/replication.html.md)** adds these on top of SQLite and works with any backend.

## Follow Up

- Start with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md)
- [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) and [storage per runtime](https://rxdb.info/storage-per-runtime.html.md)
- [SQLite Sync](https://rxdb.info/articles/sqlite-sync.html.md) and [Electron SQLite](https://rxdb.info/articles/electron-sqlite.html.md)
- [RxDB vs. SQLite-Wasm vs. PGlite](https://rxdb.info/articles/rxdb-vs-sqlite-wasm-vs-pglite.html.md) for the browser
- [Mobile database](https://rxdb.info/articles/mobile-database.html.md) and [Expo database](https://rxdb.info/articles/expo-database.html.md) options
- [RxDB on GitHub](/code/), leave a star ⭐
