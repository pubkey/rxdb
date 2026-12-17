# Expo Database - Local Storage Options and Offline Sync

> Compare the Expo database options like expo-sqlite, AsyncStorage, and RxDB. Learn what runs in Expo Go and how to add offline sync to an Expo app.

import {Faq, FaqItem} from '@site/src/components/faq';
import {Steps} from '@site/src/components/steps';
import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_EXPO, PERFORMANCE_METRICS } from '@site/src/components/performance-data';

# Expo Database - Local Storage Options and Offline Sync for Expo Apps

So you have an Expo app that has to store data on the device. Expo comes with several storage modules, and the right **Expo database** depends on what you store and on whether the data has to sync with a backend. This page explains the built-in options with their limits, shows what runs in Expo Go, and shows how [RxDB](https://rxdb.info/) adds queries, [reactivity](https://rxdb.info/reactivity.html.md), and [replication](https://rxdb.info/replication.html.md) on top of the Expo modules. For bare React Native projects, see the [React Native database guide](https://rxdb.info/react-native-database.html.md).

## The Storage Options That Expo Ships

The Expo guide for [storing data](https://docs.expo.dev/develop/user-interface/store-data/) lists four modules. All statements on this page were checked against the Expo documentation on December 9, 2026 (Expo SDK 58).

- **Expo SecureStore**: Encrypted key-value storage for small secrets like tokens. It is not made for app data.
- **Async Storage**: An unencrypted key-value store. On Android its "total storage size is capped at 6 MB by default" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)).
- **Expo FileSystem**: Read and write access to files on the device. You build the data format yourself.
- **Expo SQLite**: A full SQLite database with SQL queries and transactions. [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) also has a key-value `Storage` API as a "drop-in replacement" for Async Storage, and it supports SQLCipher encryption on Android, iOS, and macOS.

`expo-sqlite` is a good database when your data stays on the device. It does not sync. The libSQL sync was removed in SDK 58: "Removed libSQL support. `syncLibSQL()` and the `libSQLOptions` open option are gone" ([changelog](https://github.com/expo/expo/blob/main/packages/expo-sqlite/CHANGELOG.md)). You also have to notify your UI yourself when a row changes.

## What Runs in Expo Go

Expo Go only contains the native modules that Expo ships. A library with its own native code needs a [development build](https://docs.expo.dev/develop/development-builds/introduction/). This matters when you pick a database.

| Library | Expo Go | Source |
|:--- |:--- |:--- |
| `expo-sqlite` | ✅ Included | [Expo docs](https://docs.expo.dev/versions/latest/sdk/sqlite/) (SQLCipher "is not supported on Expo Go") |
| `expo-file-system` | ✅ Included | [Expo docs](https://docs.expo.dev/versions/latest/sdk/filesystem/) |
| Async Storage | ✅ Included | [Expo docs](https://docs.expo.dev/versions/latest/sdk/async-storage/) |
| `op-sqlite` | ❌ Development build | "You cannot use this library on a expo-go app" ([docs](https://op-engineering.github.io/op-sqlite/docs/installation)) |
| `react-native-nitro-sqlite` | ❌ Development build | "Expo Go cannot load this native module" ([README](https://github.com/margelo/react-native-nitro-sqlite)) |
| Realm | ❌ Development build | Needs the `expo-dev-client` ([README](https://github.com/realm/realm-js)) |
| PowerSync | ⚠️ Alpha adapter only | The native adapter "is not compatible with Expo Go's sandbox environment" ([docs](https://docs.powersync.com/client-sdk-references/react-native-and-expo/expo-go-support)) |
| RxDB with `expo-sqlite` | ✅ | Uses the `expo-sqlite` module of Expo Go |

## Expo Database Comparison

Expo builds one codebase for iOS, Android, and the web, so a cross-platform database has to run on all three. This table compares the common choices. The Expo Go column repeats the table above, with MMKV and Firestore added from the [MMKV README](https://github.com/mrousavy/react-native-mmkv) and the Expo guide on [using Firebase](https://docs.expo.dev/guides/using-firebase/). The web column was checked against the linked documentation on December 10, 2026.

| Database | Type | Runs in Expo Go | Runs on Expo for web | Tells the UI about changes | Sync with a backend |
|:--- |:--- |:--- |:--- |:--- |:--- |
| **Async Storage** | Key-value | ✅ | ✅ ([platforms](https://github.com/react-native-async-storage/async-storage)) | ❌ | ❌ |
| **MMKV** | Key-value | ❌ Development build | ✅ on localStorage ([README](https://github.com/mrousavy/react-native-mmkv)) | ⚠️ Per-key listeners | ❌ |
| **`expo-sqlite`** | Relational (SQL) | ✅ | ✅ WebAssembly build ([Expo docs](https://docs.expo.dev/versions/latest/sdk/sqlite/)) | ❌ Manual | ❌ |
| **WatermelonDB** | ORM on SQLite | ❌ Development build | ✅ with the LokiJS adapter ([setup](https://watermelondb.dev/docs/Setup)) | ✅ Observables | ⚠️ Client protocol, you build the backend |
| **Realm** | Object store | ❌ Development build | ❌ Browsers are not on the list of supported platforms ([README](https://github.com/realm/realm-js)) | ✅ Listeners | ❌ Device Sync removed in 2025 |
| **PowerSync** | Relational, on SQLite | ⚠️ Alpha adapter only | ✅ with the Web SDK ([docs](https://docs.powersync.com/client-sdk-references/react-native-and-expo/react-native-web-support)) | ✅ Watched queries | ✅ Hosted service for Postgres and MongoDB |
| **Firestore** | Cloud documents | ⚠️ JS SDK only | ⚠️ Offline persistence is opt-in ([docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)) | ✅ Listeners | ✅ Firebase only |
| **RxDB** | JSON documents | ✅ | ✅ on [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) or [localStorage](https://rxdb.info/rx-storage-localstorage.html.md) | ✅ Observable queries | ✅ Any backend |

Three rules follow from the table:

- For settings and flags, use a key-value store. A database is more than you need.
- For relational data that stays on the device, use `expo-sqlite`.
- For data that has to work offline, sync with a backend, and run on iOS, Android, and the web from one codebase, use a database with sync. RxDB runs the same queries and the same replication on all three, and only the storage changes per platform.

The [React Native database guide](https://rxdb.info/react-native-database.html.md#comparison-with-alternatives) compares the same libraries by query engine, schema, and migrations. For apps that are not built with React Native, see the [mobile database](https://rxdb.info/articles/mobile-database.html.md) overview.

## RxDB in an Expo App

The Expo documentation lists RxDB in its [local-first guide](https://docs.expo.dev/guides/local-first/): "RxDB works with Expo using the SQLite storage adapter, which wraps `expo-sqlite`. It also offers a variety of replication plugins to sync with your existing backend, whether it's HTTP, GraphQL, Supabase, or a custom one."

RxDB is a [local-first](https://rxdb.info/articles/local-first-future.html.md) NoSQL database. You store JSON documents, query them with [Mango queries](https://rxdb.info/rx-query.html.md), and each query is observable so that the UI updates when the data changes.

### Install the Packages

```bash
npx expo install expo-sqlite
npm install rxdb rxjs
```

### Create the Database

This example uses the trial version of the SQLite storage that ships with the open-source RxDB core. It runs in Expo Go.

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
```

### Show Live Data in a Component

The `useLiveRxQuery` hook re-renders the component each time the query result changes. Wrap your app in the `RxDatabaseProvider` first, like shown in the [React guide](https://rxdb.info/react.html.md).

```tsx
import { FlatList, Text } from 'react-native';
import { useLiveRxQuery } from 'rxdb/plugins/react';

export function TodoList() {
    const { results: todos } = useLiveRxQuery({
        collection: 'todos',
        query: { selector: { done: false } }
    });
    return (
        <FlatList
            data={todos}
            renderItem={({ item }) => <Text>{item.name}</Text>}
            keyExtractor={item => item.id}
        />
    );
}
```

### Sync with Your Backend

Start a replication and RxDB pulls the changes of the server and pushes the local writes, also after the device was offline. This example uses the [Supabase plugin](https://rxdb.info/replication-supabase.html.md). There are also plugins for [Firestore](https://rxdb.info/replication-firestore.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), and [custom HTTP backends](https://rxdb.info/replication-http.html.md).

```ts
import { replicateSupabase } from 'rxdb/plugins/replication-supabase';

const replicationState = replicateSupabase({
    replicationIdentifier: 'my-sync',
    collection: db.todos,
    client: supabase,
    tableName: 'todos',
    pull: {},
    push: {}
});
```

## Storages for Production

The page [Storage per Runtime](https://rxdb.info/storage-per-runtime.html.md) lists what is free and what is premium on Expo and the other runtimes.

The trial storage is made for evaluation. It is limited to `500` non-deleted documents and `500` operations per collection instance and runs queries in memory. For a production Expo app there are two storages in the [Premium Plugins](/premium/):

- **[SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md)**: Runs on `expo-sqlite`, uses SQLite indexes, and translates queries to SQL. You only change the import from `rxdb/plugins/storage-sqlite` to `rxdb-premium/plugins/storage-sqlite`.
- **[Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md)**: Stores the documents in plain files through `expo-file-system` and runs the query engine in JavaScript. It requires Expo SDK 54 or newer.

The following chart shows both storages in the RxDB storage performance test with `3,000` documents and 4 collections (lower is better). The Expo Filesystem storage inserted `500` documents in **13.8 ms**, the SQLite storage on `expo-sqlite` needed **116.8 ms**.

On Expo for web, the same RxDB code runs with a [browser storage](https://rxdb.info/articles/browser-storage.html.md) like [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) or [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md). Only the `storage` option changes.

## When expo-sqlite Alone Is Enough

- **The data never leaves the device**: Without sync, plain `expo-sqlite` has fewer moving parts.
- **Your data is relational**: When you need joins and SQL transactions, write SQL, optionally with an ORM.
- **You only store settings**: Use the key-value `Storage` API of `expo-sqlite` or Async Storage.

RxDB is the better fit when the app has to work offline, sync with a backend, and update the UI from live queries.

## FAQ

It depends on the data. For data that stays on the device, `expo-sqlite` is the standard choice and it is included in Expo Go. For settings, a key-value store is enough. When the app has to work offline and sync with a backend, **[RxDB](https://rxdb.info/)** adds observable queries and [replication](https://rxdb.info/replication.html.md) on top of `expo-sqlite` or the Expo file system.

A cross-platform database has to run on iOS, Android, and the web with one codebase. `expo-sqlite` and Async Storage run on all three but do not sync. Realm does not list the browser as a supported platform. **[RxDB](https://rxdb.info/)** runs on `expo-sqlite` or the Expo file system on mobile and on IndexedDB in the browser, with the same queries and the same [replication](https://rxdb.info/replication.html.md) on each platform. The [comparison table](#expo-database-comparison) lists the options.

Yes. With the `expo-sqlite` adapter, RxDB only uses a native module that is already part of Expo Go, so you do not need a development build.

No. `expo-sqlite` is a [local database](https://rxdb.info/articles/local-database.html.md). The libSQL sync was removed in Expo SDK 58 ([changelog](https://github.com/expo/expo/blob/main/packages/expo-sqlite/CHANGELOG.md)). To sync the data, you add a sync layer on top, for example the RxDB [Sync Engine](https://rxdb.info/replication.html.md).

No, when you store more than settings. Async Storage is a key-value store without queries or indexes, and on Android its total size "is capped at 6 MB by default" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)).

With plain `expo-sqlite` you can use SQLCipher, which is not available in Expo Go. With RxDB you can encrypt single fields of your documents with the [encryption plugin](https://rxdb.info/encryption.html.md). The [React Native encryption guide](https://rxdb.info/articles/react-native-encryption.html.md) shows the setup.

## Follow Up

- [React Native Database Guide](https://rxdb.info/react-native-database.html.md)
- [React Native Storage: SecureStore, AsyncStorage, MMKV, SQLite, and RxDB](https://rxdb.info/articles/react-native-storage.html.md)
- [How to Build an Offline-First React Native App with Sync](https://rxdb.info/articles/offline-first-react-native-app.html.md)
- [Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md)
- [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md)
- [RxDB Quickstart](https://rxdb.info/quickstart.html.md)
- [React Native Example Project](https://github.com/pubkey/rxdb/tree/master/examples/react-native)
- [RxDB GitHub Repository](/code/) (leave a star ⭐)
