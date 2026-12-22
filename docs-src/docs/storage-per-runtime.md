---
title: RxDB Storage per Runtime - What Is Free and What Is Premium
slug: storage-per-runtime.html
description: See which RxDB storage is free and which is part of RxDB Premium on the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri.
image: /headers/storage-per-runtime.jpg
---

# Storage per Runtime: What Is Free and What Is Premium

The **RxDB core** is open source under the Apache 2.0 license. It includes the [replication plugins](./replication.md), the [reactive queries](./rx-query.md), and several [RxStorage](./rx-storage.md) implementations. Some storages that are made for production on a specific runtime are part of [RxDB Premium <PremiumIcon />](/premium/). This page lists for each runtime what is free and what is paid. Pricing and license are described on the [premium page](/premium/).

The table is correct for RxDB `17.7.2` (December 16, 2026). Each cell links to the page that describes the storage.

## The Table

| Runtime | Free and persistent | Premium <PremiumIcon /> | Free storage for production |
| --- | --- | --- | --- |
| **Browser** | [LocalStorage](./rx-storage-localstorage.md), [Dexie.js](./rx-storage-dexie.md) (IndexedDB) | [IndexedDB](./rx-storage-indexeddb.md), [OPFS](./rx-storage-opfs.md) | Yes, see [performance](./rx-storage-performance.md) for the faster premium storages. |
| **Node.js** | [SQLite](./rx-storage-sqlite.md) with `node:sqlite`, [MongoDB](./rx-storage-mongodb.md) and [FoundationDB](./rx-storage-foundationdb.md) (both need a database server), [LocalStorage](./nodejs-database.md#free-persistence-for-small-data) with the Node.js web storage flags (small data only) | [Filesystem Node](./rx-storage-filesystem-node.md), [SQLite](./rx-storage-sqlite.md) | Yes, the SQLite storage of the core. |
| **React Native** | [SQLite](./rx-storage-sqlite.md) | [SQLite](./rx-storage-sqlite.md), [Expo Filesystem](./rx-storage-filesystem-expo.md) | Yes, the SQLite storage of the core. |
| **Expo** | [SQLite](./rx-storage-sqlite.md) with `expo-sqlite` | [SQLite](./rx-storage-sqlite.md) with `expo-sqlite`, [Expo Filesystem](./rx-storage-filesystem-expo.md) | Yes, the SQLite storage of the core. |
| **Capacitor** | [SQLite](./rx-storage-sqlite.md), [LocalStorage](./rx-storage-localstorage.md) and [Dexie.js](./rx-storage-dexie.md) in the WebView, which the operating system can clear | [SQLite](./rx-storage-sqlite.md), [IndexedDB](./rx-storage-indexeddb.md) | Yes, the SQLite storage of the core. |
| **Electron** | [SQLite](./rx-storage-sqlite.md) in the main process, [LocalStorage](./rx-storage-localstorage.md) and [Dexie.js](./rx-storage-dexie.md) in the renderer process | [SQLite](./rx-storage-sqlite.md), [Filesystem Node](./rx-storage-filesystem-node.md), [IndexedDB](./rx-storage-indexeddb.md) | Yes, the SQLite storage of the core in the main process, as the [Electron guide](./electron-database.md) recommends. |
| **Tauri** | [SQLite](./rx-storage-sqlite.md), [LocalStorage](./rx-storage-localstorage.md) in the WebView | [SQLite](./rx-storage-sqlite.md), [IndexedDB](./rx-storage-indexeddb.md) | Yes, the SQLite storage of the core. |

The [Memory storage](./rx-storage-memory.md) is free on every runtime, but it does not persist data. It is made for tests and server-side rendering.

## The Core SQLite Storage

The [SQLite RxStorage](./rx-storage-sqlite.md) of the free core runs on every runtime that has SQLite. It is exported as `getRxStorageSQLite()`. The older name `getRxStorageSQLiteTrial()` is deprecated and returns the same storage. It has these properties:

- It has no limit on the number of documents or write operations. RxDB 17.7.2 and older limited it to 500 documents and 500 operations per collection.
- [Attachments](./rx-attachment.md) are supported and stored as base64 strings.
- It prints one message to the console on the first write that points to the premium storage.

The SQLite storage of [RxDB Premium <PremiumIcon />](/premium/) is named `getRxStoragePremiumSQLite()` and is faster, see the [measurement](./rx-storage-sqlite.md#core-version-vs-premium-version).

## Where a Premium Storage Is Faster

- **Browser**: The premium [IndexedDB](./rx-storage-indexeddb.md) and [OPFS](./rx-storage-opfs.md) storages are faster than [Dexie.js](./rx-storage-dexie.md), see [RxStorage Performance](./rx-storage-performance.md) for the numbers. The free storages work as well, start with the [LocalStorage RxStorage](./rx-storage-localstorage.md) for small data and switch to Dexie.js when the data grows.
- **Node.js, React Native, Expo, Capacitor, Tauri, and Electron**: The premium SQLite storage uses indexes and runs queries inside SQLite instead of in memory. On React Native and Expo, the [Expo Filesystem RxStorage](./rx-storage-filesystem-expo.md) is the other premium option.
- **Capacitor and Tauri**: The free LocalStorage and Dexie.js storages live in the WebView, which the operating system can clear. The SQLite storage writes to a file.

## Follow Up

- Start with the [Quickstart](./quickstart.md) in the browser.
- Read the [RxStorage overview](./rx-storage.md) for all storages.
- See the runtime guides for [React Native](./react-native-database.md), [Electron](./electron-database.md), [Capacitor](./capacitor-database.md), [Tauri](./tauri-database.md), and [Node.js](./nodejs-database.md).
- Check [pricing and license](/premium/) of RxDB Premium.
