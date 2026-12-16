---
title: RxDB Storage per Runtime - What Is Free and What Is Premium
slug: storage-per-runtime.html
description: See which RxDB storage is free and which is part of RxDB Premium on the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri.
image: /headers/storage-per-runtime.jpg
---

# Storage per Runtime: What Is Free and What Is Premium

The **RxDB core** is open source under the Apache 2.0 license. It includes the [replication plugins](./replication.md), the [reactive queries](./rx-query.md), and several [RxStorage](./rx-storage.md) implementations. Some storages that are made for production on a specific runtime are part of [RxDB Premium <PremiumIcon />](/premium/). This page lists for each runtime what is free, what is limited, and what is paid, so that you can see before you start where a paid storage becomes necessary. Pricing and license are described on the [premium page](/premium/).

The table is correct for RxDB `17.7.2` (December 16, 2026). Each cell links to the page that describes the storage.

## The Table

| Runtime | Free and persistent | Free, but limited | Premium <PremiumIcon /> | Free storage for production |
| --- | --- | --- | --- | --- |
| **Browser** | [LocalStorage](./rx-storage-localstorage.md), [Dexie.js](./rx-storage-dexie.md) (IndexedDB) | | [IndexedDB](./rx-storage-indexeddb.md), [OPFS](./rx-storage-opfs.md) | Optional, see [performance](./rx-storage-performance.md). |
| **Node.js** | [MongoDB](./rx-storage-mongodb.md) and [FoundationDB](./rx-storage-foundationdb.md) (both need a database server), [LocalStorage](./nodejs-database.md#free-persistence-for-small-data) with the Node.js web storage flags (small data only) | [SQLite trial](./rx-storage-sqlite.md) | [Filesystem Node](./rx-storage-filesystem-node.md), [SQLite](./rx-storage-sqlite.md) | ❌ No embedded storage without limits. |
| **React Native** | None | [SQLite trial](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md), [Expo Filesystem](./rx-storage-filesystem-expo.md) | ❌ No. |
| **Expo** | None | [SQLite trial](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md) with `expo-sqlite`, [Expo Filesystem](./rx-storage-filesystem-expo.md) | ❌ No. |
| **Capacitor** | [LocalStorage](./rx-storage-localstorage.md) and [Dexie.js](./rx-storage-dexie.md) in the WebView, which the operating system can clear | [SQLite trial](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md), [IndexedDB](./rx-storage-indexeddb.md) | ⚠️ Only in the WebView. The [Capacitor guide](./capacitor-database.md) says you cannot fully rely on it. |
| **Electron** | [LocalStorage](./rx-storage-localstorage.md) and [Dexie.js](./rx-storage-dexie.md) in the renderer process | [SQLite trial](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md), [Filesystem Node](./rx-storage-filesystem-node.md), [IndexedDB](./rx-storage-indexeddb.md) | ⚠️ Only in the renderer process. The [Electron guide](./electron-database.md) recommends running the storage in the main process in production, where the free option is the SQLite trial. |
| **Tauri** | [LocalStorage](./rx-storage-localstorage.md) in the WebView | [SQLite trial](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md), [IndexedDB](./rx-storage-indexeddb.md) | ⚠️ Only in the WebView. The [Tauri guide](./tauri-database.md) calls it suitable for prototypes and small datasets. |

The [Memory storage](./rx-storage-memory.md) is free on every runtime, but it does not persist data. It is made for tests and server-side rendering.

## The SQLite Trial Storage

The trial version of the [SQLite RxStorage](./rx-storage-sqlite.md) is part of the free core and runs on every runtime that has SQLite. It is made for evaluation and prototypes, not for production. These are its limits:

- It stores at most `500` non-deleted documents per collection instance.
- It runs at most `500` operations per collection instance until the collection is closed. Queries, reads, and writes all count, so `250` single inserts reach the limit.
- It has no indexes and no [attachments](./rx-attachment.md), and it runs queries in memory.
- When a limit is reached, it throws the error `SQL2` (documents) or `SQL3` (operations). See the [error page](./errors.md).

The production [SQLite RxStorage](./rx-storage-sqlite.md) has none of these limits. It is the storage that [RxDB Premium <PremiumIcon />](/premium/) provides for React Native, Expo, Capacitor, Electron, Tauri, and Node.js.

## Where a Paid Storage Becomes Necessary

- **Browser**: Not necessary. Start with the [LocalStorage RxStorage](./rx-storage-localstorage.md) for small data and switch to [Dexie.js](./rx-storage-dexie.md) when the data grows. The premium [IndexedDB](./rx-storage-indexeddb.md) and [OPFS](./rx-storage-opfs.md) storages are faster, see [RxStorage Performance](./rx-storage-performance.md) for the numbers.
- **Node.js**: When you need an embedded database that stores more than fits into the [small localStorage](./nodejs-database.md#free-persistence-for-small-data). The other free options are a database server and the trial storage with its limits.
- **React Native and Expo**: In production. The [React Native guide](./react-native-database.md) states that a production app needs one of the two premium storages.
- **Capacitor and Tauri**: When the data must survive for sure on the device. The free storages live in the WebView.
- **Electron**: In production. The [Electron guide](./electron-database.md) recommends running the storage in the main process, where the free option is the SQLite trial.

## Alternatives for Runtimes Without a Free Production Storage

When a paid storage is not an option on a runtime where RxDB has no free production storage, the [React Native guide](./react-native-database.md#when-rxdb-is-not-the-right-choice) lists libraries that are fully free. Compare them in the [alternatives overview](./alternatives.md).

## Follow Up

- Start with the [Quickstart](./quickstart.md) in the browser.
- Read the [RxStorage overview](./rx-storage.md) for all storages.
- See the runtime guides for [React Native](./react-native-database.md), [Electron](./electron-database.md), [Capacitor](./capacitor-database.md), [Tauri](./tauri-database.md), and [Node.js](./nodejs-database.md).
- Check [pricing and license](/premium/) of RxDB Premium.
