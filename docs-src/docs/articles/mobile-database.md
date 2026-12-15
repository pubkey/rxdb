---
title: Mobile Database - How to Pick a Database for a Mobile App
slug: mobile-database.html
description: A mobile database stores the data of an app on the phone. Compare SQLite, Room, Core Data, Realm, Firestore, WatermelonDB, PowerSync and RxDB by platform, data model, offline support and sync.
image: /headers/mobile-database.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';

# Mobile Database - RxDB as Database for Mobile Applications

A mobile database is a database that runs inside of a mobile app and stores its data on the device. The app reads and writes that data without a network request, so it starts fast and keeps working when the phone has no connection. Most mobile databases are [local databases](./local-database.md) that are embedded into the app, and some of them also sync the data with a backend.

Which one fits depends on three questions: which framework the app is built with, if the data has to work offline, and if it has to sync with a server.

## Mobile Database Options

| Database | Platforms | Data model | Works offline | Sync with a backend |
| --- | --- | --- | --- | --- |
| **SQLite** | All | Relational (SQL) | Yes | Not included |
| **Room** | Android (Kotlin, Java) | Relational, on top of SQLite | Yes | Not included |
| **Core Data, SwiftData** | iOS, macOS (Swift) | Object graph | Yes | Only with iCloud |
| **Realm** | iOS, Android, React Native, Flutter | Objects | Yes | Removed in September 2025 |
| **WatermelonDB** | React Native | Relational, on top of SQLite | Yes | Client protocol, you build the backend |
| **Firestore** | iOS, Android, Web, Flutter, React Native | Documents | As a cache | Only with Firebase |
| **PowerSync** | React Native, Flutter, Web, Kotlin, Swift | Relational, on top of SQLite | Yes | Hosted service for Postgres and MongoDB |
| **RxDB** | React Native, Expo, Capacitor, Ionic, Flutter, Web | JSON documents | Yes | Built in, with any backend |

Notes on the rows, with sources checked on December 10, 2026:

- **SQLite** is the engine below most of the other rows. Its authors estimate that ["there are over one trillion (1e12) SQLite databases in active use"](https://www.sqlite.org/mostdeployed.html). It is a library and not a service. It has no sync and does not tell the UI when data has changed.
- **Realm** is still available as an on-device database, but MongoDB deprecated the Atlas Device SDKs in September 2024 and removed Device Sync on September 30, 2025 ([deprecation notice](https://www.mongodb.com/docs/atlas/app-services/sync/device-sync-deprecation/)). See the [Realm alternative](./alternatives/mongodb-realm-alternative.md) page.
- **WatermelonDB** says about its sync that it "is only a local database" and that "you need to bring your own backend" ([sync docs](https://watermelondb.dev/docs/Sync/Intro)).
- **Firestore** keeps an offline cache with a default size of 100 MB on mobile and resolves conflicts with "last write wins" ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). The cloud is the source of truth.
- **PowerSync** pairs a local SQLite database with a sync service for Postgres and MongoDB ([overview](https://docs.powersync.com/intro/powersync-overview)).

## How to Pick a Mobile Database

### By Framework

- **Native Android** (Kotlin): Room, or SQLite directly.
- **Native iOS** (Swift): SwiftData or Core Data, or SQLite through a wrapper.
- **React Native and Expo**: SQLite libraries, WatermelonDB, or RxDB. The [React Native database](../react-native-database.md) and [Expo database](./expo-database.md) guides compare them in detail.
- **Capacitor and Ionic**: SQLite plugins or RxDB. See the [Capacitor database](../capacitor-database.md) and [Ionic database](./ionic-database.md) guides.
- **Flutter**: `sqflite`, Drift, ObjectBox, or RxDB. The [rxdb Dart package](./flutter-database.md) runs RxDB in an embedded JavaScript runtime and stores the data with SQLite in Dart.

### By What the App Does With Its Data

| Your data | Good fit |
| --- | --- |
| Settings, flags, a login token | A key-value store. The keychain or keystore for secrets. |
| Relational data that stays on one device | SQLite, Room, or Core Data |
| Data that is shown while online and only cached | The SDK of your backend, like Firestore or Supabase |
| Documents that must work offline and sync with your own backend | RxDB |
| An existing Postgres backend and a wish for a managed sync service | PowerSync |

## What Makes Mobile Different

A database on a phone works under conditions that a server database does not have:

- **The network comes and goes.** A mobile app that sends each read to a server shows spinners in trains, elevators, and basements. With a local database the read is a function call. This is the idea of [offline-first](../offline-first.md) apps.
- **Storage can be taken away.** In a mobile browser, storage is a quota that the browser can evict. Safari on iOS deletes script-written data after seven days without interaction with the site ([details](./indexeddb-max-storage-limit.md#is-there-a-time-limit-for-data-stored-in-indexeddb)). A native or hybrid app that stores its data in SQLite or in the file system of the app does not have this problem.
- **The app is killed at any time.** The operating system stops apps in the background. Writes have to be durable when they return, and a sync has to resume from a checkpoint.
- **Schema changes run on each device.** There is no single database to migrate. Each installed app migrates its own data when the user updates, and old versions stay in use for months.
- **The same user has several devices.** When two devices change the same data while offline, the sync has to [resolve the conflict](../transactions-conflicts-revisions.md).

## RxDB as a Mobile Database

<RxdbLogo alt="Mobile Database" />

[RxDB](/) is a local database for JavaScript apps. On mobile it runs in React Native, Expo, Capacitor, and Ionic apps, and the same code runs in the browser and in [Electron](../electron-database.md). It stores JSON documents in a [storage](../rx-storage.md) that you pick per platform, which on mobile is [SQLite](../rx-storage-sqlite.md) or the [Expo file system](../rx-storage-filesystem-expo.md).

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import {
  getRxStorageSQLiteTrial,
  getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const db = await createRxDatabase({
  name: 'mobiledb',
  storage: getRxStorageSQLiteTrial({
    sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(SQLite.openDatabaseAsync)
  })
});

await db.addCollections({
  tasks: {
    schema: {
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        title: { type: 'string' },
        done: { type: 'boolean' }
      },
      required: ['id', 'title', 'done']
    }
  }
});

// the query emits again when a matching document changes
db.tasks.find({ selector: { done: false } }).$.subscribe(openTasks => {
  console.log('open tasks: ' + openTasks.length);
});
```

What RxDB adds on top of the storage:

- **Offline-first.** All reads and writes go to the local database. The app works without a connection.
- **Sync with any backend.** The [Sync Engine](../replication.md) replicates with your own HTTP endpoints, GraphQL, CouchDB, Firestore, Supabase, or peer to peer over [WebRTC](../replication-webrtc.md). Changes that were made offline are pushed when the device is online again.
- **Observable queries.** A [query](../rx-query.md) can be subscribed to, and the UI updates when its result changes, also when the change comes from the sync.
- **Schema migrations.** When the schema changes, RxDB [migrates](../migration-schema.md) the stored documents on the device.
- **Encryption.** The [encryption plugin](../encryption.md) encrypts the fields you mark in the schema before they are written to the disk.
- **One codebase.** The same database code runs on iOS, Android, and the web.

## When RxDB Is Not the Right Choice

- **Native Swift or Kotlin apps.** RxDB is a JavaScript database. Use SwiftData, Core Data, or Room.
- **Only settings.** A key-value store is enough.
- **Heavy relational queries on the device.** RxDB is a document database. When the app needs joins over many tables, use SQLite directly.
- **Free production storage on mobile.** The SQLite trial storage in the RxDB core is made for evaluation. The production storages for React Native and Capacitor are part of the paid [Premium Plugins](/premium/) <PremiumIcon />.

## FAQ

<Faq>
<FaqItem question="What is a mobile database?">

A mobile database is a database that is embedded into a mobile app and stores the data on the device. The app reads and writes without a network request. Examples are SQLite, Room, Core Data, Realm, and RxDB.

</FaqItem>
<FaqItem question="Which database is used the most in mobile apps?">

SQLite. It ships with Android and iOS, and its authors estimate that there are over one trillion SQLite databases in active use. Room, Core Data, WatermelonDB, and PowerSync store their data in SQLite, and RxDB uses it as a storage in mobile apps.

</FaqItem>
<FaqItem question="What is the best database for cross-platform mobile apps?">

It depends on the framework. In React Native, Expo, Capacitor, and Ionic apps, SQLite covers relational data on one device, and RxDB fits when documents have to work offline and sync with a backend. In Flutter apps, `sqflite`, Drift, and ObjectBox are the common choices, and the rxdb Dart package brings the same sync to Flutter. Apps that are online most of the time can use the SDK of their backend, like Firestore or Supabase.

</FaqItem>
<FaqItem question="What are the best offline database solutions for React Native and hybrid mobile apps?">

The options are SQLite libraries like `expo-sqlite` and `op-sqlite` for relational data without sync, WatermelonDB when you build the sync backend yourself, PowerSync when you have Postgres and want a hosted sync service, and [RxDB](/) when you want offline documents, [observable queries](../reactivity.md), and a sync with your own backend. The [React Native database](../react-native-database.md) guide compares them in a table.

</FaqItem>
<FaqItem question="What is the best mobile database with built-in peer-to-peer networking?">

RxDB has a [WebRTC replication](../replication-webrtc.md) plugin that syncs devices directly with each other. It needs a signaling server to connect the peers and no server that stores the data. Ditto syncs native apps device to device over Bluetooth and local networks and is covered on the [alternatives](../alternatives.md) page.

</FaqItem>
<FaqItem question="What are the best real-time database platforms for mobile apps?">

There are two kinds. Cloud databases like Firestore and Supabase push changes from the server to the app while it is online. Local databases with sync, like RxDB, write to the device first, update the UI through observable queries, and replicate in the background, so the app is realtime and also works offline. See [realtime database](./realtime-database.md).

</FaqItem>
<FaqItem question="How does mobile storage capacity limit data synchronization?">

In mobile browsers, storage is a quota and the browser can evict IndexedDB data, so a synced dataset can disappear. Native and hybrid apps avoid this by storing the data in SQLite or in the file system of the app. In both cases, sync only the data that the user needs, because the first sync of a large dataset takes time and battery on a phone.

</FaqItem>
</Faq>

## Follow Up

- Guides per framework: [React Native](../react-native-database.md), [Expo](./expo-database.md), [Capacitor](../capacitor-database.md), [Ionic](./ionic-database.md), [Flutter](./flutter-database.md).
- Compare the storage options in [React Native Storage](./react-native-storage.md).
- Build an app step by step: [How to Build an Offline-First React Native App with Sync](./offline-first-react-native-app.md).
- Learn how the [Sync Engine](../replication.md) works.
- Start with the [RxDB Quickstart](../quickstart.md).
- The source code is on [GitHub](/code/).
