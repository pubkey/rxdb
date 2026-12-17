# IndexedDB in Angular - Offline-First Apps with RxDB

> How to use IndexedDB in an Angular app. See what the raw IndexedDB API lacks and how RxDB adds reactive queries, schemas, encryption and sync on top of it.

import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_BROWSER, PERFORMANCE_METRICS } from '@site/src/components/performance-data';

import {Tabs} from '@site/src/components/tabs';
import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Build Smarter Offline-First Angular Apps: How RxDB Beats IndexedDB Alone

In modern web applications, offline capabilities and fast interactions are crucial. IndexedDB, the [browser](https://rxdb.info/articles/browser-database.html.md)'s built-in database, allows you to store data locally, making your Angular application more robust and responsive. However, IndexedDB can be cumbersome to work with directly. That's where RxDB (Reactive Database) shines. In this article, we'll walk you through how to utilize IndexedDB in your Angular project using [RxDB](https://rxdb.info/) as a convenient abstraction layer.

## What Is IndexedDB?
[IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) is a low-level JavaScript API for client-side storage of large amounts of structured data. It allows you to create key-value or object store-based data storage right in the user's browser. IndexedDB supports transactions and indexing but lacks a robust query API and can be complex to use due to its callback-based nature.

![Angular IndexedDB](../files/icons/angular.svg)&nbsp;&nbsp;&nbsp;![IndexedDB Angular](../files/icons/indexeddb.svg)

## Why Use IndexedDB in Angular

- [Offline-First](https://rxdb.info/offline-first.html.md)/[Local-First](https://rxdb.info/articles/local-first-future.html.md): If your app needs to function with limited or no internet connectivity, IndexedDB provides a reliable local storage layer. Users can continue using the application offline, and data can sync when the connection is restored.

- **Performance**: Local data access comes with [near-zero latency](https://rxdb.info/articles/zero-latency-local-first.html.md), removing the need for constant server requests and eliminating most loading spinners.

- **Easier to Implement**: By replicating all necessary data to the client once, you avoid implementing numerous backend endpoints for each user interaction.

- **Scalability**: Local data queries remove processing load from your servers and reduce bandwidth usage by handling queries on the client side.

## Why Using Plain IndexedDB is a Problem

Despite the advantages, directly working with IndexedDB has several drawbacks:

- **Callback-Based**: IndexedDB was originally designed around a callback-based API, which can be unwieldy compared to modern Promise or RxJS-based flows.

- **Difficult to Implement**: IndexedDB is often described as a "low-level" API. It's more suitable for library authors rather than application developers who simply need a robust local store.

- **Rudimentary Query API**: Complex or dynamic queries are cumbersome with IndexedDB's basic get/put approach and limited indexes.

- **TypeScript Support**: Maintaining strong TypeScript types for all document structures is not straightforward with IndexedDB's untyped object stores.

- **No Observable API**: IndexedDB cannot directly emit live data changes. With RxDB, you can subscribe to changes on a collection or even a single document field.

- **Cross-Tab Synchronization**: Handling concurrent data changes across multiple browser tabs is difficult in IndexedDB. RxDB has built-in multi-tab support that keeps all tabs in sync.

- **Advanced Features Missing**: IndexedDB lacks built-in support for [encryption](https://rxdb.info/encryption.html.md), compression, or other advanced data management features.

- **Browser-Only**: IndexedDB works in the browser but not in environments like [React Native](https://rxdb.info/react-native-database.html.md) or [Electron](https://rxdb.info/electron-database.html.md). RxDB offers storage adapters to seamlessly reuse the same code on different platforms.

## Set Up RxDB in Angular

### Installing RxDB

You can [install RxDB](https://rxdb.info/install.html.md) into your Angular application via npm:

```bash
npm install rxdb --save
```

### Patch Change Detection with zone.js

RxDB creates RxJS observables outside of Angular's zone, meaning Angular won't automatically trigger change detection when new data arrives. You must patch RxJS with zone.js:

```ts
//> app.component.ts
/**
 * IMPORTANT: RxDB creates rxjs observables outside of Angular's zone
 * So you have to import the rxjs patch to ensure change detection works correctly.
 * @link https://www.bennadel.com/blog/
 * 3448-binding-rxjs-observable-sources-
 * outside-of-the-ngzone-in-angular-6-0-2.htm
 */
import 'zone.js/plugins/zone-patch-rxjs';
```

### Create a Database and Collections

RxDB supports multiple storage options. The free and simple approach is using the [localstorage-based](https://rxdb.info/rx-storage-localstorage.html.md) storage. For higher performance, there's a premium plain [IndexedDB storage](https://rxdb.info/rx-storage-indexeddb.html.md).

```ts
import { createRxDatabase } from 'rxdb/plugins/core';

// Define your schema
const todoSchema = {
  title: 'todo schema',
  version: 0,
  description: 'Describes a todo in your app',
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
    },
    priority: {
      type: 'integer',
      minimum: 0,
      maximum: 10,
      multipleOf: 1
    }
  },
  required: ['id', 'name', 'done', 'dueAt', 'priority'],
  indexes: ['dueAt']
};
```

### Localstorage

```ts
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
export async function initDB() {
  // Create a database
  const db = await createRxDatabase({
    name: 'mydatabase', // the name of the database
    storage: getRxStorageLocalstorage()
  });

  // Add collections
  await db.addCollections({
    todos: {
      schema: todoSchema
    }
  });

  return db;
}
```

### IndexedDB

```ts
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';
export async function initDB() {
  // Create a database
  const db = await createRxDatabase({
    name: 'mydatabase', // the name of the database
    storage: getRxStorageIndexedDB()
  });

  // Add collections
  await db.addCollections({
    todos: {
      schema: todoSchema
    }
  });

  return db;
}
```

It's recommended to encapsulate database creation logic in an Angular service, such as in a DatabaseService. A full example is available in [RxDB's Angular example](https://github.com/pubkey/rxdb/blob/master/examples/angular/src/app/services/database.service.ts).

### CRUD Operations

Once your database is initialized, you can perform all CRUD operations:

```ts
// insert
await db.todos.insert({
  id: 'todo1',
  name: 'Buy groceries',
  done: false,
  dueAt: '2026-03-01T10:00:00.000Z',
  priority: 2
});

// bulk insert
await db.todos.bulkInsert([
  {
    id: 'todo2',
    name: 'Write report',
    done: false,
    dueAt: '2026-03-02T09:00:00.000Z',
    priority: 8
  },
  {
    id: 'todo3',
    name: 'Call the dentist',
    done: true,
    dueAt: '2026-02-20T14:00:00.000Z',
    priority: 5
  }
]);

// find and findOne
const todos = await db.todos.find().exec();
const report = await db.todos.findOne({ selector: { name: 'Write report' } }).exec();

// update
const reportDoc = await db.todos.findOne('todo2').exec();
await reportDoc.patch({ done: true });

// delete
const dentistDoc = await db.todos.findOne('todo3').exec();
await dentistDoc.remove();
```

## Reactive Queries and Live Updates

A key benefit of RxDB is reactivity. You can subscribe to changes and have your UI automatically reflect updates in [real time](https://rxdb.info/articles/realtime-database.html.md) even across browser tabs.

### With RxJS Observables and Async Pipes

In Angular, you can display this data with the `AsyncPipe`:

```ts
constructor(private dbService: DatabaseService) {
  this.todos$ = this.dbService.db.todos.find({
    selector: {},
    sort: [{ dueAt: 'asc' }]
  }).$;
}
```

```html
<ul>
  <li *ngFor="let todo of todos$ | async">
    {{ todo.name }}
  </li>
</ul>
```

### With Angular Signals

Angular Signals are a newer approach for reactivity. RxDB supports them via a [custom reactivity](https://rxdb.info/reactivity.html.md) factory, which is described step by step in the guide on [using RxDB with Angular](https://rxdb.info/angular.html.md). You can convert RxJS Observables to Signals using Angular's `toSignal`:

```ts
import { RxReactivityFactory } from 'rxdb/plugins/core';
import { Signal, untracked, Injector } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';

export function createReactivityFactory(
  injector: Injector
): RxReactivityFactory<Signal<any>> {
  return {
    fromObservable(observable$, initialValue) {
      return untracked(() =>
        toSignal(observable$, {
          initialValue,
          injector,
          rejectErrors: true
        })
      );
    }
  };
}
```

Pass this factory when creating your [RxDatabase](https://rxdb.info/rx-database.html.md):

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { inject, Injector } from '@angular/core';

const database = await createRxDatabase({
    name: 'mydb',
    storage: getRxStorageLocalstorage(),
    reactivity: createReactivityFactory(inject(Injector))
});
```

Use the double-dollar sign (`$$`) to get a `Signal` instead of an `Observable`:

```ts
const todosSignal = database.todos.find().$$;
```

```html
<ul>
  <li *ngFor="let todo of todosSignal()">
    {{ todo.name }}
  </li>
</ul>
```

## Angular IndexedDB Example with RxDB

A comprehensive example of RxDB in an Angular application is available in the [RxDB GitHub repository](https://github.com/pubkey/rxdb/tree/master/examples/angular). It demonstrates [database](https://rxdb.info/articles/angular-database.html.md) creation, queries, and Angular integration using best practices.

## Advanced RxDB Features

Beyond simple CRUD and local data storage, RxDB supports:

- **[Replication](https://rxdb.info/replication.html.md)**: Sync your local data with a remote database. Learn more at [RxDB Replication](https://rxdb.info/replication.html).

- **Data Migration on Schema Changes**: RxDB supports automatic or manual schema migrations to manage backward-compatibility and evolve your data structure. See [RxDB Migration](https://rxdb.info/migration-schema.html).

- **Encryption**: Easily encrypt sensitive data at rest. See [RxDB Encryption](https://rxdb.info/encryption.html).

- **Compression**: Reduce storage and bandwidth usage using [key compression](https://rxdb.info/key-compression.html.md). Learn more at [RxDB Key Compression](https://rxdb.info/key-compression.html).

## Limitations of IndexedDB

While IndexedDB works well for many use cases, it does have a few constraints:

- **Potentially Slow**: While adequate for most use cases, IndexedDB performance can degrade for very large datasets. More details at RxDB [Slow IndexedDB](https://rxdb.info/slow-indexeddb.html.md).

- **Storage Limits**: Browsers may cap the amount of data you can store in IndexedDB. For more info, see [Local Storage Limits of IndexedDB](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md).

## Alternatives to IndexedDB

Depending on your needs, you might explore:

- **Origin Private File System (OPFS)**: A newer [browser storage](https://rxdb.info/articles/browser-storage.html.md) mechanism that can offer better performance. RxDB supports [OPFS storage](https://rxdb.info/rx-storage-opfs.html.md).

- **SQLite**: When building a mobile or hybrid app (e.g., with [Capacitor](https://rxdb.info/capacitor-database.html.md) or [Ionic](https://rxdb.info/articles/ionic-database.html.md)), you can use SQLite locally. See [RxDB with SQLite](https://rxdb.info/rx-storage-sqlite.html.md).

## Performance comparison with other browser storages
Here is a [performance overview](https://rxdb.info/rx-storage-performance.html.md) of the various browser based storage implementation of RxDB:

## FAQ

In the browser, IndexedDB is built in and needs no download, while SQLite has to be loaded as a WebAssembly file of [about 938.9 kB](https://sqlite.org/download.html). In a Capacitor or Ionic app, native SQLite is the better storage. With RxDB the choice is a configuration option: the same Angular code runs on the [IndexedDB storage](https://rxdb.info/rx-storage-indexeddb.html.md) in the browser and on the [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md) in a hybrid app. The [Angular database](https://rxdb.info/articles/angular-database.html.md#angular-vs-sqlite) page compares Angular with SQLite in detail.

You should avoid interacting with the raw IndexedDB callback API inside Angular components. Instead, you wrap IndexedDB in a reactive abstraction like **[RxDB](https://rxdb.info)**. RxDB seamlessly translates IndexedDB data changes into standard RxJS Observables. By configuring a custom reactivity factory with `toSignal` from `@angular/core/rxjs-interop`, you can extract pure Angular Signals straight from local IndexedDB queries, guaranteeing extremely fast and fully reactive UI renders.

## Follow Up

Continue your deep dive into RxDB with official quickstart guides and star the repository on GitHub to stay updated.

- **RxDB Quickstart**: Get started quickly with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).

- **RxDB GitHub**: Explore the source, open issues, and star ⭐ the project at [RxDB GitHub Repo](https://github.com/pubkey/rxdb).

By combining IndexedDB's local storage with RxDB's powerful features, you can build performant, robust, and offline-capable Angular applications. RxDB takes care of the lower-level complexities, letting you focus on delivering a great user experience-online or off.
