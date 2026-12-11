---
title: IndexedDB Database in Vue Apps - The Power of RxDB
slug: vue-indexeddb.html
description: Learn how RxDB simplifies IndexedDB in Vue, offering reactive queries, offline-first capabilities, encryption, compression, and effortless integration.
image: /headers/vue-indexeddb.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_BROWSER, PERFORMANCE_METRICS } from '@site/src/components/performance-data';
import {CenteredImage} from '@site/src/components/centered-image';

# IndexedDB Database in Vue Apps - The Power of RxDB

Building robust, [offline-capable](../offline-first.md) Vue applications often involves leveraging [browser storage](./browser-storage.md) solutions to manage data. IndexedDB is one such powerful tool, but its raw API can be challenging to work with directly. RxDB abstracts away much of IndexedDB's complexity, providing a more developer-friendly experience. In this article, we'll explore what IndexedDB is, why it's beneficial in Vue applications, the challenges of using plain IndexedDB, and how [RxDB](https://rxdb.info/) can simplify your development process while adding advanced features.

## What is IndexedDB?

[IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) is a low-level API for storing significant amounts of structured data in the browser. It provides a transactional database system that can store key-value pairs, complex objects, and more. This storage engine is asynchronous and supports advanced data types, making it suitable for offline storage and complex web applications.

<p align="center"><img src="/files/icons/vuejs.svg" alt="Vue IndexedDB" width="120" />&nbsp;&nbsp;&nbsp;<img src="/files/icons/indexeddb.svg" alt="IndexedDB Vue" width="105" /></p>

## Why Use IndexedDB in Vue

When building Vue applications, IndexedDB can play a crucial role in enhancing both performance and user experience. Here are some reasons to consider using IndexedDB:

- **Offline-First / Local-First**: By storing data locally, your application remains functional even without an internet connection.
- **Performance**: Using local data means [zero latency](./zero-latency-local-first.md) and no loading spinners, as data doesn't need to be fetched over a network.
- **Easier Implementation**: Replicating all data to the client once is often simpler than implementing multiple endpoints for each user interaction.
- **Scalability**: Local data reduces server load because queries run on the client side, decreasing server bandwidth and processing requirements.

## Why To Not Use Plain IndexedDB

While IndexedDB itself is powerful, its native API comes with several drawbacks for everyday application developers:

- **Callback-Based API**: IndexedDB was originally designed around callbacks rather than modern Promises, making asynchronous code more cumbersome.
- **Complexity**: IndexedDB is low-level, intended for library developers rather than for app developers who just want to store and query data easily.
- **Basic Query API**: Its rudimentary query capabilities limit how you can efficiently perform complex queries. Libraries like RxDB offer more advanced querying and indexing.
- **TypeScript Support**: Ensuring good [TypeScript support](../tutorials/typescript.md) with IndexedDB is challenging, especially when trying to maintain schema consistency.
- **Lack of Observable API**: IndexedDB doesn't provide an observable API out of the box, making it hard to automatically update your Vue app in real time. RxDB solves this by enabling you to [observe queries](../rx-query.md#observe) or specific documents.
- **Cross-Tab Communication**: Managing cross-tab updates in plain IndexedDB is difficult. RxDB handles this seamlessly - changes in one tab automatically affect observed data in others.
- **Missing Advanced Features**: Features like [encryption](../encryption.md) or [compression](../key-compression.md) aren't built into IndexedDB, but they are available via RxDB.
- **Limited Platform Support**: IndexedDB is browser-only. RxDB offers [swappable storages](../rx-storage.md) so you can reuse the same data layer code in mobile or desktop environments.

<RxdbLogo alt="JavaScript Database" />

## Set up RxDB in Vue

Setting up RxDB with Vue is straightforward. It abstracts IndexedDB complexities and adds a layer of powerful features over it.

### Installing RxDB

First, install RxDB (and RxJS) from npm:

```bash
npm install rxdb rxjs --save
```

### Create a Database and Collections

RxDB provides two main storage options:

- The free [LocalStorage-based storage](../rx-storage-localstorage.md)
- The premium plain [IndexedDB-based storage](../rx-storage-indexeddb.md), offering faster [performance](../rx-storage-performance.md)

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

RxDB excels in providing reactive data capabilities, ideal for [real-time applications](./realtime-database.md). Subscribing to queries automatically updates your Vue components when underlying data changes - even across [browser](./browser-database.md) tabs.

<CenteredImage src="../files/animations/realtime.gif" alt="realtime ui updates" width={700} height={257} />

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

This component subscribes to the collection's changes, [updating the UI](./optimistic-ui.md) automatically whenever the underlying data changes in any browser tab.

### Using Vue Signals

If you're exploring Vue's reactivity transforms or signals, RxDB also offers [custom reactivity factories](../reactivity.md) ([premium plugins](/premium/) are required). This allows queries to emit data as signals instead of traditional Observables. The [Vue integration guide](../vue.md) shows how to render queries as Vue refs.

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

- [RxDB Replication](../replication.md): Synchronize local data with remote databases seamlessly.

- [Data Migration](../migration-schema.md): Handle schema changes gracefully with automatic data migrations.

- [Encryption](../encryption.md): Secure your data with built-in encryption capabilities.

- [Compression](../key-compression.md): Optimize storage using key compression.

## Limitations of IndexedDB

While IndexedDB is powerful, it has some inherent limitations:

- Performance: IndexedDB can be slow under certain conditions. Read more: [Slow IndexedDB](../slow-indexeddb.md)
- [Storage Limits](./indexeddb-max-storage-limit.md): Browsers impose limits on how much data can be stored. See: [Browser storage limits](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md#storage-size-limits).

## Alternatives to IndexedDB

Depending on your application's requirements, there are [alternative storage solutions](../rx-storage.md) to consider:

- **Origin Private File System (OPFS)**: A newer API that can offer better performance. RxDB supports OPFS as well. More info: [RxDB OPFS Storage](../rx-storage-opfs.md)
- **SQLite**: Ideal for hybrid frameworks or Capacitor, offering native performance. Explore: [RxDB SQLite Storage](../rx-storage-sqlite.md)

## Performance Comparison with Other Browser Storages
Here is a performance overview of the various browser-based storage implementations of RxDB:

<PerformanceChart title="Browser Storages" data={PERFORMANCE_DATA_BROWSER} metrics={PERFORMANCE_METRICS} />

## FAQ

<Faq>
<FaqItem question="Can I use IndexedDB in a Vue app?">

Yes. IndexedDB is a browser API and works in each Vue app that runs in a browser. Vue does not know when data in IndexedDB changes, so you have to update the reactive state after each write, or use a library that does it.

</FaqItem>
<FaqItem question="How do I make IndexedDB data reactive in Vue?">

Plain IndexedDB has no change events for queries. RxDB queries are observables. You subscribe to a query and write each result into a `ref`, as shown in the section [Reactive Queries and Live Updates](#reactive-queries-and-live-updates), or you use the [Vue reactivity](../reactivity.md) of RxDB to get refs directly.

</FaqItem>
<FaqItem question="Should I use localStorage or IndexedDB in Vue?">

localStorage fits small values like a theme setting. It is limited to about 5 MB, stores only strings, and blocks the main thread. IndexedDB stores structured data with indexes and has a much higher limit. For lists of records that are queried, IndexedDB is the right storage.

</FaqItem>
<FaqItem question="Does IndexedDB work with Nuxt and server-side rendering?">

IndexedDB only exists in the browser. In Nuxt, the database has to be created on the client side, for example inside `onMounted()` or in a client-only plugin.

</FaqItem>
</Faq>

## Follow Up
- Learn how to use RxDB with the [RxDB Quickstart](../quickstart.md) for a guided introduction.
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐ if you find it useful.

By leveraging RxDB on top of IndexedDB, you can create highly responsive, offline-capable Vue applications without dealing with the low-level complexities of IndexedDB directly. With [reactive queries](../rx-query.md), seamless cross-tab communication, and powerful advanced features, RxDB becomes an invaluable tool in modern web development.
