---
title: RxDB SQLite RxStorage for Hybrid Apps
slug: rx-storage-sqlite.html
description: The SQLite RxStorage stores RxDB data in SQLite on Node.js, Electron, React Native, and Capacitor. See the setup, the adapters, and the performance.
image: /headers/rx-storage-sqlite.jpg
---

import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_NODE, PERFORMANCE_DATA_SQLITE_CORE_VS_PREMIUM, PERFORMANCE_METRICS } from '@site/src/components/performance-data';

import {Steps} from '@site/src/components/steps';
import {Tabs} from '@site/src/components/tabs';
import {Faq, FaqItem} from '@site/src/components/faq';

# SQLite RxStorage

The **SQLite RxStorage** is an [RxStorage](./rx-storage.md) that stores the data of [RxDB](https://rxdb.info/) in a [SQLite](https://www.sqlite.org/index.html) database. It is made to work with **Node.js**, [Electron](./electron-database.md), [React Native](./react-native-database.md) and [Capacitor](./capacitor-database.md) or SQLite via webassembly in the browser. It can be used with different so called `sqliteBasics` adapters to account for the differences in the various SQLite bundles and libraries that exist.

SQLite fits RxDB because most platforms already ship with it. Android and iOS have a built-in SQLite engine and Node.js has the `node:sqlite` module, so you do not have to bundle another database engine into your app. On top of SQLite, RxDB adds what you need for interactive, [offline-capable](./offline-first.md) apps: [realtime queries](./rx-query.md#observe), [conflict handling](./transactions-conflicts-revisions.md), [data encryption](./encryption.md), [schema management](./rx-schema.md), and [replication](./replication.md) with your backend.

## Performance comparison with other storages

The SQLite storage is a bit slower compared to other Node.js based storages like the [Filesystem Storage](./rx-storage-filesystem-node.md) because wrapping SQLite has a bit of overhead and sending data from the JavaScript process to SQLite and backwards increases the latency. However for most hybrid apps the SQLite storage is the best option because it can leverage the SQLite version that comes already installed on the smartphone's OS (iOS and android). Also for desktop Electron apps it can be a viable solution because it is easy to ship SQLite together inside of the Electron bundle.

<PerformanceChart title="Node/Native Storages" data={PERFORMANCE_DATA_NODE} metrics={PERFORMANCE_METRICS} />

### Core Version vs Premium Version

The core version has no indexes and fetches the whole table to run a query or a write, so it gets slower the more documents a collection holds. The [RxDB Premium <PremiumIcon />](/premium/) version uses indexes and runs the queries in SQLite. The following measurement runs `runPerformanceTests()` of the RxDB repository against both storages on the same machine with `node:sqlite` (Node.js 22.23.5, 4 vCPUs, 40 runs, mean of two executions, December 17, 2026, 4 collections with 3000 documents each).

<PerformanceChart title="SQLite Core vs SQLite Premium" data={PERFORMANCE_DATA_SQLITE_CORE_VS_PREMIUM} metrics={PERFORMANCE_METRICS} />

| Operation | Core (ms) | Premium (ms) | Premium is faster by |
| --- | --- | --- | --- |
| Time to first insert | 12.33 | 2.74 | 4.5x |
| Insert 500 docs (bulk) | 8.29 | 5.2 | 1.6x |
| Find 3000 docs by ID (bulk) | 36.83 | 15.71 | 2.3x |
| Insert 50 docs (serial) | 644.79 | 4.98 | 129.5x |
| Find 50 docs by ID (serial) | 481.4 | 1.81 | 266x |
| Find 3000 docs by query | 16.48 | 11.54 | 1.4x |
| Find 3000 docs by query (parallel) | 47.25 | 12.39 | 3.8x |
| Count 3000 docs (4x) | 44.04 | 2.04 | 21.6x |

Both storages ran on the same `node:sqlite` module, so the differences come from the storage implementation and not from the SQLite engine. Other runtimes and devices have other absolute numbers.

## Using the SQLite RxStorage

There are two versions of the SQLite storage available for RxDB:

- The **core version** which comes directly shipped with RxDB Core as `getRxStorageSQLite()`. It contains an SQLite storage that works on devices that support SQLite, like React Native or Electron. It passes the full RxDB storage test-suite. It is not using indexes and fetches the whole storage state to run queries in memory. [Attachments](./rx-attachment.md) are supported and stored as base64 strings. See [Storage per Runtime](./storage-per-runtime.md) for what is free and what is premium on each runtime.

- The **[RxDB Premium <PremiumIcon />](/premium/) version** which contains the full production-ready SQLite storage. It contains a full load of performance optimizations and full query support. To use the SQLite storage you have to import `getRxStoragePremiumSQLite` from the [RxDB Premium <PremiumIcon />](/premium/) package and then add the correct `sqliteBasics` adapter depending on which sqlite module you want to use. This can then be used as storage when creating the [RxDatabase](./rx-database.md). In the following you can see some examples for some of the most common SQLite packages.

<Tabs>

## Core Version
```ts
// Import the core SQLite Storage
import {
    getRxStorageSQLite,
    getSQLiteBasicsNodeNative
} from 'rxdb/plugins/storage-sqlite';

// Create a Storage for it, here we use the nodejs-native SQLite module
// other SQLite modules can be used with a different sqliteBasics adapter
import { DatabaseSync } from 'node:sqlite';
const storage = getRxStorageSQLite({
    sqliteBasics: getSQLiteBasicsNodeNative(DatabaseSync)
});

// Create a Database with the Storage
const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: storage
});
```

The function was named `getRxStorageSQLiteTrial()` before. That name is deprecated, still exported and returns the same storage. The premium function `getRxStoragePremiumSQLite()` exists and is faster. The production storage of the [RxDB Premium <PremiumIcon />](/premium/) package is named `getRxStoragePremiumSQLite()`. The older name `getRxStorageSQLite()` of that package is deprecated as well.

## RxDB Premium <PremiumIcon />

```ts
// Import the SQLite Storage from the premium plugins.
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsNodeNative
} from 'rxdb-premium/plugins/storage-sqlite';

// Create a Storage for it, here we use the nodejs-native SQLite module
// other SQLite modules can be used with a different sqliteBasics adapter
import { DatabaseSync } from 'node:sqlite';
const storage = getRxStoragePremiumSQLite({
    sqliteBasics: getSQLiteBasicsNodeNative(DatabaseSync)
});

// Create a Database with the Storage
const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: storage
});
```

</Tabs>

In the following, all examples are shown with the premium SQLite storage. Still they work the same with the core version, imported as `getRxStorageSQLite` from `rxdb/plugins/storage-sqlite`.

## SQLiteBasics

Different SQLite libraries have different APIs to create and access the SQLite database. Therefore the library must be massaged to work with the RxDB SQlite storage. This is done in a so-called `SQLiteBasics` interface. RxDB directly ships with a wide range of these for various SQLite libraries that are commonly used. Also creating your own one is pretty simple, check the source code of the existing ones for that.

For example for the `sqlite3` npm library we have the `getSQLiteBasicsNode()` implementation. For `node:sqlite` we have the `getSQLiteBasicsNodeNative()` implementation and so on..

## Using the SQLite RxStorage with different SQLite libraries

### Usage with the **sqlite3 npm package**

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsNode
} from 'rxdb-premium/plugins/storage-sqlite';

/**
 * In Node.js, we use the SQLite database
 * from the 'sqlite' npm module.
 * @link https://www.npmjs.com/package/sqlite3
 */
import sqlite3 from 'sqlite3';

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStoragePremiumSQLite({
        /**
         * Different runtimes have different interfaces to SQLite.
         * For example in node.js we have a callback API,
         * while in capacitor sqlite we have Promises.
         * So we need a helper object that is capable of doing the basic
         * sqlite operations.
         */
        sqliteBasics: getSQLiteBasicsNode(sqlite3)
    })
});
```

### Usage with the **node:sqlite** package

With Node.js version 22 and newer, you can use the "native" [sqlite module](https://nodejs.org/api/sqlite.html) that comes shipped with Node.js.

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsNodeNative
} from 'rxdb-premium/plugins/storage-sqlite';
import { DatabaseSync } from 'node:sqlite';
const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsNodeNative(DatabaseSync)
    })
});
```

### Usage with Webassembly in the Browser

In the browser you can use the [wa-sqlite](https://github.com/rhashimoto/wa-sqlite) package to run SQLite in Webassembly. The wa-sqlite module also allows using persistence with IndexedDB or OPFS. Notice that in general SQLite via Webassembly is slower compared to other storages like [IndexedDB](./rx-storage-indexeddb.md) or [OPFS](./rx-storage-opfs.md) because sending data from the main thread to wasm and backwards is slow in the browser. Have a look at the [performance comparison](./rx-storage-performance.md) and at the article [RxDB vs. SQLite-Wasm vs. PGlite](./articles/rxdb-vs-sqlite-wasm-vs-pglite.md) for how RxDB on SQLite differs from using a WASM SQL engine directly.

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsWasm
} from 'rxdb-premium/plugins/storage-sqlite';

/**
 * In the Browser, we use the SQLite database
 * from the 'wa-sqlite' npm module. This contains the SQLite library
 * compiled to Webassembly
 * @link https://www.npmjs.com/package/wa-sqlite
 */
import SQLiteESMFactory from 'wa-sqlite/dist/wa-sqlite-async.mjs';
import * as SQLite from 'wa-sqlite';
const sqliteModule = await SQLiteESMFactory();
const sqlite3 = SQLite.Factory(sqliteModule);

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsWasm(sqlite3)
    })
});
```

### Usage with **React Native**

<Steps>

#### 1. Install the package
Install the [react-native-nitro-sqlite npm module](https://www.npmjs.com/package/react-native-nitro-sqlite) and its `react-native-nitro-modules` peer dependency. It replaces the deprecated `react-native-quick-sqlite` and works with the same `getSQLiteBasicsQuickSQLite()` helper.

#### 2. Create the Database
Import `getSQLiteBasicsQuickSQLite` from the SQLite plugin and use it to create a [RxDatabase](./rx-database.md):

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsQuickSQLite
} from 'rxdb-premium/plugins/storage-sqlite';
import { open } from 'react-native-nitro-sqlite';

// create database
const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    // Set multiInstance to false for React Native
    multiInstance: false,
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsQuickSQLite(open)
    })
});
```

If `react-native-nitro-sqlite` does not work for you, as alternative you can use the [react-native-sqlite-2](https://www.npmjs.com/package/react-native-sqlite-2) library instead:

```ts
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsWebSQL
} from 'rxdb-premium/plugins/storage-sqlite';
import SQLite from 'react-native-sqlite-2';
const storage = getRxStoragePremiumSQLite({
  sqliteBasics: getSQLiteBasicsWebSQL(SQLite.openDatabase)
});
```

</Steps>

### Usage with **Expo SQLite**

:::info
For Expo apps, the **[Expo Filesystem RxStorage](./rx-storage-filesystem-expo.md)** exists and has significantly better performance compared to SQLite.
:::

Notice that [expo-sqlite](https://www.npmjs.com/package/expo-sqlite) cannot be used on android (but it works on iOS) if you use an Expo SDK version older than 50. Please update to version 50 or newer to use it.

In the latest expo SDK version, use the `getSQLiteBasicsExpoSQLiteAsync()` method:

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb-premium/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    multiInstance: false,
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(SQLite.openDatabaseAsync)
    })
});
```

In older Expo SDK versions, you might have to use the non-async API:

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsExpoSQLite
} from 'rxdb-premium/plugins/storage-sqlite';
import { openDatabase } from 'expo-sqlite';

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    multiInstance: false,
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsExpoSQLite(openDatabase)
    })
});
```

### Usage with **SQLite Capacitor**

<Steps>

#### 1. Install the sqlite capacitor npm module
Install the [sqlite capacitor npm module](https://github.com/capacitor-community/sqlite)

#### 2. Add the iOS database location
Add the iOS database location to your capacitor config

```json
{
    "plugins": {
        "CapacitorSQLite": {
            "iosDatabaseLocation": "Library/CapacitorDatabase"
        }
    }
}
```

#### 3. Get the capacitor sqlite wrapper
Use the function `getSQLiteBasicsCapacitor` to get the capacitor sqlite wrapper.

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsCapacitor
} from 'rxdb-premium/plugins/storage-sqlite';

/**
 * Import SQLite from the capacitor plugin.
 */
import {
    CapacitorSQLite,
    SQLiteConnection
} from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';

const sqlite = new SQLiteConnection(CapacitorSQLite);

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStoragePremiumSQLite({
        /**
         * Different runtimes have different interfaces to SQLite.
         * For example in node.js we have a callback API,
         * while in capacitor sqlite we have Promises.
         * So we need a helper object that is capable of doing the basic
         * sqlite operations.
         */
        sqliteBasics: getSQLiteBasicsCapacitor(sqlite, Capacitor)
    })
});
```

</Steps>

### Usage with Tauri SQLite

<Steps>

#### 1. Add the Tauri SQL plugin
Add the [Tauri SQL plugin](https://tauri.app/plugin/sql/#setup) to your Tauri project. The [Tauri database guide](./tauri-database.md) explains the full setup, including the required permissions.

#### 2. Add sqlite as your database engine
Make sure to add `sqlite` as your database engine by running `cargo add tauri-plugin-sql --features sqlite` inside `src-tauri`.

#### 3. Use the Tauri SQLite wrapper
Use the `getSQLiteBasicsTauri` function to get the Tauri SQLite wrapper.

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsTauri
} from 'rxdb-premium/plugins/storage-sqlite';
import sqlite3 from '@tauri-apps/plugin-sql';

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsTauri(sqlite3)
    })
});
```

</Steps>

## Database Connection

If you need to access the database connection for any reason you can use `getDatabaseConnection` to do so:

```ts
import { getDatabaseConnection } from 'rxdb-premium/plugins/storage-sqlite'
```

It has the following signature:

```ts
getDatabaseConnection(
    sqliteBasics: SQLiteBasics<any>,
    databaseName: string
): Promise<SQLiteDatabaseClass>;
```

## Query Operators

The premium SQLite storage translates the [Mango query](./rx-query.md) selector into a SQL `WHERE` clause, so that SQLite can use the indexes and only returns the matching rows. Not every operator has a SQL translation. The operators without one are run in memory with the same query matcher that the other storages use, so the results are the same on all storages.

**Translated to SQL:**
- `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`
- `$in`, `$nin`
- `$exists`
- `$and`, `$or`, `$nor`
- `$size`
- `$type` with the types `string`, `number`, `boolean`, `bool`, `null`, `object` and `array`
- `$mod` with integer arguments, on fields with a `number` or `integer` schema
- `$elemMatch` on arrays of objects and on arrays of scalar values, for example `{ tags: { $elemMatch: { $eq: 'rxdb' } } }`
- `$not` as a field operator, when its inner operator is one of the above

On array fields like `tags`, the comparison operators match when at least one item of the array matches, so `{ tags: 'rxdb' }` returns all todos that have the tag `rxdb`. SQLite iterates the array items with [`json_each()`](https://www.sqlite.org/json1.html#jeach).

**Run in memory:**
- `$regex` (with or without `$options`)
- `$type` with other types like `int`, `long` or numeric type codes
- `$mod` with non-integer arguments or on fields without a number schema
- `$elemMatch` on arrays of arrays, or with an operator directly on the items of an array of objects
- Comparisons on paths through an array, for example `{ 'subtasks.0': 'todo3' }`
- `$not` with an inner operator that is run in memory, for example `{ name: { $not: { $regex: '^a' } } }`

When a selector contains an operator that is run in memory, only that part of the selector is left out of the SQL query. All other top-level parts and all parts inside of `$and` still run in SQL. SQLite returns the pre-filtered rows in batches of `50` and RxDB checks each row with the query matcher. Inside of `$or`, `$nor` and `$not` a part cannot be left out on its own, because that would change the result. So when one branch of an `$or` contains an operator that is run in memory, the whole `$or` is run in memory.

```ts
// SQL filters by priority, the $regex is checked in memory on the remaining rows.
const result = await myDatabase.todos.find({
    selector: {
        priority: { $gt: 5 },
        name: { $regex: '^Learn' }
    }
}).exec();
```

Keep in mind that a query with an operator that is run in memory has to read and parse each pre-filtered row. On big collections, combine it with an indexed field like in the example above, so that SQLite returns as few rows as possible. A search field that runs a `$regex` query on each keystroke without any other filter reads the whole table each time.

Also notice that `count()` cannot run in SQL when the selector contains an operator that is run in memory. The storage then counts the rows in memory and reports a slow count, which throws the error [`QU14`](./errors.md#QU14) unless you set [`allowSlowCount`](./rx-query.md#allowslowcount) when creating the database.

The core version of the SQLite storage does not translate any operator to SQL. It always fetches all documents and runs the query in memory.

## Known Problems of SQLite in JavaScript apps

- Some JavaScript runtimes do not contain a `Buffer` API which is used by SQLite to store binary attachments data as `BLOB`. You can set `storeAttachmentsAsBase64String: true` if you want to store the attachments data as base64 string instead. This increases the database size but makes it work even without having a `Buffer`.

- The SQlite RxStorage works on SQLite libraries that use SQLite in version `3.38.0 (2022-02-22)` or newer, because it uses the [SQLite JSON](https://www.sqlite.org/json1.html) methods like `JSON_EXTRACT`. If you get an error like `[Error: no such function: JSON_EXTRACT (code 1 SQLITE_ERROR[1])`, you might have a too old version of SQLite.

- To debug all SQL operations, you can pass a log function to `getRxStoragePremiumSQLite()` like this. This does not work with the core version:
```ts
const storage = getRxStoragePremiumSQLite({
    sqliteBasics: getSQLiteBasicsCapacitor(sqlite, Capacitor),
    // pass log function
    log: console.log.bind(console)
});
```

- By default, all tables will be created with the `WITHOUT ROWID` flag. Some tools like drizzle do not support tables with that option. You can disable it by setting `withoutRowId: false` when calling `getRxStoragePremiumSQLite()`:

```ts
const storage = getRxStoragePremiumSQLite({
    sqliteBasics: getSQLiteBasicsCapacitor(sqlite, Capacitor),
    withoutRowId: false
});
```

## FAQ

<Faq>
<FaqItem question="Does SQLite natively support querying and parsing JSON objects?">

Yes, starting natively from version `3.38.0`, SQLite includes comprehensive built-in core JSON functions like `JSON_EXTRACT`. The **[RxDB SQLite Storage](./rx-storage.md)** engine utilizes these exact JSON extension methods to seamlessly run complex NoSQL document queries, indexes, and sorting operations directly within the SQLite runtime, bridging the gap between flat tabular paradigms and rich document store flexibility.

</FaqItem>
<FaqItem question="Which query operators does the RxDB SQLite storage run in SQL?">

The premium **[SQLite RxStorage](#query-operators)** translates `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in`, `$nin`, `$exists`, `$and`, `$or`, `$nor`, `$size`, `$elemMatch`, the field-level `$not` and the common cases of `$type` and `$mod` to SQL. `$regex` is checked in memory on the rows that the translated part of the query returns. The results are the same as on all other storages.

</FaqItem>
<FaqItem question="How can you save and export a SQLite database from a local environment?">

You can save and export an active SQLite database by closing the connection and copying its physical `.sqlite` storage file traversing the underlying OS filesystem. If you are operating within a strict sandboxed web environment using WebAssembly, you must extract the SQLite file via exactly matching the `wa-sqlite` export streams, or rely on **[RxDB](./rx-database.md)** JSON export plugins to seamlessly migrate data out of local constraints into raw JSON streams regardless of the active SQLite engine.

</FaqItem>
</Faq>

## Related
- [React Native Databases](./react-native-database.md)
