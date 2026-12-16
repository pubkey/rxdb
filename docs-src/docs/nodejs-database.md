---
title: RxDB - The Real-Time Database for Node.js
slug: nodejs-database.html
description: Discover how RxDB brings flexible, reactive NoSQL to Node.js. Scale effortlessly, persist data, and power your server-side apps with ease.
image: /headers/nodejs-database.jpg
---

import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_NODE, PERFORMANCE_METRICS } from '@site/src/components/performance-data';
import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Node.js Database

[RxDB](https://rxdb.info) is a fast, reactive realtime NoSQL **database** made for **JavaScript** applications like Websites, [hybrid Apps](./articles/mobile-database.md), [Electron-Apps](./electron-database.md), [Progressive Web Apps](./articles/progressive-web-app-database.md) and **Node.js**. While RxDB was initially created to be used with UI applications, it has been matured and optimized to make it useful for pure server-side use cases. It can be used as embedded, [local database](./articles/local-database.md) inside of the Node.js JavaScript process, or it can be used similar to a database server that Node.js can connect to. The [RxStorage](./rx-storage.md) layer makes it possible to switch out the underlying storage engine which makes RxDB a very flexible database that can be optimized for many scenarios.

<CenteredImage src="./files/icons/nodejs.svg" alt="Node.js" width={70} height={77} />

## Persistent Database

The page [Storage per Runtime](./storage-per-runtime.md) lists what is free and what is premium on Node.js and the other runtimes.

To get a "normal" database connection where the data is persisted to a file system, the RxDB real time database provides multiple [storage implementations](./rx-storage.md) that work in Node.js.

The [FoundationDB](./rx-storage-foundationdb.md) storage connects to a [FoundationDB](https://github.com/apple/foundationdb) cluster which itself is just a distributed key-value engine. RxDB adds the NoSQL query-engine, indexes and other features on top of it.
It scales horizontally because you can always add more servers to the FoundationDB cluster to increase the capacity.
Setting up a RxDB database is pretty simple. You import the FoundationDB RxStorage and tell RxDB to use that when calling `createRxDatabase`:

```typescript
import { createRxDatabase } from 'rxdb';
import { getRxStorageFoundationDB } from 'rxdb/plugins/storage-foundationdb';

const db = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStorageFoundationDB({
        apiVersion: 620,
        clusterFile: '/path/to/fdb.cluster'
    })
});

// add a collection
await db.addCollections({
    users: {
        schema: mySchema
    }
});

// run a query
const result = await db.users.find({
    selector: {
        name: 'foobar'
    }
}).exec();

```

Another alternative storage is the [SQLite RxStorage](./rx-storage-sqlite.md) that stores the data inside of a SQLite file-based database. The SQLite storage is faster than FoundationDB and does not require to set up a cluster or anything because SQLite directly stores and reads the data inside of the filesystem. The downside of that is that it only scales vertically.

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStoragePremiumSQLite,
    getSQLiteBasicsNode
} from 'rxdb-premium/plugins/storage-sqlite';
import sqlite3 from 'sqlite3';
const myRxDatabase = await createRxDatabase({
    name: 'path/to/database/file/foobar.db',
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsNode(sqlite3)
    })
});
```

Because the SQLite RxStorage is not free and you might not want to set up a FoundationDB cluster, there is also the [SQLite trial storage](./rx-storage-sqlite.md) which ships with RxDB Core. It uses the `node:sqlite` module that is built into Node.js. The trial storage is limited to 500 non-deleted documents and 500 operations per collection instance, and it does not use indexes, so it works for prototypes but is not made for production. See [Storage per Runtime](./storage-per-runtime.md) for what is free and what is premium on Node.js and the other runtimes.

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLite,
    getSQLiteBasicsNodeNative
} from 'rxdb/plugins/storage-sqlite';
import { DatabaseSync } from 'node:sqlite';
const myRxDatabase = await createRxDatabase({
    name: 'path/to/database/file/foobar.db',
    storage: getRxStorageSQLite({
        sqliteBasics: getSQLiteBasicsNodeNative(DatabaseSync)
    })
});
```

Here is a performance comparison chart of the different storages (lower is better):

<PerformanceChart title="Node/Native Storages" data={PERFORMANCE_DATA_NODE} metrics={PERFORMANCE_METRICS} />

## Free Persistence for Small Data

Node.js has a built-in `localStorage` that is persisted to a file. You enable it with two flags and pass it to the [LocalStorage RxStorage](./rx-storage-localstorage.md). The flags `--experimental-webstorage` and `--localstorage-file` exist in Node.js `22` and are described in the [Node.js CLI documentation](https://nodejs.org/docs/latest-v22.x/api/cli.html#--experimental-webstorage).

```bash
node --experimental-webstorage --localstorage-file=./rxdb-data.db app.mjs
```

```ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStorageLocalstorage({
        localStorage: globalThis.localStorage
    })
});
```

This storage is free, has no document limit, and keeps the data after a restart. It is also limited in size. In a test on Node.js `22.23.5`, `6,000` documents with a `200` character string field were stored and found again after a restart. The next write failed with a `QuotaExceededError`, and the file on disk had a size of `13 MB`. For more data use the [SQLite RxStorage](./rx-storage-sqlite.md) of [RxDB Premium <PremiumIcon />](/premium/) or one of the storages that connect to a database server.

## RxDB as Node.js In-Memory Database

One of the easiest way to use RxDB in Node.js is to use the [Memory RxStorage](./rx-storage-memory.md). As the name implies, it stores the data directly **in-memory** of the Node.js JavaScript process. This makes it really fast to read and write data but of course the data is not persisted and will be lost when the nodejs process exits. Often the in-memory option is used when RxDB is used in unit tests because it automatically cleans up everything afterwards.

```ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

const db = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStorageMemory()
});
```

Also notice that the [default memory limit](https://medium.com/geekculture/node-js-default-memory-settings-3c0fe8a9ba1) of Node.js is 4gb (might change of newer versions) so for bigger datasets you might want to increase the limit with the `max-old-space-size` flag:

```bash
# increase the Node.js memory limit to 8GB
node --max-old-space-size=8192 index.js
```

## Hybrid In-memory-persistence-synced storage

If you want to have the performance of an **in-memory database** but require persistency of the data, you can use the [memory-mapped storage](./rx-storage-memory-mapped.md). On database creation it will load all data into the memory and on writes it will first write the data into memory and later also write it to the persistent storage in the background. In the following example the FoundationDB storage is used, but any other RxStorage can be used as persistence layer.

```typescript
import { createRxDatabase } from 'rxdb';
import { getRxStorageFoundationDB } from 'rxdb/plugins/storage-foundationdb';
import { getMemoryMappedRxStorage } from 'rxdb-premium/plugins/storage-memory-mapped';

const db = await createRxDatabase({
    name: 'exampledb',
    storage: getMemoryMappedRxStorage({
        storage: getRxStorageFoundationDB({
            apiVersion: 620,
            clusterFile: '/path/to/fdb.cluster'
        })
    })
});
```

While this approach gives you a database with great performance and persistent, it has two major downsides:
- The database size is limited to the memory size
- Writes can be lost when the Node.js process exists between a write to the memory state and the background persisting.

## Share database between microservices with RxDB

Using a local, embedded database in Node.js works great until you have to share the data with another Node.js process or another server at all.
To share the database state with other instances, RxDB provides two different methods. One is [replication](./replication.md) and the other is the [remote RxStorage](./rx-storage-remote.md).
The replication copies over the whole database set to other instances live-replicates all ongoing writes. This has the benefit of scaling better because each of your microservice will run queries on its own copy of the dataset.
Sometimes however you might not want to store the full dataset on each microservice. Then it is better to use the remote RxStorage and connect it to the "main" database. The remote storage will run all operations the main database and return the result to the calling database.

## FAQ

<Faq>
<FaqItem question="What is the best database to use with Node.js?">

You must choose a database based on your project requirements. For simple server-side document storage you use MongoDB or CouchDB. For relational data you use PostgreSQL or MySQL. If you need realtime synchronization between your Node.js backend and client applications you use RxDB. RxDB provides local-first offline support and seamless data replication. You can combine RxDB with storage plugins like SQLite or FoundationDB to achieve high performance.

</FaqItem>
<FaqItem question="Is LocalStorage available as an API in Node.js server environments?">

No, the `LocalStorage` API is strictly a browser-exclusive `window` object feature and does *not* exist in native Node.js V8 execution environments. Attempting to mount the `getRxStorageLocalstorage` plugin inside a pure Node server will immediately trigger `ReferenceError: localStorage is not defined`. To achieve persistent local storage within Node.js architecture blocks, you must implement explicitly file-driven adapters like the **[Filesystem Node Storage](./rx-storage-filesystem-node.md)** or the **[SQLite Storage](./rx-storage-sqlite.md)**.

</FaqItem>
</Faq>

## Follow up on RxDB+Node.js

- Check out the [RxDB Nodejs example](https://github.com/pubkey/rxdb/tree/master/examples/node).
- If you haven't done yet, you should start learning about RxDB with the [Quickstart Tutorial](./quickstart.md).
- I created [a list of embedded JavaSCript databases](./alternatives.md) that you will help you to pick a database if you do not want to use RxDB.
- Check out the [MongoDB RxStorage](./rx-storage-mongodb.md) that uses MongoDB for the database connection from your Node.js application and runs the RxDB real time database on top of it.
