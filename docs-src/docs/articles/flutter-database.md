---
title: Flutter Database - RxDB in Flutter and the Native Alternatives
slug: flutter-database.html
description: Compare Flutter database options like sqflite, Drift, ObjectBox and PowerSync, and learn how RxDB runs in a Flutter app through a JavaScript runtime.
image: /headers/flutter-database.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Flutter Database - RxDB as a Database in a Flutter Application

A **Flutter database** stores the data of a Flutter app on the device, so that the app starts fast and keeps working without a connection. Most Flutter apps use a database that is written for Dart, like `sqflite`, Drift, or ObjectBox. [RxDB](https://rxdb.info/) is a JavaScript database. It runs in Flutter only inside of a JavaScript runtime, and that integration is experimental.

This page compares the Flutter database options, explains how RxDB runs in a Flutter app, and names the limits of that setup. For other frameworks, see the [mobile database](./mobile-database.md) overview.

<RxdbLogo alt="RxDB Flutter Database" />

## Flutter Database Options

<CenteredImage src="../files/icons/flutter.svg" alt="Flutter" width={60} height={73} />

| Database | Written for Dart | Data model | Observable queries | Sync with a backend |
| --- | --- | --- | --- | --- |
| **sqflite** | Yes | Relational (SQL) | No | Not included |
| **Drift** | Yes | Relational, on top of SQLite | Yes | Not included |
| **ObjectBox** | Yes | Objects | Yes | ObjectBox Sync, a separate product |
| **PowerSync** | Yes | Relational, on top of SQLite | Yes | Sync service for Postgres and MongoDB |
| **Serverpod** | Yes | Relational, on top of SQLite | Yes | Built in, with a Serverpod backend |
| **RxDB** | No, runs in a JavaScript runtime | JSON documents | Yes | Built in, with any backend |

Notes on the rows, with sources checked on December 15, 2026:

- **sqflite** is the SQLite plugin for Flutter. You write SQL strings and get rows back ([pub.dev](https://pub.dev/packages/sqflite)).
- **Drift** generates typed Dart code for your tables and turns queries into streams that emit again when the data changes ([docs](https://drift.simonbinder.eu/)).
- **ObjectBox** stores Dart objects directly and sells its sync as a separate product ([pub.dev](https://pub.dev/packages/objectbox)).
- **PowerSync** pairs a local SQLite database with a sync service for Postgres and MongoDB ([overview](https://docs.powersync.com/intro/powersync-overview)).
- **Serverpod** is a backend framework written in Dart. Since version 4.2 it syncs a SQLite database in the app with the Postgres database of a Serverpod server ([release post](https://serverpod.dev/blog/serverpod-4-2)).

## How to Pick a Flutter Database

| Your situation | Good fit |
| --- | --- |
| Relational data that stays on one device | `sqflite` or Drift |
| Dart objects with fast reads and writes on one device | ObjectBox |
| An existing Postgres or MongoDB backend and a wish for a sync service | PowerSync |
| A new app where the backend is also written in Dart | Serverpod |
| A web or [React Native](../react-native-database.md) app that already uses RxDB, and a Flutter app that has to share its schemas and sync logic | RxDB |

When your app is written only in Flutter, pick a database that is written for Dart. RxDB is not the best choice there.

RxDB fits when your data layer already exists in JavaScript and you do not want to write it a second time.

## How RxDB Runs in Flutter

RxDB is written in TypeScript and compiled to JavaScript. Flutter runs Dart, so RxDB needs a JavaScript engine inside of the app. The [flutter_qjs](https://pub.dev/packages/flutter_qjs) library spawns a QuickJS runtime, RxDB runs in that runtime, and a Dart package sends commands to it and receives the change events.

On the Dart side this looks like a normal database:

```dart
import 'package:rxdb/rxdb.dart';

// start the JavaScript runtime and connect to the database
RxDatabase myDatabase = await getRxDatabase('javascript/dist/index.js', 'mydb');
RxCollection collection = myDatabase.getCollection('todos');

// subscribe to a query, it emits again on each change
collection.find({}).$().listen((results) {
    print('todos: ${results.length}');
});
```

The query is an [observable query](../rx-query.md). When a document is inserted or removed, the stream emits the new results and your widget can render them.

### Limitations

The Flutter integration is experimental. Keep these points in mind before you build on it:

- **The storage was removed**: The integration persists data through the [LokiJS RxStorage](../rx-storage-lokijs.md). That storage was removed in [RxDB 16](../releases/16.0.0.md) because LokiJS is no longer maintained. The code on this page works with RxDB 15 and older.
- **Not updated for newer versions**: The example was not ported to RxDB 16 or newer. A storage for these versions has to run in QuickJS without browser APIs. The [Memory RxStorage](../rx-storage-memory.md) has no such dependency but loses the data when the app is closed, so persistence requires you to write your own [RxStorage](../rx-storage.md).
- **All data is one string**: The storage adapter writes the whole database as a single string into [shared_preferences](https://pub.dev/packages/shared_preferences). This works for small datasets and gets slower with each document that is added, because each save writes everything again.
- **Old Dart only**: The Dart package requires a Dart SDK below `3.0.0`, and the last release of `flutter_qjs` is from May 19, 2022.
- **Small API**: The Dart package covers `insert()`, `find()`, `exec()`, the `$` stream of a query, and `remove()`. [Replication](../replication.md), [encryption](../encryption.md), and all other plugins have to be set up in the JavaScript file.
- **Not on pub.dev**: You install the Dart package from the file system of your RxDB npm installation.
- **Two runtimes**: Each call crosses from Dart to JavaScript and back, and the documents are serialized to JSON on the way.

If you need a missing part, you are expected to make a pull request.

## Using RxDB in a Flutter Application

The following steps are the same as in the [Flutter example](https://github.com/pubkey/rxdb/tree/master/examples/flutter) in the RxDB repository.

### 1. Create the Database in JavaScript

At first, create a JavaScript file that creates your [RxDatabase](../rx-database.md). The function `setFlutterRxDatabaseConnector()` starts the connector that Flutter uses to communicate with the database.

```javascript
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStorageLoki
} from 'rxdb/plugins/storage-lokijs';
import {
    setFlutterRxDatabaseConnector,
    getLokijsAdapterFlutter
} from 'rxdb/plugins/flutter';

// do all database creation stuff in this method.
async function createDB(databaseName) {
    // create the RxDatabase
    const myDatabase = await createRxDatabase({
        // the database.name is variable so we can change it on the flutter side
        name: databaseName,
        storage: getRxStorageLoki({
            adapter: getLokijsAdapterFlutter()
        }),
        multiInstance: false
    });
    await myDatabase.addCollections({
        todos: {
            schema: {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    done: {
                        type: 'boolean',
                        default: false
                    },
                    dueAt: {
                        type: 'string',
                        format: 'date-time',
                        maxLength: 30
                    }
                },
                indexes: ['dueAt'],
                required: ['id', 'name', 'done', 'dueAt']
            }
        }
    });
    return myDatabase;
}

// start the connector so that flutter can communicate with the JavaScript process
setFlutterRxDatabaseConnector(
    createDB
);
```

### 2. Bundle the JavaScript

QuickJS loads a single file, so you have to bundle the code. The example does that with webpack and writes the result to `javascript/dist/index.js`. To make that file available at runtime, add it to the assets in your `pubspec.yaml`:

```yaml
flutter:
  assets:
    - javascript/dist/index.js
```

### 3. Add the Dart Package

The `rxdb` Dart package is not published on pub.dev. Install it from the file system instead:

```yaml
# inside of pubspec.yaml
dependencies:
  rxdb:
    path: path/to/your/node_modules/rxdb/src/plugins/flutter/dart
```

### 4. Use the Database in Dart

Now you can connect to the JavaScript runtime from your Dart code. For reference, check out the `lib/main.dart` file of the example.

```dart
import 'package:rxdb/rxdb.dart';

// start the JavaScript runtime and connect to the database
RxDatabase myDatabase = await getRxDatabase('javascript/dist/index.js', databaseName);

// get a collection
RxCollection collection = myDatabase.getCollection('todos');

// insert a document
RxDocument document = await collection.insert({
    'id': 'todo1',
    'name': 'Learn RxDB',
    'done': false,
    'dueAt': '2026-01-01T10:00:00.000Z'
});

// create a query
RxQuery query = collection.find({});

// subscribe to the query results
List<RxDocument> documents = [];
query.$().listen((results) {
    setState(() {
        documents = results;
    });
});

// remove a document
await document.remove();
```

## Syncing Data with a Backend

The [RxDB Sync Engine](../replication.md) runs inside of the JavaScript runtime, which means you start it in the JavaScript file and not in Dart. The app writes to the local database first and the replication sends the changes to your server when a connection is available. This is the [offline-first](../offline-first.md) approach, and it works with any backend that implements the [HTTP replication](../replication-http.md) endpoints.

Because QuickJS has no `fetch()` and no WebSocket API, you have to provide the network calls from the Dart side. This is not part of the Dart package today.

## FAQ

<Faq>
<FaqItem question="What is the best local-first database for Flutter apps?">

It depends on your backend. Drift and ObjectBox are written for Dart and store data on the device. PowerSync and Serverpod add a sync with a backend. RxDB runs in Flutter only through a JavaScript runtime, which is why it fits when you already have an RxDB data layer in a web or React Native app that you want to reuse.

</FaqItem>
<FaqItem question="Does RxDB have a native Dart SDK?">

No. RxDB targets JavaScript and TypeScript runtimes like the browser, Node.js, Electron, Capacitor, and React Native. In Flutter it runs inside of a QuickJS runtime, and a small Dart package forwards the calls.

</FaqItem>
<FaqItem question="Can I use the current RxDB version in Flutter?">

No, not out of the box. The Flutter integration stores data through the LokiJS RxStorage, which was removed in RxDB 16, and the example was not ported to newer versions. The code on this page works with RxDB 15 and older.

</FaqItem>
</Faq>

## Follow Up

- Compare the options for other frameworks in the [mobile database](./mobile-database.md) overview.
- Guides for JavaScript-based mobile frameworks: [React Native](../react-native-database.md), [Expo](./expo-database.md), [Capacitor](../capacitor-database.md), [Ionic](./ionic-database.md).
- Learn how the [Sync Engine](../replication.md) works.
- Start with the [RxDB Quickstart](../quickstart.md).
- The source code of the example is on [GitHub](https://github.com/pubkey/rxdb/tree/master/examples/flutter).
