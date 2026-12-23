# Mobile Database - How to Pick a Database for a Mobile App

> A mobile database stores the data of an app on the phone. Compare SQLite, Room, Core Data, Realm, Firestore, WatermelonDB, PowerSync and RxDB by platform, data model, offline support and sync.

import {Faq, FaqItem} from '@site/src/components/faq';

# Mobile Database - RxDB as Database for Mobile Applications

A mobile database is a database that runs inside of a mobile app and stores its data on the device. The app reads and writes that data without a network request, so it starts fast and keeps working when the phone has no connection. Most mobile databases are [local databases](https://rxdb.info/articles/local-database.html.md) that are embedded into the app, and some of them also sync the data with a backend.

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
- **Realm** is still available as an on-device database, but MongoDB deprecated the Atlas Device SDKs in September 2024 and removed Device Sync on September 30, 2025 ([deprecation notice](https://www.mongodb.com/docs/atlas/app-services/sync/device-sync-deprecation/)). See the [Realm alternative](https://rxdb.info/articles/alternatives/mongodb-realm-alternative.html.md) page.
- **WatermelonDB** says about its sync that it "is only a local database" and that "you need to bring your own backend" ([sync docs](https://watermelondb.dev/docs/Sync/Intro)).
- **Firestore** keeps an offline cache with a default size of 100 MB on mobile and resolves conflicts with "last write wins" ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). The cloud is the source of truth.
- **PowerSync** pairs a local SQLite database with a sync service for Postgres and MongoDB ([overview](https://docs.powersync.com/intro/powersync-overview)).

## How to Pick a Mobile Database

### By Framework

- **Native Android** (Kotlin): Room, or SQLite directly.
- **Native iOS** (Swift): SwiftData or Core Data, or SQLite through a wrapper.
- **React Native and Expo**: SQLite libraries, WatermelonDB, or RxDB. The [React Native database](https://rxdb.info/react-native-database.html.md) and [Expo database](https://rxdb.info/articles/expo-database.html.md) guides compare them in detail.
- **Capacitor and Ionic**: SQLite plugins or RxDB. See the [Capacitor database](https://rxdb.info/capacitor-database.html.md) and [Ionic database](https://rxdb.info/articles/ionic-database.html.md) guides.
- **Flutter**: `sqflite`, Drift, ObjectBox, or RxDB. The [rxdb Dart package](https://rxdb.info/articles/flutter-database.html.md) runs RxDB in an embedded JavaScript runtime and stores the data with SQLite in Dart.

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

- **The network comes and goes.** A mobile app that sends each read to a server shows spinners in trains, elevators, and basements. With a local database the read is a function call. This is the idea of [offline-first](https://rxdb.info/offline-first.html.md) apps.
- **Storage can be taken away.** In a mobile browser, storage is a quota that the browser can evict. Safari on iOS deletes script-written data after seven days without interaction with the site ([details](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md#is-there-a-time-limit-for-data-stored-in-indexeddb)). A native or hybrid app that stores its data in SQLite or in the file system of the app does not have this problem.
- **The app is killed at any time.** The operating system stops apps in the background. Writes have to be durable when they return, and a sync has to resume from a checkpoint.
- **Schema changes run on each device.** There is no single database to migrate. Each installed app migrates its own data when the user updates, and old versions stay in use for months.
- **The same user has several devices.** When two devices change the same data while offline, the sync has to [resolve the conflict](https://rxdb.info/transactions-conflicts-revisions.html.md).

## RxDB as a Mobile Database

[RxDB](/) is a local database for JavaScript apps. On mobile it runs in React Native, Expo, Capacitor, and Ionic apps, and the same code runs in the browser and in [Electron](https://rxdb.info/electron-database.html.md). It stores JSON documents in a [storage](https://rxdb.info/rx-storage.html.md) that you pick per platform, which on mobile is [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) or the [Expo file system](https://rxdb.info/rx-storage-filesystem-expo.html.md).

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import {
  getRxStorageSQLite,
  getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const db = await createRxDatabase({
  name: 'mobiledb',
  storage: getRxStorageSQLite({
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
- **Sync with any backend.** The [Sync Engine](https://rxdb.info/replication.html.md) replicates with your own HTTP endpoints, GraphQL, CouchDB, Firestore, Supabase, or peer to peer over [WebRTC](https://rxdb.info/replication-webrtc.html.md). Changes that were made offline are pushed when the device is online again.
- **Observable queries.** A [query](https://rxdb.info/rx-query.html.md) can be subscribed to, and the UI updates when its result changes, also when the change comes from the sync.
- **Schema migrations.** When the schema changes, RxDB [migrates](https://rxdb.info/migration-schema.html.md) the stored documents on the device.
- **Encryption.** The [encryption plugin](https://rxdb.info/encryption.html.md) encrypts the fields you mark in the schema before they are written to the disk.
- **One codebase.** The same database code runs on iOS, Android, and the web.

## When RxDB Is Not the Right Choice

- **Native Swift or Kotlin apps.** RxDB is a JavaScript database. Use SwiftData, Core Data, or Room.
- **Only settings.** A key-value store is enough.
- **Heavy relational queries on the device.** RxDB is a document database. When the app needs joins over many tables, [use SQLite directly](https://rxdb.info/articles/plain-sqlite-vs-rxdb.html.md).
- **Faster storages on mobile.** The SQLite storage in the RxDB core is free. The faster storages for React Native and Capacitor are part of the paid [Premium Plugins](/premium/) .

## FAQ

A mobile database is a database that is embedded into a mobile app and stores the data on the device. The app reads and writes without a network request. Examples are SQLite, Room, Core Data, Realm, and RxDB.

SQLite. It ships with Android and iOS, and its authors estimate that there are over one trillion SQLite databases in active use. Room, Core Data, WatermelonDB, and PowerSync store their data in SQLite, and RxDB uses it as a storage in mobile apps.

It depends on the framework. In React Native, Expo, Capacitor, and Ionic apps, SQLite covers relational data on one device, and RxDB fits when documents have to work offline and sync with a backend. In Flutter apps, `sqflite`, Drift, and ObjectBox are the common choices, and the rxdb Dart package brings the same sync to Flutter. Apps that are online most of the time can use the SDK of their backend, like Firestore or Supabase.

The options are SQLite libraries like `expo-sqlite` and `op-sqlite` for relational data without sync, WatermelonDB when you build the sync backend yourself, PowerSync when you have Postgres and want a hosted sync service, and [RxDB](/) when you want offline documents, [observable queries](https://rxdb.info/reactivity.html.md), and a sync with your own backend. The [React Native database](https://rxdb.info/react-native-database.html.md) guide compares them in a table.

RxDB has a [WebRTC replication](https://rxdb.info/replication-webrtc.html.md) plugin that syncs devices directly with each other. It needs a signaling server to connect the peers and no server that stores the data. Ditto syncs native apps device to device over Bluetooth and local networks and is covered on the [alternatives](https://rxdb.info/alternatives.html.md) page.

There are two kinds. Cloud databases like Firestore and Supabase push changes from the server to the app while it is online. Local databases with sync, like RxDB, write to the device first, update the UI through observable queries, and replicate in the background, so the app is realtime and also works offline. See [realtime database](https://rxdb.info/articles/realtime-database.html.md).

In mobile browsers, storage is a quota and the browser can evict IndexedDB data, so a synced dataset can disappear. Native and hybrid apps avoid this by storing the data in SQLite or in the file system of the app. In both cases, sync only the data that the user needs, because the first sync of a large dataset takes time and battery on a phone.

## Follow Up

- Guides per framework: [React Native](https://rxdb.info/react-native-database.html.md), [Expo](https://rxdb.info/articles/expo-database.html.md), [Capacitor](https://rxdb.info/capacitor-database.html.md), [Ionic](https://rxdb.info/articles/ionic-database.html.md), [Flutter](https://rxdb.info/articles/flutter-database.html.md).
- Compare the storage options in [React Native Storage](https://rxdb.info/articles/react-native-storage.html.md).
- Build an app step by step: [How to Build an Offline-First React Native App with Sync](https://rxdb.info/articles/offline-first-react-native-app.html.md).
- Learn how the [Sync Engine](https://rxdb.info/replication.html.md) works.
- Start with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).
- The source code is on [GitHub](/code/).
