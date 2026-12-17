# React Native Database - Options Compared, Sync with Any Backend

> Compare React Native database options like AsyncStorage, MMKV, SQLite, WatermelonDB, Realm, and RxDB. Learn which one fits your app and how to add sync.

import {Steps} from '@site/src/components/steps';
import {Tabs} from '@site/src/components/tabs';
import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';
import {Faq, FaqItem} from '@site/src/components/faq';

# React Native Database

When you look for a **React Native database**, you usually want three things:
1. **Persistence**: Store data locally on the device so that the app works **[offline](https://rxdb.info/offline-first.html.md)**.
2. **Reactivity**: Automatically update the UI when data changes.
3. **Sync**: Replicate data with a backend server in realtime.

React Native does not ship a database. You have to pick a library, and the right one depends on what you store. This page compares the common options with their documented limits, and shows how [RxDB](https://rxdb.info/), a [local-first](https://rxdb.info/articles/local-first-future.html.md) NoSQL database, covers all three requirements. For Expo projects there is a separate [Expo database guide](https://rxdb.info/articles/expo-database.html.md). The simpler storage options are covered in [React Native storage](https://rxdb.info/articles/react-native-storage.html.md), and the full app setup in [how to build an offline-first React Native app](https://rxdb.info/articles/offline-first-react-native-app.html.md).

## Which Database for Which Job

There is no single best database for React Native. Use this table to find the right category first.

| Your data | Good fit | Why |
|:--- |:--- |:--- |
| Settings, flags, a login token | **MMKV** or **AsyncStorage** | Key-value access is enough. Use a secure store for secrets. |
| Relational data that stays on the device | **SQLite** (`expo-sqlite`, `op-sqlite`) | SQL queries and transactions, no sync included. |
| Documents that must sync with a backend and work offline | **RxDB** | Local queries, observable results, and replication with any backend. |
| An existing Postgres or MongoDB backend with a managed sync service | **PowerSync** | Hosted sync service for a fixed list of backends. |
| An app that is online most of the time | **Firestore** or **Supabase** SDK | The cloud is the source of truth, offline support is a cache. |

## Quick Start

The following example creates a database, adds a collection, and subscribes to a query. It uses the trial version of the SQLite storage, which ships with the open-source RxDB core, together with `expo-sqlite`.

```bash
npx expo install expo-sqlite
npm install rxdb rxjs
```

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLiteTrial,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const db = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageSQLiteTrial({
        sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(SQLite.openDatabaseAsync)
    }),
    multiInstance: false
});

await db.addCollections({
    todos: {
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean' }
            },
            required: ['id', 'name', 'done']
        }
    }
});

// the subscription emits again each time the query result changes
db.todos.find({ selector: { done: false } }).$.subscribe(todos => {
    console.log('open todos: ' + todos.length);
});

await db.todos.insert({ id: 'todo-1', name: 'Learn RxDB', done: false });
// > open todos: 1
```

## The Storage Layer

RxDB does not write to disk itself. It uses a swappable [RxStorage](https://rxdb.info/rx-storage.html.md), so you pick the storage that fits your runtime. In React Native there are three options.

| RxStorage | Tier | Use it for |
|:--- |:--- |:--- |
| **[SQLite Trial](https://rxdb.info/rx-storage-sqlite.html.md#trial-version)** | Free, part of the RxDB core | Evaluation and prototypes. It is limited to `500` non-deleted documents and `500` operations per collection instance and runs queries in memory. |
| **[SQLite](https://rxdb.info/rx-storage-sqlite.html.md)** |  [Premium](/premium/) | Production apps. Uses SQLite indexes and translates queries to SQL. |
| **[Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html.md)** |  [Premium](/premium/) | Production apps that need the highest read and write speed. |

Notice that the trial storage is not made for production. A production React Native app needs one of the two [Premium](/premium/) storages. See [Storage per Runtime](https://rxdb.info/storage-per-runtime.html.md) for what is free and what is premium on each runtime.

###  Expo Filesystem (Highest Performance)

The **[Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md)** stores the documents in plain files through `expo-file-system` and runs the indexes and the query engine in JavaScript. There is no SQL string to build and no row to map back into an object.

In the RxDB storage performance test (`3,000` documents, 4 collections), it inserted `500` documents in **13.8 ms** compared to **116.8 ms** with the SQLite storage on `expo-sqlite`, and ran the query test in **191.9 ms** compared to **333.8 ms** (lower is better). You can find all measurements on the [storage page](https://rxdb.info/rx-storage-filesystem-expo.html.md#performance-of-expo-filesystem-vs-sqlite). It also works in a bare React Native project after you install the Expo modules.

### SQLite

The **[SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md)** runs on top of the SQLite library of your choice and gives you a **[NoSQL JSON document API](https://rxdb.info/rx-database.html.md)** instead of SQL strings. Depending on your environment, different SQLite adapters are recommended:

### React Native CLI

For bare React Native projects, use `react-native-nitro-sqlite`, the successor of the deprecated `react-native-quick-sqlite`. It uses JSI (JavaScript Interface) to call the native C++ code directly, without the old React Native bridge. It requires React Native `0.75` or newer.

**Installation**:
```bash
npm install rxdb rxjs react-native-nitro-sqlite react-native-nitro-modules
```

**Configuration**:
```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLite,
    getSQLiteBasicsQuickSQLite
} from 'rxdb-premium/plugins/storage-sqlite';
import { open } from 'react-native-nitro-sqlite';

const db = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageSQLite({
        sqliteBasics: getSQLiteBasicsQuickSQLite(open)
    }),
    multiInstance: false,
    ignoreDuplicate: true
});
```

### Expo

When you use Expo, use the official `expo-sqlite` module. It is included in Expo Go, so you do not need a development build.

**Installation**:
```bash
npx expo install expo-sqlite
npm install rxdb rxjs
```

**Configuration**:
```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLite,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb-premium/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const db = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageSQLite({
        sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(SQLite.openDatabaseAsync)
    }),
    multiInstance: false,
    ignoreDuplicate: true
});
```

## React Integration

RxDB comes with React hooks that fetch data and subscribe to changes.

### 1. Provide the Database
Wrap your application with the `RxDatabaseProvider`.

```tsx
import { RxDatabaseProvider } from 'rxdb/plugins/react';

export default function App() {
  // ... create db instance
  return (
    <RxDatabaseProvider database={db}>
       <MyComponent />
    </RxDatabaseProvider>
  );
}
```

### 2. Observe Data
Use the `useLiveRxQuery` hook to fetch data. The component will **automatically re-render** whenever the data in the database changes. You do not have to manage subscriptions or event listeners manually.

```tsx
import type { MangoQuery } from 'rxdb';
import { useLiveRxQuery } from 'rxdb/plugins/react';

const query: MangoQuery = {
  selector: {
    done: { $eq: false }
  },
  sort: [{ dueAt: 'asc' }]
};

function TodoList() {
  // This hook automatically updates 'todos' whenever the query result changes
  const { results: todos } = useLiveRxQuery({ collection: 'todos', query });

  return (
    <FlatList
      data={todos}
      renderItem={({ item }) => <Text>{item.name}</Text>}
      keyExtractor={item => item.id}
    />
  );
}
```

### 3. Signals (Performance Mode)
For applications with frequent data updates, re-rendering the entire React component might be too slow.
RxDB supports **Signals** (via `@preact/signals-react` or similar) so that only the parts of the UI that depend on the changed value are updated.

```tsx
// Set the reactivity factory when creating the database
import { createRxDatabase } from 'rxdb';
import {
    PreactSignalsRxReactivityFactory
} from 'rxdb/plugins/reactivity-preact-signals';

const db = await createRxDatabase({
    /* ... name and storage like above */
    reactivity: PreactSignalsRxReactivityFactory
});

// ... in your component
const signals = db.todos.find().$$; // Returns a Signal<Doc[]>
```

## Sync with Backend

A [local database](https://rxdb.info/articles/local-database.html.md) alone is useful. But most real-world apps also have to sync their data with a backend.
RxDB has a [replication](https://rxdb.info/replication.html.md) protocol that can sync with **any backend**.

It has dedicated plugins for popular backend solutions:
- **[Supabase / Postgres](https://rxdb.info/replication-supabase.html.md)**
- **[Firebase / Firestore](https://rxdb.info/replication-firestore.html.md)**
- **[MongoDB](https://rxdb.info/replication-mongodb.html.md)**
- **[GraphQL](https://rxdb.info/replication-graphql.html.md)**
- **[CouchDB](https://rxdb.info/replication-couchdb.html.md)**

For custom backends, you can implement the **[simple HTTP replication](https://rxdb.info/replication-http.html.md)** protocol.

### Example: Sync with Supabase
You start the replication once, and RxDB pulls the changes of the server, pushes the local writes, and handles the [conflict resolution](https://rxdb.info/transactions-conflicts-revisions.html.md).

```ts
import { replicateSupabase } from 'rxdb/plugins/replication-supabase';

const replicationState = replicateSupabase({
    replicationIdentifier: 'my-sync',
    collection: db.todos,
    client: supabase,
    tableName: 'todos',
    pull: {},
    push: {},
});
```

Because RxDB handles the sync layer, you can build your app as if it were a purely local application. All reads and writes happen against the local database, while the [SQLite sync](https://rxdb.info/articles/sqlite-sync.html.md) with your backend happens in the background. This is the essence of **Local-First** development.

## Comparison with Alternatives

In the following you can see how RxDB compares to the most common React Native storage and database solutions. Each of them has valid use cases. The trouble starts when you use a key-value store for document data or a cloud SDK for an offline-first app.

| Feature | **AsyncStorage** | **MMKV** | **SQLite** (Raw) | **WatermelonDB** | **Realm** | **Firestore** (SDK) | ![RxDB](../files/logo/logo.svg) **RxDB** |
|:--- |:--- |:--- |:--- |:--- |:--- |:--- |:--- |
| **Type** | Key-Value Store | Key-Value Store | Relational (SQL) | ORM on SQLite | Object Store | Cloud Document Store | **NoSQL Document Store** |
| **Reactivity** | ❌ None | ⚠️ Per-key listeners | ❌ Manual events | ✅ Observables | ✅ Local listeners | ✅ Real-time listeners | ✅ **Hooks / Signals / RxJS** |
| **Persistence** | ✅ File (Slow) | ✅ File (memory-mapped) | ✅ File | ✅ SQLite | ✅ Custom File | ⚠️ Cache | ✅ **SQLite / File** |
| **Sync** | ❌ Manual | ❌ Manual | ❌ Manual | ⚠️ Client protocol only | ❌ Shut down 2025 | ✅ Firebase only | ✅ **Any Backend** |
| **Query Engine** | ❌ None | ❌ None | ✅ SQL Strings | ✅ Query builder | ✅ Custom API | ✅ Limited | ✅ **Mango JSON Query** |
| **Schema** | ❌ None | ❌ None | ✅ SQL Schema | ✅ Schema + Models | ✅ Class Schema | ❌ Loose | ✅ **[JSON Schema](https://rxdb.info/rx-schema.html.md)** |
| **Migration** | ❌ Manual | ❌ Manual | ❌ Manual SQL | ✅ Migration API | ✅ Migration API | ❌ None | ✅ **[Migration strategies](https://rxdb.info/migration-schema.html.md)** |

For Expo apps, the [Expo database comparison](https://rxdb.info/articles/expo-database.html.md#expo-database-comparison) adds which of these libraries run in Expo Go and on Expo for web.

### Summary

All numbers and quotes in this section were checked on December 9, 2026.

- **AsyncStorage**: Good for simple key-value pairs like settings and flags. On Android its "total storage size is capped at 6 MB by default" and a single entry "cannot be larger than 2 MB" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)). Too slow and too limited for document data.
- **MMKV**: [react-native-mmkv](https://github.com/mrousavy/react-native-mmkv) is a fast, synchronous key-value store that uses JSI instead of the React Native bridge. It is a good AsyncStorage replacement for settings. But it is not a database: there are no queries, no indexes, and no sync.
- **SQLite**: A great foundation, but you write raw SQL and build the [reactivity](https://rxdb.info/reactivity.html.md) and the sync yourself. Common libraries are [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) and [op-sqlite](https://github.com/OP-Engineering/op-sqlite). RxDB uses SQLite as a [storage layer](https://rxdb.info/rx-storage-sqlite.html.md) instead.
- **WatermelonDB**: [WatermelonDB](https://watermelondb.dev/) is a reactive ORM on top of SQLite, built for large datasets with lazy loading, and it performs well at that job. For sync, its documentation says that it "is only a local database" and that "you need to bring your own backend" ([sync docs](https://watermelondb.dev/docs/Sync/Intro)). The latest release is `0.28` from April 7, 2025, and the last commit on the `master` branch is from August 11, 2025, . The [WatermelonDB repository](https://github.com/Nozbe/WatermelonDB) has `11,802` GitHub stars and [RxDB](https://github.com/pubkey/rxdb) has `23,449`. See the [WatermelonDB comparison](https://rxdb.info/articles/alternatives/watermelondb-alternative.html.md).
- **Realm**: A fast object store, but MongoDB deprecated the Atlas Device SDKs in September 2024, and "Device Sync has reached its end-of-life status" and was removed on September 30, 2025 ([deprecation notice](https://www.mongodb.com/docs/atlas/app-services/sync/device-sync-deprecation/)). The on-device database "continues to exist as an open source project", but without sync you should not start new projects on it. The last commit on the `main` branch of [realm-js](https://github.com/realm/realm-js) is from October 16, 2025, . The [Realm migration guide](https://rxdb.info/articles/realm-to-rxdb-migration.html.md) shows how to move to RxDB.
- **PowerSync**: [PowerSync](https://www.powersync.com/) pairs a local SQLite database with a sync service for Postgres and MongoDB, with MySQL and SQL Server in beta ([overview](https://docs.powersync.com/intro/powersync-overview)). It is a good fit when you have one of these backends and want a managed service. You query with SQL strings and you depend on the sync service. See the [PowerSync comparison](https://rxdb.info/articles/alternatives/powersync-alternative.html.md).
- **Firestore**: A hosted document database that is easy to start with. Its offline mode is a cache with a default size of `100 MB` on mobile, and "it's last write wins" on conflicts ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). RxDB can [replicate with Firestore](https://rxdb.info/replication-firestore.html.md) so that reads and writes stay local. See the [Firestore comparison](https://rxdb.info/articles/firestore-alternative.html.md).
- **RxDB**: A NoSQL document database with observable queries, a JSON schema, and replication with any backend. Its downside in React Native is that the production storages are part of the paid [Premium Plugins](/premium/).

Performance claims are cheap. You can find measured numbers for the different RxDB storages on the [RxStorage performance page](https://rxdb.info/rx-storage-performance.html.md), and it is recommended to run your own measurements with the access patterns of your app.

## When RxDB Is Not the Right Choice

- **You only store settings**: Use MMKV or AsyncStorage. A database is more than you need.
- **You need SQL**: When your data is strongly relational and you want joins and SQL transactions on the device, use SQLite directly or with an ORM.
- **Your app is online-only**: When the app has no offline requirement and the server renders the truth, a plain API client with a cache is simpler.
- **You have no budget for the storage**: The free trial storage is limited to `500` documents and `500` operations per collection instance. When a paid storage is not an option, pick a fully free library.

## FAQ

For small key-value data like settings, AsyncStorage or MMKV are enough. For relational data that stays on the device, use SQLite. When your app stores documents, has to work offline, and has to sync with a backend, **[RxDB](https://rxdb.info/rx-database.html.md)** fits because it combines local persistence with observable queries and [replication](https://rxdb.info/replication.html.md) to any backend.

Yes. The Expo documentation lists RxDB in its [local-first guide](https://docs.expo.dev/guides/local-first/) and states that "RxDB works with Expo using the SQLite storage adapter, which wraps `expo-sqlite`". For higher performance you can use the **[Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md)**. The [Expo database guide](https://rxdb.info/articles/expo-database.html.md) has the details.

The RxDB core, the React hooks, and all replication plugins are open source under the Apache 2.0 license. The storages that are made for production in React Native, the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) and the [Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md), are part of the paid [Premium Plugins](/premium/). The free trial storage is limited to `500` documents and `500` operations per collection instance and is made for evaluation.

No. AsyncStorage is an unencrypted key-value store without queries, indexes, or schemas. On Android its total storage size "is capped at 6 MB by default" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)), so storing your app's documents in it will bite back as soon as the dataset grows. Use it for settings and use a **[database](https://rxdb.info/rx-database.html.md)** for data.

MongoDB deprecated the Atlas Device SDKs in September 2024 and removed Device Sync on September 30, 2025, so new projects should not be started on it. **[RxDB](https://rxdb.info/rx-database.html.md)** is the closest replacement because it is also a local, reactive, object-like database, and its [Sync Engine](https://rxdb.info/replication.html.md) works with your own backend instead of a proprietary cloud. The **[Realm migration guide](https://rxdb.info/articles/realm-to-rxdb-migration.html.md)** describes the migration path.

Yes. The storages use libraries that are built for it: `react-native-nitro-sqlite` is a Nitro Module, and `expo-sqlite` and `expo-file-system` are Expo modules. This matters because React Native `0.82` is "the first React Native that runs entirely on the New Architecture" ([release post](https://reactnative.dev/blog/2025/10/08/react-native-0.82)).

Yes. The RxDB [replication protocol](https://rxdb.info/replication.html.md) is backend-agnostic and only requires you to expose pull and push handlers, for example over the [simple HTTP replication](https://rxdb.info/replication-http.html.md). There are also prebuilt plugins for [Supabase](https://rxdb.info/replication-supabase.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), and [CouchDB](https://rxdb.info/replication-couchdb.html.md).

---

**Ready to start?**
Check out the **[React Native Example Project](https://github.com/pubkey/rxdb/tree/master/examples/react-native)**, the **[Expo database guide](https://rxdb.info/articles/expo-database.html.md)**, or read the **[Quickstart Guide](https://rxdb.info/quickstart.html.md)**.
