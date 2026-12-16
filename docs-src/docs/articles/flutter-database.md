---
title: Flutter Database - RxDB in Flutter and the Native Alternatives
slug: flutter-database.html
description: Compare Flutter database options like sqflite, Drift, ObjectBox and PowerSync, and learn how to use RxDB in Flutter with Dart streams, SQLite and sync handlers.
image: /headers/flutter-database.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';
import {Steps} from '@site/src/components/steps';

# Flutter Database - RxDB as a Database in a Flutter Application

A **Flutter database** stores the data of a Flutter app on the device, so that the app starts fast and keeps working without a connection. Most Flutter apps use a database that is written for Dart, like `sqflite`, Drift, or ObjectBox. [RxDB](https://rxdb.info/) is a local-first, NoSQL database written in TypeScript. With the [rxdb Dart package](https://pub.dev/packages/rxdb) you use it from Dart: you define [schemas](../rx-schema.md), run [queries](../rx-query.md), observe results as Dart streams, and write the pull and push handlers of the [replication](../replication.md) in Dart. Under the hood the RxDB core runs in an embedded JavaScript engine, and the data is stored in SQLite.

This page compares the Flutter database options, shows how to set up RxDB in a Flutter app, and names the limits of that setup. For other frameworks, see the [mobile database](./mobile-database.md) overview.

<RxdbLogo alt="RxDB Flutter Database" />

## A Minimal Example

```dart
import 'package:rxdb/rxdb.dart';

final myDatabase = await createRxDatabase(
  name: 'mydatabase',
  collections: {'todos': const RxCollectionCreator(schema: todoSchema)},
);

// the stream emits the current result and again on each change
myDatabase['todos'].find().$.listen((todos) => print('todos: ${todos.length}'));
```

`todoSchema` is a JSON schema as a Dart map, it is shown in full [further below](#using-rxdb-in-a-flutter-application). You do not have to write JavaScript for this, because the package ships a prebuilt RxDB bundle.

## Flutter Database Options

<CenteredImage src="../files/icons/flutter.svg" alt="Flutter" width={60} height={73} />

| Database | Written for Dart | Data model | Observable queries | Sync with a backend |
| --- | --- | --- | --- | --- |
| **sqflite** | Yes | Relational (SQL) | No | Not included |
| **Drift** | Yes | Relational, on top of SQLite | Yes | Not included |
| **ObjectBox** | Yes | Objects | Yes | ObjectBox Sync, a separate product |
| **PowerSync** | Yes | Relational, on top of SQLite | Yes | Sync service for Postgres and MongoDB |
| **Serverpod** | Yes | Relational, on top of SQLite | Yes | Built in, with a Serverpod backend |
| **RxDB** | Dart API, the core runs in an embedded JavaScript engine | JSON documents, stored in SQLite | Yes | Built in, with any backend through Dart handlers |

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
| An existing Postgres or MongoDB backend and a wish for a managed sync service | PowerSync |
| A new app where the backend is also written in Dart | Serverpod |
| Documents that must work offline and sync with your own REST, GraphQL, or WebSocket backend | RxDB |
| A web or [React Native](../react-native-database.md) app that already uses RxDB, and a Flutter app that has to share its schemas and sync logic | RxDB |

When the data stays on one device and you do not need a sync, a database that is written for Dart is the simpler choice. It has no JavaScript engine in between and each read is a direct call.

RxDB fits when you need [offline-first](../offline-first.md) sync with a backend that you control. The replication protocol with checkpoints, retries, and conflict handling is built in, and you only write the network calls.

## How RxDB Runs in Flutter

RxDB is written in TypeScript. The Dart package ships a prebuilt RxDB bundle (about `241 KB` minified) and runs it inside of QuickJS via the [fjs](https://pub.dev/packages/fjs) package, which embeds the QuickJS engine through Rust. The data is stored with the [SQLite RxStorage](../rx-storage-sqlite.md), but the SQL queries are not executed in JavaScript. They are sent to Dart and run with the [sqlite3](https://pub.dev/packages/sqlite3) package, which bundles SQLite for Android, iOS, macOS, Linux, and Windows.

Dart and JavaScript only exchange JSON strings. Each call from Dart, like `collection.insert()`, becomes a request message, and each emission of an RxJS observable, like the result of a query, becomes an event message that is added to a Dart `Stream`. Because the RxDB core is the same code as in the browser or in React Native, features like [EventReduce](https://github.com/pubkey/event-reduce), conflict handling, and the replication protocol behave the same.

- **Observable queries**: `find()`, `findOne()`, `count()`, and `findByIds()` return queries whose `$` is a Dart `Stream` that emits the current result and each change.
- **Documents**: `patch()`, `incrementalPatch()`, `modify()` with a Dart function, MongoDB-style `update()`, and `remove()`.
- **Replication**: `pull.handler`, `pull.stream`, and `push.handler` are Dart functions.
- **Schema migration**: migration strategies are Dart functions, see [schema migration](../migration-schema.md).
- **Local documents**: key-value data next to your collections, see [local documents](../rx-local-document.md).

## Using RxDB in a Flutter Application

<Steps>

### Install the package

```bash
flutter pub add rxdb
```

### Create the database

`createRxDatabase()` starts the JavaScript runtime, opens SQLite, and creates the collections. By default the SQLite files are stored in the application support directory.

```dart
import 'package:rxdb/rxdb.dart';

const todoSchema = {
  'version': 0,
  'primaryKey': 'id',
  'type': 'object',
  'properties': {
    'id': {'type': 'string', 'maxLength': 100},
    'name': {'type': 'string'},
    'done': {'type': 'boolean', 'default': false},
    'dueAt': {'type': 'string', 'format': 'date-time', 'maxLength': 30},
    'priority': {
      'type': 'integer',
      'minimum': 0,
      'maximum': 10,
      'multipleOf': 1,
    },
  },
  'required': ['id', 'name', 'done', 'dueAt'],
  'indexes': ['dueAt'],
};

final myDatabase = await createRxDatabase(
  name: 'mydatabase',
  collections: {
    'todos': const RxCollectionCreator(schema: todoSchema),
  },
);
final todos = myDatabase['todos'];
```

### Write and query documents

Queries use the same MongoDB-style (Mango) syntax as in JavaScript. Notice that `$` has to be escaped in Dart strings, which is why the operators are written as raw strings like `r'$gt'`.

```dart
await todos.insert({
  'id': 'todo1',
  'name': 'Learn RxDB',
  'done': false,
  'dueAt': '2026-01-01T10:00:00.000Z',
  'priority': 8,
});
await todos.bulkInsert([
  {
    'id': 'todo2',
    'name': 'Buy groceries',
    'done': true,
    'dueAt': '2026-01-02T09:30:00.000Z',
    'priority': 3,
  },
  {
    'id': 'todo3',
    'name': 'Set up replication',
    'dueAt': '2026-01-03T14:15:00.000Z',
    'priority': 10,
  },
]);

final importantTodos = await todos.find({
  'selector': {
    'priority': {r'$gte': 5},
  },
  'sort': [
    {'dueAt': 'asc'},
  ],
  'limit': 10,
}).exec();
// > [todo1, todo3]

final todo3 = await todos.findOne('todo3').exec();
await todo3!.incrementalPatch({'done': true});
```

### Observe the data in the UI

Each query has a `$` stream. Put it into a `StreamBuilder` and the widget re-renders when a matching document is inserted, changed, or removed. RxDB does not re-run the whole query on each write. It uses EventReduce to calculate the new result from the change event when possible.

```dart
StreamBuilder<List<RxDocument>>(
  stream: todos.find().$,
  builder: (context, snapshot) {
    final docs = snapshot.data ?? const [];
    return ListView(
      children: docs
          .map((doc) => ListTile(
                title: Text(doc.get('name')),
                trailing: IconButton(
                  icon: const Icon(Icons.delete),
                  onPressed: () => doc.remove(),
                ),
              ))
          .toList(),
    );
  },
);
```

Same goes for counts, single documents, and single fields:

```dart
todos.count().$.listen((count) => print('todos: $count'));
todos.findOne('todo1').$.listen((doc) => print(doc?.data));
todo3.get$('done').listen((done) => print('done: $done'));
todos.$.listen((event) => print('${event.operation} ${event.documentId}'));
```

</Steps>

## Syncing Data with a Backend

The [RxDB Sync Engine](../replication.md) runs inside of the JavaScript runtime. It handles checkpoints, retries, batching, and [conflicts](../transactions-conflicts-revisions.md). You only implement how documents are fetched from and sent to your backend. This is the same contract as the [HTTP replication](../replication-http.md), but the handlers are Dart functions, so the network calls use Dart packages like `http` or `web_socket_channel`.

```dart
final replication = await todos.replicate(
  replicationIdentifier: 'todos-http-sync',
  pull: ReplicationPullOptions(
    batchSize: 50,
    handler: (lastCheckpoint, batchSize) async {
      final response = await http.get(Uri.parse(
        'https://example.com/pull'
        '?checkpoint=${jsonEncode(lastCheckpoint)}&limit=$batchSize',
      ));
      final body = jsonDecode(response.body);
      return ReplicationPullResult(
        documents: List<Map<String, dynamic>>.from(body['documents']),
        checkpoint: body['checkpoint'],
      );
    },
    // Realtime changes from the server, for example via WebSocket.
    stream: serverEvents.map((event) => ReplicationPullStreamItem(
          documents: List<Map<String, dynamic>>.from(event['documents']),
          checkpoint: event['checkpoint'],
        )),
  ),
  push: ReplicationPushOptions(
    handler: (rows) async {
      final response = await http.post(
        Uri.parse('https://example.com/push'),
        body: jsonEncode(rows.map((row) => row.toJson()).toList()),
      );
      // The server returns the master state of conflicting documents.
      return List<Map<String, dynamic>>.from(jsonDecode(response.body));
    },
  ),
);

replication.error$.listen((error) => print('replication error: $error'));
await replication.awaitInitialReplication();
```

The app writes to the local database first and the replication sends the changes to your server when a connection is available. When the client was offline and comes back, call `replication.reSync()` or emit `ReplicationPullStreamItem.resync()` on the pull stream so that the pull handler runs again. When the Dart handler throws, the error is emitted in `error$` and RxDB retries after `retryTime` (default: 5 seconds).

## Schema Migration in Dart

When you change the schema, increase its `version` and add a migration strategy for the new version. The strategy gets the old document data and returns the new data, or `null` to delete the document. Let's say version `1` of the `todoSchema` makes `priority` required:

```dart
RxCollectionCreator(
  schema: todoSchemaVersion1,
  migrationStrategies: {
    1: (oldDoc) {
      oldDoc['priority'] = oldDoc['priority'] ?? 0;
      return oldDoc;
    },
  },
);
```

## Limitations

Keep these points in mind before you build on RxDB in Flutter:

- **Trial storage by default**: The package uses the free SQLite trial storage. It stores at most `500` documents, runs at most `500` operations per collection instance, does not use indexes, and does not support attachments. Reaching a limit throws the error [`SQL2`](../errors.md#SQL2) or [`SQL3`](../errors.md#SQL3). For production, switch to the premium storage as shown [below](#switching-to-the-rxdb-premium-sqlite-storage).
- **Two runtimes**: Each call crosses from Dart to JavaScript and back, and the documents are serialized to JSON on the way. Reading thousands of documents at once is slower than in a pure JavaScript app or with a database that is written for Dart. Use `limit` and observe only the data that is on screen.
- **No Flutter Web**: The package uses the native sqlite3 library and QuickJS through FFI. In a browser, use RxDB directly with the [IndexedDB storage](../rx-storage-indexeddb.md).
- **Plugins need a custom bundle**: The prebuilt bundle contains the RxDB core with local documents, migration, JSON import and export, and the update plugin. Other plugins like [encryption](../encryption.md) require you to build your own bundle, see [adding plugins to the bundle](#adding-plugins-to-the-bundle).
- **App size**: The app ships the QuickJS engine, SQLite, and the RxDB bundle.

## Testing Flutter Apps that Use RxDB

For unit tests on a machine without a device, run RxDB in a Node.js child process and keep SQLite in memory. The tests of the rxdb Dart package run this way in CI, and the same test suite also runs with QuickJS in a Linux desktop build of the [example app](https://github.com/pubkey/rxdb/tree/master/examples/flutter).

```dart
final db = await createRxDatabase(
  name: 'testdb',
  runtime: NodeJsRuntime(),
  jsBundle: File('path/to/rxdb-flutter.js').readAsStringSync(),
  inMemory: true,
);
```

## Advanced Setup with Custom JavaScript Bundles

### Switching to the RxDB Premium SQLite Storage

For production apps, switch to the [RxDB Premium <PremiumIcon />](/premium/) SQLite storage. Because the SQL is executed in Dart, the premium storage uses the same `getSQLiteBasicsFlutter()` adapter as the trial storage. The premium code cannot ship inside the public Dart package, so you build a small JavaScript bundle that contains it and point `createRxDatabase()` to that bundle. Everything else in your Dart code stays the same: schemas, queries, and replication handlers do not change. Switching storages is a configuration change, not a rewrite.

<Steps>

### Install RxDB and RxDB Premium

Create a folder like `rxdb-bundle/` next to your Flutter project and install the npm packages. The `rxdb` npm version MUST be the same as the version of the rxdb Dart package, because the bridge between Dart and JavaScript is versioned. Otherwise calls fail with the error [`FL2`](../errors.md#FL2).

```bash
npm init -y
npm install rxdb@17.7.2 rxdb-premium@17.7.2 esbuild --save-exact
```

### Start the bridge with the premium storage

Create `rxdb-bundle/index.js`. The `storage` option replaces the trial storage, all other database options are still set from Dart.

```ts
import {
    startRxDBFlutterBridge,
    getSQLiteBasicsFlutter
} from 'rxdb/plugins/flutter';
import { getRxStoragePremiumSQLite } from 'rxdb-premium/plugins/storage-sqlite';

startRxDBFlutterBridge({
    storage: getRxStoragePremiumSQLite({
        sqliteBasics: getSQLiteBasicsFlutter()
    })
});
```

### Bundle it into a Flutter asset

```bash
npx esbuild index.js --bundle --minify --format=iife \
  --platform=neutral --main-fields=module,main --target=es2020 \
  --define:process.env.NODE_ENV='"production"' \
  --outfile=../assets/rxdb-premium.js
```

Add the file to the assets in the `pubspec.yaml` of your app:

```yaml
flutter:
  assets:
    - assets/rxdb-premium.js
```

### Use the bundle in Dart

```dart
final myDatabase = await createRxDatabase(
  name: 'mydatabase',
  jsBundleAsset: 'assets/rxdb-premium.js',
  collections: {
    'todos': const RxCollectionCreator(schema: todoSchema),
  },
);
```

</Steps>

Keep in mind that the bundle has to be rebuilt each time you update the rxdb Dart package.

### Adding Plugins to the Bundle

The same approach works to add other RxDB plugins, for example [encryption](../encryption.md) or [key compression](../key-compression.md). Pass a `createDatabase` function to `startRxDBFlutterBridge()` instead of `storage`, and create the database there with the plugins you need. Use `helpers.storage` as the storage and set `hashFunction: flutterHashSha256`, because QuickJS has no `crypto.subtle`.

## FAQ

<Faq>
<FaqItem question="What is the best local-first database for Flutter apps?">

It depends on your backend. Drift and ObjectBox are written for Dart and store data on the device. PowerSync and Serverpod add a sync with their own backend. **[RxDB](../rx-database.md)** fits when documents have to work offline and sync with a backend that you control, because you write the pull and push handlers in Dart and RxDB handles checkpoints, retries, and conflicts.

</FaqItem>
<FaqItem question="Does RxDB have a Dart SDK?">

Yes. The [rxdb package on pub.dev](https://pub.dev/packages/rxdb) has a Dart API for databases, collections, queries, documents, and replication. The RxDB core itself is not rewritten in Dart. It runs in an embedded QuickJS engine, and the Dart package forwards the calls as JSON messages.

</FaqItem>
<FaqItem question="Can I use RxDB in Flutter without writing JavaScript?">

Yes. The rxdb Dart package ships a prebuilt JavaScript bundle and all APIs are available in Dart. Schemas, queries, migration strategies, and the [replication](../replication.md) handlers are written in Dart. You only need JavaScript when you want to add plugins or use the premium SQLite storage.

</FaqItem>
<FaqItem question="Can I use the RxDB Premium SQLite storage in Flutter?">

Yes. Build a JavaScript bundle that calls `startRxDBFlutterBridge()` with the premium `getRxStoragePremiumSQLite()` storage and pass it to `createRxDatabase()` with `jsBundleAsset`. The premium storage uses the same `getSQLiteBasicsFlutter()` adapter, so the data is still stored with the sqlite3 package in Dart. Your **[RxDB](../rx-database.md)** code in Dart does not change.

</FaqItem>
<FaqItem question="Which platforms does the RxDB Flutter package support?">

Android, iOS, macOS, Linux, and Windows. Flutter Web is not supported because the package uses the native sqlite3 library and QuickJS through FFI. In a browser you can use **[RxDB](../rx-database.md)** directly with the [IndexedDB storage](../rx-storage-indexeddb.md).

</FaqItem>
</Faq>

## Follow Up

- Compare the options for other frameworks in the [mobile database](./mobile-database.md) overview.
- Guides for JavaScript-based mobile frameworks: [React Native](../react-native-database.md), [Expo](./expo-database.md), [Capacitor](../capacitor-database.md), [Ionic](./ionic-database.md).
- Learn the query syntax in the [RxQuery documentation](../rx-query.md).
- Read how the [Sync Engine](../replication.md) handles checkpoints and conflicts.
- Start with the [RxDB Quickstart](../quickstart.md).
- The [example Flutter app](https://github.com/pubkey/rxdb/tree/master/examples/flutter) shows a full app with a reactive list and integration tests.
- If RxDB helps your project, leave a star ⭐ on [GitHub](/code/).
