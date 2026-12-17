# Tauri Database - Storage Options for Tauri Desktop Apps

> Which database to use in a Tauri desktop app. Compare the Tauri SQL plugin, the Store plugin, SQLite in Rust and RxDB, with a step by step SQLite setup, reactive queries and sync.

import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';

# Tauri Database - RxDB with SQLite, IndexedDB and Sync

[Tauri](https://tauri.app/) is a framework to build desktop and mobile apps with a web frontend and a Rust core. A **Tauri database** has to run on the user's device, work without an internet connection, and update the UI when data changes. [RxDB](https://rxdb.info/) is a [local-first](https://rxdb.info/articles/local-first-future.html.md), NoSQL database for JavaScript applications that runs inside the Tauri webview and stores its data in SQLite through the official Tauri SQL plugin. This page compares the database options for Tauri desktop apps, explains how data storage works in Tauri, which [RxStorage](https://rxdb.info/rx-storage.html.md) to pick, and how to set up RxDB with Tauri SQLite, [reactive queries](https://rxdb.info/rx-query.html.md), and [replication](https://rxdb.info/replication.html.md).

## A Minimal RxDB Example in Tauri

The frontend of a Tauri app is a normal web app. This means that RxDB runs there without any change to your Rust code. Install RxDB with `npm install rxdb rxjs` and create a database with the [localStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md):

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage()
});
await myDatabase.addCollections({
    todos: { schema: todoSchema }
});

// Reactive query: emits a new array whenever a matching todo changes.
myDatabase.todos.find({ selector: { done: false } }).$.subscribe(todos => {
    console.log('open todos: ' + todos.length);
});
```

The `todoSchema` is the [example schema](https://rxdb.info/rx-schema.html.md#example-schema) that is used on all pages of these docs. The `.$` returns an [RxJS Observable](https://rxdb.info/reactivity.html.md) so that your UI is updated whenever the query result changes.

This is enough for a prototype. For production data you should store the documents in SQLite, which is shown below.

## How Data Storage Works in Tauri

A Tauri app consists of two parts:

- The **webview** which renders your HTML, CSS, and JavaScript. Tauri does not ship its own browser engine. It uses the webview of the operating system: [WebView2 on Windows and WebKit on macOS and Linux](https://tauri.app/reference/webview-versions/).
- The **Rust core** which has access to the filesystem and to native libraries like SQLite.

Because Tauri does not bundle a browser engine, the [Tauri docs](https://tauri.app/start/) state that "a minimal Tauri app can be less than 600KB in size". Since the [2.0 release on October 2, 2024](https://tauri.app/blog/tauri-20/) Tauri also builds apps for iOS and Android.

Both parts talk to each other with [asynchronous message passing](https://tauri.app/concept/inter-process-communication/). The frontend invokes a Rust command and gets a response back, and all arguments and return data must be serializable to JSON.

This is important to understand because you have to decide in which of the two parts your data lives. RxDB always runs in the webview, next to your UI code. The storage below RxDB can be either a browser API of the webview or a SQLite database in the Rust core.

## Database Options for Tauri Desktop Apps

Tauri has no built-in database. It has official plugins for storage, and it gives you the storage APIs of the webview and the full Rust ecosystem. The plugin statements in this table were checked against the Tauri documentation on December 10, 2026.

| Option | Where it runs | Data model | Queries | Tells the UI about changes | Sync with a server |
|:--- |:--- |:--- |:--- |:--- |:--- |
| **[Store plugin](https://tauri.app/plugin/store/)** | Rust core, called from the webview or from Rust | Key-value pairs in a JSON file | Get by key | No | No |
| **[SQL plugin](https://tauri.app/plugin/sql/)** | Rust core, called from the webview | Relational (SQLite, MySQL, PostgreSQL) | SQL strings | No | No |
| **SQLite in your own Rust commands** | Rust core | Relational | SQL in Rust | No | No |
| **localStorage and IndexedDB** | Webview | Key-value pairs or object stores | By key or by index | No | No |
| **RxDB on the SQL plugin** | Webview, with the data in SQLite | JSON documents with a schema | [Mango queries](https://rxdb.info/rx-query.html.md) | Yes, queries are observable | Yes, with the [Sync Engine](https://rxdb.info/replication.html.md) |

- The **Store plugin** "provides a persistent key-value store" ([Tauri docs](https://tauri.app/plugin/store/)). Use it for settings and small state. It has no queries.
- The **SQL plugin** is described as a "plugin providing an interface for the frontend to communicate with SQL databases through sqlx. It supports the SQLite, MySQL and PostgreSQL drivers" ([Tauri docs](https://tauri.app/plugin/sql/)). You write SQL strings in JavaScript and define the table migrations in Rust.
- **SQLite in your own Rust commands** means that you open the database in Rust with a crate like `rusqlite` or `sqlx` and expose one Tauri command per operation. This fits when most of the logic of the app is written in Rust.
- **localStorage and IndexedDB** are the [browser storage](https://rxdb.info/articles/browser-storage.html.md) APIs of the webview. They need no plugin.
- **RxDB** does not replace SQLite. It uses the SQL plugin as its storage and adds a schema, observable queries, and replication on top.

### The Tauri SQL Plugin Alone or with RxDB

With the SQL plugin alone, a query is a one-time read. When a row changes, your code has to know which parts of the UI depend on it and has to run the query again:

```ts
import Database from '@tauri-apps/plugin-sql';

const db = await Database.load('sqlite:app.db');
await db.execute(
    'UPDATE todos SET done = $1 WHERE id = $2',
    [1, 'todo1']
);
// The UI does not know about the write. Run the query again by hand.
const openTodos = await db.select('SELECT * FROM todos WHERE done = $1', [0]);
```

With RxDB on top of the same plugin, you subscribe to the query once. The result is emitted again after each write that changes it, also when the write comes from the replication:

```ts
myDatabase.todos.find({ selector: { done: false } }).$.subscribe(openTodos => {
    renderTodoList(openTodos);
});
await myDatabase.todos.findOne('todo1').patch({ done: true });
```

Use the SQL plugin alone when the data is relational, stays on one device, and is read in a few places. Use RxDB when the UI has to react to changes, when the data has to sync between devices, or when the same code also has to run in a browser or in [Electron](https://rxdb.info/electron-database.html.md).

## Storage Options for RxDB in Tauri

RxDB has a swappable storage layer. Switching storages is a configuration change, not a rewrite. See [Storage per Runtime](https://rxdb.info/storage-per-runtime.html.md) for what is free and what is premium on each runtime. In a Tauri app you can use:

- **[SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md)**: stores the documents in a SQLite file through the [Tauri SQL plugin](https://tauri.app/plugin/sql/). This is the recommended storage for production.
- **[IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md)**: stores the documents in the IndexedDB of the webview. It is part of [RxDB Premium ](/premium/).
- **[localStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md)**: free and has no setup. Use it for prototypes and small datasets.
- **[Memory RxStorage](https://rxdb.info/rx-storage-memory.html.md)**: keeps the documents in the JavaScript memory without persistence. Use it in [unit tests](https://rxdb.info/testing.html.md).

The browser storages save their data inside the data folder of the webview. With SQLite you get one database file at a known location that you can back up, inspect with any SQLite tool, and that does not depend on which webview engine the operating system provides.

## Using RxDB with Tauri SQLite

In the following steps you add the Tauri SQL plugin to your app and use it as storage for RxDB. A complete project with these steps is in the [RxDB Tauri example](https://github.com/pubkey/rxdb/tree/master/examples/tauri).

### Add the Tauri SQL plugin

Add the [SQL plugin](https://tauri.app/plugin/sql/#setup) with `sqlite` as the database engine. Run the first command inside the `src-tauri` folder:

```bash
cargo add tauri-plugin-sql --features sqlite
npm install @tauri-apps/plugin-sql
```

Then register the plugin in `src-tauri/src/lib.rs`:

```rust
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
```

### Allow the SQL commands

Tauri blocks plugin commands that are not listed in your capabilities. The `sql:default` permission only allows you to open a connection and to read. RxDB also writes, so you have to add `sql:allow-execute` in `src-tauri/capabilities/default.json`:

```json
{
    "identifier": "default",
    "windows": ["main"],
    "permissions": [
        "core:default",
        "sql:default",
        "sql:allow-execute"
    ]
}
```

### Install RxDB

```bash
npm install rxdb rxjs
```

### Create the database

Import the SQL plugin and pass it to `getSQLiteBasicsTauri()`. This function wraps the plugin so that the SQLite RxStorage can use it.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import {
    getRxStorageSQLiteTrial,
    getSQLiteBasicsTauri
} from 'rxdb/plugins/storage-sqlite';
import sqlite3 from '@tauri-apps/plugin-sql';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageSQLiteTrial({
        sqliteBasics: getSQLiteBasicsTauri(sqlite3)
    })
});

await myDatabase.addCollections({
    todos: { schema: todoSchema }
});
```

### Write and query data

From here on the API is the same as on every other platform.

```ts
await myDatabase.todos.insert({
    id: 'todo1',
    name: 'Learn RxDB',
    done: false,
    dueAt: '2026-01-01T10:00:00.000Z',
    priority: 8,
    tags: ['learning', 'rxdb']
});

const openTodos = await myDatabase.todos.find({
    selector: { done: false },
    sort: [{ dueAt: 'asc' }]
}).exec();
// > [ RxDocument<todo1> ]
```

### Switch to the Premium SQLite Storage for Production

The example above uses the trial version of the SQLite RxStorage that ships with RxDB Core. The trial version is made for evaluation. It does not use indexes, has no [attachment support](https://rxdb.info/rx-attachment.html.md), stores at most `500` non-deleted documents, runs at most `500` operations per collection instance, and runs queries in memory.

For production, use the SQLite RxStorage from [RxDB Premium ](/premium/). It [translates the query operators into SQL](https://rxdb.info/rx-storage-sqlite.html.md#query-operators) so that SQLite uses its indexes and only returns the matching rows. Only the import changes:

```ts
import {
    getRxStorageSQLite,
    getSQLiteBasicsTauri
} from 'rxdb-premium/plugins/storage-sqlite';
import sqlite3 from '@tauri-apps/plugin-sql';

const storage = getRxStorageSQLite({
    sqliteBasics: getSQLiteBasicsTauri(sqlite3)
});
```

## Where the SQLite File is Stored

The SQL plugin opens database files [relative to the app config directory](https://tauri.app/plugin/sql/) of your Tauri app (`BaseDirectory::AppConfig`). RxDB creates files that end with `.db` in that folder.

This means that your documents are not stored inside the data folder of the webview. You can copy the file for a backup and open it with any SQLite tool.

## Sync a Tauri Database with a Server

A desktop app that only stores data locally is easy to build. The trouble starts when the same user opens the app on a second device, or when multiple users work on the same data while some of them are offline.

RxDB solves this with its [Sync Engine](https://rxdb.info/replication.html.md). Each client writes to its [local database](https://rxdb.info/articles/local-database.html.md) first and the replication runs in the background. When the device is offline, the app keeps working and the changes are pushed when the connection is back. Conflicts are resolved with a [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) that you can customize.

The replication protocol runs over plain [HTTP](https://rxdb.info/replication-http.html.md), so the backend does not have to be written in JavaScript. A server written in Rust can implement the pull and push endpoints. There are also ready-made plugins for [GraphQL](https://rxdb.info/replication-graphql.html.md), [CouchDB](https://rxdb.info/replication-couchdb.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [Supabase](https://rxdb.info/replication-supabase.html.md), and [WebRTC](https://rxdb.info/replication-webrtc.html.md).

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';

const replicationState = replicateRxCollection({
    collection: myDatabase.todos,
    replicationIdentifier: 'todos-http-replication',
    pull: {
        async handler(checkpoint, batchSize) {
            /* ... fetch changed documents from your server ... */
        }
    },
    push: {
        async handler(changedRows) {
            /* ... send local changes to your server ... */
        }
    }
});
```

The full handlers are explained in the [HTTP replication tutorial](https://rxdb.info/replication-http.html.md).

## Limitations

- **RxDB runs in the webview, not in Rust**: RxDB is a JavaScript library. There is no Rust API. When a Rust command needs data from the database, pass that data as an argument when you invoke the command.
- **Do not write to the RxDB tables from Rust**: RxDB emits its change events in JavaScript. A row that is changed directly in the SQLite file is not noticed by RxDB, so reactive queries and the replication do not see it.
- **Each storage call crosses the IPC**: With the SQLite RxStorage every read and write is sent from the webview to the Rust core and the result comes back as JSON. Prefer [bulk operations](https://rxdb.info/rx-collection.html.md#bulkinsert) like `bulkInsert()` over many single writes.
- **The trial storage is not made for production**: It is limited to `500` documents and `500` operations per collection instance and runs queries in memory.

## FAQ

Use SQLite as the storage engine and put a database layer on top that fits your UI. When you only need to save and load rows, the [Tauri SQL plugin](https://tauri.app/plugin/sql/) alone is enough. When your app needs reactive queries, a schema with migrations, or sync with a server, use **[RxDB](https://rxdb.info/rx-database.html.md)** on top of the SQL plugin with the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md).

No. Tauri has no database in its core. It has two official storage plugins: the [Store plugin](https://tauri.app/plugin/store/), which is a key-value store in a file, and the [SQL plugin](https://tauri.app/plugin/sql/), which connects the frontend to SQLite, MySQL, or PostgreSQL through `sqlx`. The webview also provides localStorage and IndexedDB.

Use the [SQL plugin](https://tauri.app/plugin/sql/) directly when you want to write SQL and the data stays on one device. Use **[RxDB](https://rxdb.info/rx-database.html.md)** on top of the plugin when the UI has to update from live queries, when you need [schema migrations](https://rxdb.info/migration-schema.html.md) in JavaScript, or when the data has to [sync](https://rxdb.info/replication.html.md) with a server. RxDB stores its documents through the same plugin, so the data is in a SQLite file in both cases.

Yes. The Tauri frontend runs in the webview of the operating system, which provides the same storage APIs as a browser. **[RxDB](https://rxdb.info/rx-database.html.md)** can use them with the [localStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md) or the [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md). For production data SQLite is recommended, because the data is stored in one file in the app config directory instead of in the data folder of the webview.

No. **[RxDB](https://rxdb.info/rx-database.html.md)** is a JavaScript library and runs in the webview of your Tauri app. Your Rust code can still take part in the data flow: a Rust server can implement the endpoints of the [HTTP replication](https://rxdb.info/replication-http.html.md), and Rust commands can receive documents as JSON arguments.

Yes, for evaluation. The trial version of the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) is part of the open source **[RxDB](https://rxdb.info/rx-database.html.md)** Core and includes `getSQLiteBasicsTauri()`. It is limited to `500` documents and `500` operations per collection instance and does not use indexes. The production version is part of [RxDB Premium ](/premium/).

Yes. All reads and writes go to the local database on the device, so the app does not need a connection to work. When you use the [Sync Engine](https://rxdb.info/replication.html.md), the changes that were made offline are replicated as soon as the device is online again. Read more about this in the [offline-first](https://rxdb.info/offline-first.html.md) guide.

## Follow Up

- Learn the basics of RxDB with the [Quickstart Tutorial](https://rxdb.info/quickstart.html.md).
- Run the [RxDB Tauri example](https://github.com/pubkey/rxdb/tree/master/examples/tauri) and read its source code.
- Read all options of the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md).
- Building with web technology on other platforms: see the [Electron database](https://rxdb.info/electron-database.html.md) and the [Capacitor database](https://rxdb.info/capacitor-database.html.md) guides.
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐.
