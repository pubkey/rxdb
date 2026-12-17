# IndexedDB Database in Vue Apps - The Power of RxDB

> Learn how RxDB simplifies IndexedDB in Vue, offering reactive queries, offline-first capabilities, encryption, compression, and effortless integration.

import {Faq, FaqItem} from '@site/src/components/faq';
import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_BROWSER, PERFORMANCE_METRICS } from '@site/src/components/performance-data';
import {CenteredImage} from '@site/src/components/centered-image';



Building robust, [offline-capable](https://rxdb.info/offline-first.html.md) Vue applications often involves leveraging [browser storage](https://rxdb.info/articles/browser-storage.html.md) solutions to manage data. IndexedDB is one such powerful tool, but its raw API can be challenging to work with directly. RxDB abstracts away much of IndexedDB's complexity, providing a more developer-friendly experience. In this article, we'll explore what IndexedDB is, why it's beneficial in Vue applications, the challenges of using plain IndexedDB, and how [RxDB](https://rxdb.info/) can simplify your development process while adding advanced features.

## What is IndexedDB?

[IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) is a low-level API for storing significant amounts of structured data in the browser. It provides a transactional database system that can store key-value pairs, complex objects, and more. This storage engine is asynchronous and supports advanced data types, making it suitable for offline storage and complex web applications.

![Vue IndexedDB](/files/icons/vuejs.svg)&nbsp;&nbsp;&nbsp;![IndexedDB Vue](/files/icons/indexeddb.svg)

## Why Use IndexedDB in Vue

When building Vue applications, IndexedDB can play a crucial role in enhancing both performance and user experience. Here are some reasons to consider using IndexedDB:

- **Offline-First / Local-First**: By storing data locally, your application remains functional even without an internet connection.
- **Performance**: Using local data means [zero latency](https://rxdb.info/articles/zero-latency-local-first.html.md) and no loading spinners, as data doesn't need to be fetched over a network.
- **Easier Implementation**: Replicating all data to the client once is often simpler than implementing multiple endpoints for each user interaction.
- **Scalability**: Local data reduces server load because queries run on the client side, decreasing server bandwidth and processing requirements.

## Why To Not Use Plain IndexedDB

While IndexedDB itself is powerful, its native API comes with several drawbacks for everyday application developers:

- **Callback-Based API**: IndexedDB was originally designed around callbacks rather than modern Promises, making asynchronous code more cumbersome.
- **Complexity**: IndexedDB is low-level, intended for library developers rather than for app developers who just want to store and query data easily.
- **Basic Query API**: Its rudimentary query capabilities limit how you can efficiently perform complex queries. Libraries like RxDB offer more advanced querying and indexing.
- **TypeScript Support**: Ensuring good [TypeScript support](https://rxdb.info/tutorials/typescript.html.md) with IndexedDB is challenging, especially when trying to maintain schema consistency.
- **Lack of Observable API**: IndexedDB doesn't provide an observable API out of the box, making it hard to automatically update your Vue app in real time. RxDB solves this by enabling you to [observe queries](https://rxdb.info/rx-query.html.md#observe) or specific documents.
- **Cross-Tab Communication**: Managing cross-tab updates in plain IndexedDB is difficult. RxDB handles this seamlessly - changes in one tab automatically affect observed data in others.
- **Missing Advanced Features**: Features like [encryption](https://rxdb.info/encryption.html.md) or [compression](https://rxdb.info/key-compression.html.md) aren't built into IndexedDB, but they are available via RxDB.
- **Limited Platform Support**: IndexedDB is browser-only. RxDB offers [swappable storages](https://rxdb.info/rx-storage.html.md) so you can reuse the same data layer code in mobile or desktop environments.

## Set up RxDB in Vue

Setting up RxDB with Vue is straightforward. It abstracts IndexedDB complexities and adds a layer of powerful features over it.

### Installing RxDB

First, install RxDB (and RxJS) from npm:

```bash
npm install rxdb rxjs --save
```

### Create a Database and Collections

RxDB provides two main storage options:

- The free [LocalStorage-based storage](https://rxdb.info/rx-storage-localstorage.html.md)
- The premium plain [IndexedDB-based storage](https://rxdb.info/rx-storage-indexeddb.html.md), offering faster [performance](https://rxdb.info/rx-storage-performance.html.md)

Below is an example of setting up a simple RxDB database using the localstorage-based storage in a Vue app:

```ts
// db.ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

export async function initDB() {
  const db = await createRxDatabase({
    name: 'tododb',           // the name of the database
    storage: getRxStorageLocalstorage()
  });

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
      note: {
        type: 'string'
      }
    },
    required: ['id', 'name']
  };

  // add collections
  await db.addCollections({
    todos: {
      schema: todoSchema
    }
  });

  return db;
}
```

### CRUD Operations

Once your database is initialized, you can perform all CRUD operations:

```ts
// insert
await db.todos.insert({
    id: 'todo1',
    name: 'Learn RxDB'
});

// bulk insert
await db.todos.bulkInsert([
  { id: 'todo2', name: 'Buy groceries', note: 'Milk, eggs, bread' },
  { id: 'todo4', name: 'Clean the kitchen' }
]);

// find and findOne
const todos = await db.todos.find().exec();
const todo1 = await db.todos.findOne({ selector: { name: 'Learn RxDB' } }).exec();

// update
const doc = await db.todos.findOne({ selector: { name: 'Buy groceries' } }).exec();
await doc.patch({ note: 'Milk, eggs, bread, butter' });

// delete
const kitchenDoc = await db.todos
  .findOne({ selector: { name: 'Clean the kitchen' } })
  .exec();
await kitchenDoc.remove();
```

## Reactive Queries and Live Updates

RxDB excels in providing reactive data capabilities, ideal for [real-time applications](https://rxdb.info/articles/realtime-database.html.md). Subscribing to queries automatically updates your Vue components when underlying data changes - even across [browser](https://rxdb.info/articles/browser-database.html.md) tabs.

### Using RxJS Observables with Vue 3 Composition API

Here's an example of a Vue component that subscribes to live data updates:

```html
<template>
  <div>
    <h2>Todo List</h2>
    <ul>
      <li v-for="todo in todos" :key="todo.id">
        <strong>{{ todo.name }}</strong> - {{ todo.note }}
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { initDB } from '@/db';

const todos = ref<any[]>([]);

onMounted(async () => {
  const db = await initDB();
  // create an observable query
  const query = db.todos.find();

  // subscribe to the query
  query.$.subscribe((newTodos: any[]) => {
    todos.value = newTodos;
  });
});
</script>
```

This component subscribes to the collection's changes, [updating the UI](https://rxdb.info/articles/optimistic-ui.html.md) automatically whenever the underlying data changes in any browser tab.

### Using Vue Signals

If you're exploring Vue's reactivity transforms or signals, RxDB also offers [custom reactivity factories](https://rxdb.info/reactivity.html.md) ([premium plugins](/premium/) are required). This allows queries to emit data as signals instead of traditional Observables. The [Vue integration guide](https://rxdb.info/vue.html.md) shows how to render queries as Vue refs.

```ts
const todosSignal = db.todos.find().$$; // $$ indicates a reactive result

```
With this, in your Vue template or script, you can directly read from todosSignal()

```html
<template>
  <div>
    <h2>Todo List</h2>
    <ul>
      <!-- we read todosSignal.value which is always up to date -->
      <li v-for="todo in todosSignal.value" :key="todo.id">
        <strong>{{ todo.name }}</strong> - {{ todo.note }}
      </li>
    </ul>
  </div>
</template>
```

## Vue IndexedDB Example with RxDB

A comprehensive example of using RxDB within a Vue application can be found in the [RxDB GitHub repository](https://github.com/pubkey/rxdb/tree/master/examples/vue). This repository contains sample applications, showcasing best practices and demonstrating how to integrate RxDB for various use cases.

## Advanced RxDB Features
RxDB offers many advanced features that extend beyond basic data storage:

- [RxDB Replication](https://rxdb.info/replication.html.md): Synchronize local data with remote databases seamlessly.

- [Data Migration](https://rxdb.info/migration-schema.html.md): Handle schema changes gracefully with automatic data migrations.

- [Encryption](https://rxdb.info/encryption.html.md): Secure your data with built-in encryption capabilities.

- [Compression](https://rxdb.info/key-compression.html.md): Optimize storage using key compression.

## Limitations of IndexedDB

While IndexedDB is powerful, it has some inherent limitations:

- Performance: IndexedDB can be slow under certain conditions. Read more: [Slow IndexedDB](https://rxdb.info/slow-indexeddb.html.md)
- [Storage Limits](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md): Browsers impose limits on how much data can be stored. See: [Browser storage limits](https://rxdb.info/articles/localstorage-indexeddb-cookies-opfs-sqlite-wasm.html.md#storage-size-limits).

## Alternatives to IndexedDB

Depending on your application's requirements, there are [alternative storage solutions](https://rxdb.info/rx-storage.html.md) to consider:

- **Origin Private File System (OPFS)**: A newer API that can offer better performance. RxDB supports OPFS as well. More info: [RxDB OPFS Storage](https://rxdb.info/rx-storage-opfs.html.md)
- **SQLite**: Ideal for hybrid frameworks or Capacitor, offering native performance. Explore: [RxDB SQLite Storage](https://rxdb.info/rx-storage-sqlite.html.md)

## Performance Comparison with Other Browser Storages
Here is a performance overview of the various browser-based storage implementations of RxDB:

## FAQ

Yes. IndexedDB is a browser API and works in each Vue app that runs in a browser. Vue does not know when data in IndexedDB changes, so you have to update the reactive state after each write, or use a library that does it.

Plain IndexedDB has no change events for queries. RxDB queries are observables. You subscribe to a query and write each result into a `ref`, as shown in the section [Reactive Queries and Live Updates](#reactive-queries-and-live-updates), or you use the [Vue reactivity](https://rxdb.info/reactivity.html.md) of RxDB to get refs directly.

localStorage fits small values like a theme setting. It is limited to about 5 MB, stores only strings, and blocks the main thread. IndexedDB stores structured data with indexes and has a much higher limit. For lists of records that are queried, IndexedDB is the right storage.

IndexedDB only exists in the browser. In Nuxt, the database has to be created on the client side, for example inside `onMounted()` or in a client-only plugin.

## Follow Up
- Learn how to use RxDB with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md) for a guided introduction.
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐ if you find it useful.

By leveraging RxDB on top of IndexedDB, you can create highly responsive, offline-capable Vue applications without dealing with the low-level complexities of IndexedDB directly. With [reactive queries](https://rxdb.info/rx-query.html.md), seamless cross-tab communication, and powerful advanced features, RxDB becomes an invaluable tool in modern web development.
