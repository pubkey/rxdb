# RxDB Storage per Runtime - What Is Free and What Is Premium

> See which RxDB storage is free and which is part of RxDB Premium on the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri.

# Storage per Runtime: What Is Free and What Is Premium

The **RxDB core** is open source under the Apache 2.0 license. It includes the [replication plugins](https://rxdb.info/replication.html.md), the [reactive queries](https://rxdb.info/rx-query.html.md), and several [RxStorage](https://rxdb.info/rx-storage.html.md) implementations. Some storages that are made for production on a specific runtime are part of [RxDB Premium ](/premium/). This page lists for each runtime what is free, what is limited, and what is paid, so that you can see before you start where a paid storage becomes necessary. Pricing and license are described on the [premium page](/premium/).

The table is correct for RxDB `17.7.2` (December 16, 2026). Each cell links to the page that describes the storage.

## The Table

| Runtime | Free and persistent | Free, but limited | Premium  | Free storage for production |
| --- | --- | --- | --- | --- |
| **Browser** | [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md), [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) (IndexedDB) | | [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md) | Optional, see [performance](https://rxdb.info/rx-storage-performance.html.md). |
| **Node.js** | [MongoDB](https://rxdb.info/rx-storage-mongodb.html.md) and [FoundationDB](https://rxdb.info/rx-storage-foundationdb.html.md) (both need a database server), [LocalStorage](https://rxdb.info/nodejs-database.html.md#free-persistence-for-small-data) with the Node.js web storage flags (small data only) | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [Filesystem Node](https://rxdb.info/rx-storage-filesystem-node.html.md), [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) | ❌ No embedded storage without limits. |
| **React Native** | None | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html.md) | ❌ No. |
| **Expo** | None | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) with `expo-sqlite`, [Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html.md) | ❌ No. |
| **Capacitor** | [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) and [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) in the WebView, which the operating system can clear | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | ⚠️ Only in the WebView. The [Capacitor guide](https://rxdb.info/capacitor-database.html.md) says you cannot fully rely on it. |
| **Electron** | [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) and [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) in the renderer process | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [Filesystem Node](https://rxdb.info/rx-storage-filesystem-node.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | ⚠️ Only in the renderer process. The [Electron guide](https://rxdb.info/electron-database.html.md) recommends running the storage in the main process in production, where the free option is the SQLite trial. |
| **Tauri** | [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) in the WebView | [SQLite trial](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | ⚠️ Only in the WebView. The [Tauri guide](https://rxdb.info/tauri-database.html.md) calls it suitable for prototypes and small datasets. |

The [Memory storage](https://rxdb.info/rx-storage-memory.html.md) is free on every runtime, but it does not persist data. It is made for tests and server-side rendering.

## The SQLite Trial Storage

The trial version of the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) is part of the free core and runs on every runtime that has SQLite. It is made for evaluation and prototypes, not for production. These are its limits:

- It stores at most `500` non-deleted documents per collection instance.
- It runs at most `500` operations per collection instance until the collection is closed. Queries, reads, and writes all count, so `250` single inserts reach the limit.
- It has no indexes and no [attachments](https://rxdb.info/rx-attachment.html.md), and it runs queries in memory.
- When a limit is reached, it throws the error `SQL2` (documents) or `SQL3` (operations). See the [error page](https://rxdb.info/errors.html.md).

The production [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) has none of these limits. It is the storage that [RxDB Premium ](/premium/) provides for React Native, Expo, Capacitor, Electron, Tauri, and Node.js.

## Where a Paid Storage Becomes Necessary

- **Browser**: Not necessary. Start with the [LocalStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md) for small data and switch to [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) when the data grows. The premium [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) and [OPFS](https://rxdb.info/rx-storage-opfs.html.md) storages are faster, see [RxStorage Performance](https://rxdb.info/rx-storage-performance.html.md) for the numbers.
- **Node.js**: When you need an embedded database that stores more than fits into the [small localStorage](https://rxdb.info/nodejs-database.html.md#free-persistence-for-small-data). The other free options are a database server and the trial storage with its limits.
- **React Native and Expo**: In production. The [React Native guide](https://rxdb.info/react-native-database.html.md) states that a production app needs one of the two premium storages.
- **Capacitor and Tauri**: When the data must survive for sure on the device. The free storages live in the WebView.
- **Electron**: In production. The [Electron guide](https://rxdb.info/electron-database.html.md) recommends running the storage in the main process, where the free option is the SQLite trial.

## Alternatives for Runtimes Without a Free Production Storage

When a paid storage is not an option on a runtime where RxDB has no free production storage, the [React Native guide](https://rxdb.info/react-native-database.html.md#when-rxdb-is-not-the-right-choice) lists libraries that are fully free. Compare them in the [alternatives overview](https://rxdb.info/alternatives.html.md).

## Follow Up

- Start with the [Quickstart](https://rxdb.info/quickstart.html.md) in the browser.
- Read the [RxStorage overview](https://rxdb.info/rx-storage.html.md) for all storages.
- See the runtime guides for [React Native](https://rxdb.info/react-native-database.html.md), [Electron](https://rxdb.info/electron-database.html.md), [Capacitor](https://rxdb.info/capacitor-database.html.md), [Tauri](https://rxdb.info/tauri-database.html.md), and [Node.js](https://rxdb.info/nodejs-database.html.md).
- Check [pricing and license](/premium/) of RxDB Premium.
