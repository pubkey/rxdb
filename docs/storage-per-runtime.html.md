# RxDB Storage per Runtime - What Is Free and What Is Premium

> See which RxDB storage is free and which is part of RxDB Premium on the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri.

# Storage per Runtime: What Is Free and What Is Premium

The **RxDB core** is open source under the Apache 2.0 license. It includes the [replication plugins](https://rxdb.info/replication.html.md), the [reactive queries](https://rxdb.info/rx-query.html.md), and several [RxStorage](https://rxdb.info/rx-storage.html.md) implementations. Some storages that are made for production on a specific runtime are part of [RxDB Premium ](/premium/). This page lists for each runtime what is free and what is paid. Pricing and license are described on the [premium page](/premium/).

The table is correct for RxDB `17.7.2` (December 16, 2026). Each cell links to the page that describes the storage.

## The Table

| Runtime | Free and persistent | Premium  | Free storage for production |
| --- | --- | --- | --- |
| **Browser** | [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md), [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) (IndexedDB) | [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md) | Yes, see [performance](https://rxdb.info/rx-storage-performance.html.md) for the faster premium storages. |
| **Node.js** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) with `node:sqlite`, [MongoDB](https://rxdb.info/rx-storage-mongodb.html.md) and [FoundationDB](https://rxdb.info/rx-storage-foundationdb.html.md) (both need a database server), [LocalStorage](https://rxdb.info/nodejs-database.html.md#free-persistence-for-small-data) with the Node.js web storage flags (small data only) | [Filesystem Node](https://rxdb.info/rx-storage-filesystem-node.html.md), [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) | Yes, the SQLite storage of the core. |
| **React Native** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html.md) | Yes, the SQLite storage of the core. |
| **Expo** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) with `expo-sqlite` | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) with `expo-sqlite`, [Expo Filesystem](https://rxdb.info/rx-storage-filesystem-expo.html.md) | Yes, the SQLite storage of the core. |
| **Capacitor** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) and [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) in the WebView, which the operating system can clear | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | Yes, the SQLite storage of the core. |
| **Electron** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) in the main process, [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) and [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md) in the renderer process | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [Filesystem Node](https://rxdb.info/rx-storage-filesystem-node.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | Yes, the SQLite storage of the core in the main process, as the [Electron guide](https://rxdb.info/electron-database.html.md) recommends. |
| **Tauri** | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) in the WebView | [SQLite](https://rxdb.info/rx-storage-sqlite.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) | Yes, the SQLite storage of the core. |

The [Memory storage](https://rxdb.info/rx-storage-memory.html.md) is free on every runtime, but it does not persist data. It is made for tests and server-side rendering.

## The Core SQLite Storage

The [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) of the free core runs on every runtime that has SQLite. It is exported as `getRxStorageSQLite()`. The older name `getRxStorageSQLiteTrial()` is deprecated and returns the same storage. It has these properties:

- It has no limit on the number of documents or write operations. RxDB 17.7.2 and older limited it to 500 documents and 500 operations per collection.
- [Attachments](https://rxdb.info/rx-attachment.html.md) are supported and stored as base64 strings.
- It prints one message to the console on the first write that points to the premium storage.

The SQLite storage of [RxDB Premium ](/premium/) is named `getRxStoragePremiumSQLite()` and is faster, see the [measurement](https://rxdb.info/rx-storage-sqlite.html.md#core-version-vs-premium-version).

## Where a Premium Storage Is Faster

- **Browser**: The premium [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) and [OPFS](https://rxdb.info/rx-storage-opfs.html.md) storages are faster than [Dexie.js](https://rxdb.info/rx-storage-dexie.html.md), see [RxStorage Performance](https://rxdb.info/rx-storage-performance.html.md) for the numbers. The free storages work as well, start with the [LocalStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md) for small data and switch to Dexie.js when the data grows.
- **Node.js, React Native, Expo, Capacitor, Tauri, and Electron**: The premium SQLite storage uses indexes and runs queries inside SQLite instead of in memory. On React Native and Expo, the [Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md) is the other premium option.
- **Capacitor and Tauri**: The free LocalStorage and Dexie.js storages live in the WebView, which the operating system can clear. The SQLite storage writes to a file.

## Follow Up

- Start with the [Quickstart](https://rxdb.info/quickstart.html.md) in the browser.
- Read the [RxStorage overview](https://rxdb.info/rx-storage.html.md) for all storages.
- See the runtime guides for [React Native](https://rxdb.info/react-native-database.html.md), [Electron](https://rxdb.info/electron-database.html.md), [Capacitor](https://rxdb.info/capacitor-database.html.md), [Tauri](https://rxdb.info/tauri-database.html.md), and [Node.js](https://rxdb.info/nodejs-database.html.md).
- Check [pricing and license](/premium/) of RxDB Premium.
