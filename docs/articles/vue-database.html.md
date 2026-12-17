# RxDB as a Database in a Vue.js Application

> Level up your Vue projects with RxDB. Build real-time, resilient, and responsive apps powered by a reactive NoSQL database right in the browser.

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# RxDB as a Database in a Vue Application

In the modern web ecosystem, [Vue](https://vuejs.org/) has become a leading choice for building highly performant, reactive single-page applications (SPAs). However, while Vue excels at managing and updating the user interface, robust and efficient data handling also plays a pivotal role in delivering a great user experience. Enter [RxDB](https://rxdb.info/), a reactive JavaScript database that runs in the browser (and beyond), offering significant capabilities such as offline-first data handling, real-time synchronization, and straightforward integration with Vue's reactivity system.

This article explores how RxDB works, why it's a perfect match for Vue, and how you can leverage it to build more engaging, performant, and data-resilient Vue applications.

## Why Vue Applications Need a Database
Vue is renowned for its lightweight core and flexible architecture centered around reactive state management and reusable components. However, modern Vue applications often require:

- **Offline Capabilities:** Allowing users to continue working even without internet access.
- **Real-Time Updates:** Keeping UI data in sync with changes as they occur, whether locally or from other connected clients.
- **Improved Performance:** Reducing server round trips and leveraging local storage for faster data operations.
- **Scalable Data Handling:** Managing increasingly large datasets or complex queries right in the browser.

While you can store data in Vuex/Pinia stores or via direct AJAX calls, these solutions may not suffice when your application demands a full-featured offline-first database or complex synchronization with a server. RxDB addresses these needs with a dedicated, reactive, browser-based database that pairs seamlessly with Vue's reactivity system.

## Introducing RxDB as a Database Solution
RxDB - short for Reactive Database - is built on the principle of combining [NoSQL database](https://rxdb.info/articles/in-memory-nosql-database.html.md) capabilities with reactive programming. It runs inside your client-side environment (browser, [Node.js](https://rxdb.info/nodejs-database.html.md), or [mobile devices](https://rxdb.info/articles/mobile-database.html.md)) and provides:

1. **Real-Time Reactivity**: Automatically updates subscribed components whenever data changes.
2. **Offline-First Approach**: Stores data locally and syncs with the server when online connectivity is restored.
3. **Data Replication**: Effortlessly keeps data synchronized across multiple tabs, devices, or server instances.
4. **Multi-Tab Support**: Seamlessly propagates changes to all open tabs in the user's [browser](https://rxdb.info/articles/browser-database.html.md).
5. **Observable Queries**: Automatically refresh the result set when documents in your queried collection change.

### RxDB vs. Other Vue Database Options
Compared to traditional approaches - like raw IndexedDB or local storage - RxDB adds a powerful, reactive layer that simplifies your data flow. While tools like Vuex or Pinia are great for state management, they are not fully fledged databases with features like [replication](https://rxdb.info/replication.html.md), conflict resolution, and offline persistence. RxDB bridges the gap by providing an integrated data handling solution tailor-made for modern, data-intensive Vue applications.

## Vue and SQLite {#vue-vs-sqlite}

Vue and SQLite are not alternatives. Vue is a framework that renders the user interface. SQLite is a database engine that stores data. A search for "Vue vs SQLite" is in most cases the question of how a Vue app stores its data and if SQLite is the right place for it. There are three ways to combine them:

- **SQLite on the server.** The Vue app sends HTTP requests to a backend, and the backend stores the data in SQLite or in another SQL database. The app needs a connection for each read and write.
- **SQLite in the browser.** SQLite can be compiled to WebAssembly and run inside the Vue app. The compiled WebAssembly file has [about 938.9 kB](https://sqlite.org/download.html) that the browser has to download before the first query. The [storage comparison](https://rxdb.info/articles/localstorage-indexeddb-cookies-opfs-sqlite-wasm.html.md) has measured read and write times.
- **SQLite in a hybrid app.** When the Vue app is packaged with [Capacitor](https://rxdb.info/capacitor-database.html.md) or [Ionic](https://rxdb.info/articles/ionic-database.html.md), a plugin gives it access to the native SQLite of the device.

In all three cases SQLite answers a query once. It does not tell a component when the result has changed, so the app has to run the query again and update the reactive state by hand.

| | SQLite in a Vue app | RxDB in a Vue app |
|:--- |:--- |:--- |
| **Data model** | Tables and rows | JSON documents with a [schema](https://rxdb.info/rx-schema.html.md) |
| **Queries** | SQL strings | [Mango queries](https://rxdb.info/rx-query.html.md) as JSON objects |
| **UI updates when data changes** | Run the query again by hand | Queries are observable and emit new results |
| **Multiple browser tabs** | Not coordinated by SQLite | Changes are shared between tabs |
| **Sync with a backend** | Not included | [Sync Engine](https://rxdb.info/replication.html.md) for any backend |
| **Storage in the browser** | A WebAssembly build on top of OPFS or IndexedDB | [localStorage](https://rxdb.info/rx-storage-localstorage.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), or [OPFS](https://rxdb.info/rx-storage-opfs.html.md) |
| **Storage in a hybrid app** | Native SQLite through a plugin | The same native SQLite, through the [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md) |

Use SQLite directly when your data is relational and you want to write SQL with joins. Use RxDB when the Vue app has to show live data, work offline, and sync with a backend. In a hybrid app this is not an either-or decision, because RxDB can store its documents in SQLite.

## Getting Started with RxDB
Let's break down the essentials for using RxDB within a Vue application.

### Installation
You can install RxDB (and RxJS, which it depends on) via npm or yarn:

```bash
npm install rxdb rxjs
```

## Creating and Configuring Your Database

Within your Vue project, you can set up an RxDB instance in a dedicated file or a Vue plugin. Below is an example using [Localstorage](https://rxdb.info/articles/localstorage.html.md) as the storage engine:

```ts
// db.js
import { createRxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

export async function initDatabase() {
  const db = await createRxDatabase({
    name: 'tododb',
    storage: getRxStorageLocalstorage(),
    password: 'myPassword',    // optional encryption password
    multiInstance: true,       // multi-tab support
    eventReduce: true          // optimize event handling
  });

  await db.addCollections({
    todos: {
      schema: {
        title: 'todo schema',
        version: 0,
        primaryKey: 'id',
        type: 'object',
        properties: {
          id: { type: 'string', maxLength: 100 },
          name: { type: 'string' },
          priority: {
            type: 'integer',
            minimum: 0,
            maximum: 10,
            multipleOf: 1
          }
        },
        required: ['id', 'name', 'priority']
      }
    }
  });

  return db;
}
```

After creating the RxDB instance, you can share it across your application (for example, by providing it in a plugin or a global property in Vue).

## Vue Reactivity and RxDB Observables

RxDB queries return RxJS observables (`.$`). Vue can automatically update components when data changes if you manually subscribe and store results in Vue refs/reactive objects, or if you use RxDB's [custom reactivity for Vue](https://rxdb.info/reactivity.html.md). The guide on [using RxDB with Vue](https://rxdb.info/vue.html.md) shows the full setup with a database plugin and refs.

**Example with Vue 3 Composition API:**

```js
// TodoList.vue
<script setup>
import { ref, onMounted } from 'vue';
import { initDatabase } from '@/db';

const todos = ref([]);
let db;

onMounted(async () => {
  db = await initDatabase();

  // Subscribe to an RxDB query
  db.todos
    .find({
      selector: {
        priority: { $gt: 0 }
      },
      sort: [{ name: 'asc' }]
    })
    .$ // the dot-$ is an observable that emits whenever the query results change
    .subscribe((newTodos) => {
      todos.value = newTodos;
    });
});
</script>

<template>
  <ul>
    <li v-for="todo in todos" :key="todo.id">
      {{ todo.name }} - Priority: {{ todo.priority }}
    </li>
  </ul>
</template>
```

## Different RxStorage Layers for RxDB

RxDB supports multiple storage backends - called "[RxStorage](https://rxdb.info/rx-storage.html.md) layers" - giving you flexibility in how data is persisted:

- [LocalStorage RxStorage](https://rxdb.info/rx-storage-localstorage.html.md): Uses the browsers localstorage API.
- [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md): Direct usage of native IndexedDB.
- [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html.md): Uses the File System Access API for even faster storage in modern browsers.
- [Memory RxStorage](https://rxdb.info/rx-storage-memory.html.md): Stores data in memory, ideal for tests or ephemeral data.
- [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md): Runs SQLite, which can be compiled to WebAssembly for the browser. While possible, it typically carries a larger bundle size compared to native browser APIs like [IndexedDB or OPFS](https://rxdb.info/articles/localstorage-indexeddb-cookies-opfs-sqlite-wasm.html.md).

Choose the storage option that best aligns with your Vue application's requirements for performance, persistence, and platform compatibility.

## Synchronizing Data with RxDB between Clients and Servers

RxDB champions an offline-first approach: data is kept locally so that your Vue app remains usable, even without internet. When connectivity is restored, RxDB ensures your local changes synchronize to the server, resolving conflicts as necessary.

- [Real-Time Synchronization](https://rxdb.info/articles/realtime-database.html.md): With RxDB's replication plugins, any local change can be instantly pushed to a remote endpoint while pulling down remote changes to ensure consistency.
- **Conflict Resolution**: In multi-user scenarios, conflicts may arise if two clients update the same document simultaneously. RxDB provides hooks to handle and resolve these gracefully.
- **Scalable Architecture**: By reducing reliance on continuous server requests, you can lighten server load and deliver a more responsive user experience.

## Advanced RxDB Features and Techniques

### Offline-First Approach
Vue applications can seamlessly function offline by leveraging RxDB's [local database](https://rxdb.info/articles/local-database.html.md) storage. The moment the network is restored, all unsynced data is pushed to the server. This capability is particularly beneficial for Progressive Web Apps (PWAs) and scenarios with spotty connectivity.

### Observable Queries and Change Streams
Beyond simply returning data, RxDB queries emit observables that respond to any change in the underlying documents. This real-time approach can drastically simplify state management, since updates flow directly into your Vue components without additional manual wiring.

### Encryption of Local Data
For applications handling sensitive information, RxDB supports [encryption](https://rxdb.info/encryption.html.md) of local data. Your data is stored securely in the browser, protecting it from unauthorized access.

### Indexing and Performance Optimization
By [defining indexes](https://rxdb.info/rx-schema.html.md) on frequently searched fields, you can speed up queries and reduce overall resource usage. This is crucial for larger datasets where performance might otherwise degrade.

### JSON Key Compression
This [optimization](https://rxdb.info/key-compression.html.md) shortens field names in stored JSON documents, thereby reducing storage space and potentially improving performance for read/write operations.

### Multi-Tab Support
If your users open multiple tabs of your Vue application, RxDB ensures data is synchronized across all instances in real time. Changes made in one tab are immediately reflected in others, creating a unified user experience.

## Best Practices for Using RxDB in Vue

Here are some recommendations to get the most out of RxDB in your Vue projects:

- Centralize Database Creation: Initialize and configure RxDB in a dedicated file or plugin, ensuring only one database instance is created.
- Leverage Vue's Composition API or a Global Store: Use watchers, refs, or a store like Pinia to neatly manage data subscriptions and updates, preventing scattered subscription logic.
- Async Subscriptions: Prefer using Vue's lifecycle hooks and the Composition API to manage subscriptions. Clean up subscriptions when components unmount or no longer need the data.
- Optimize Queries and Indexes: Only query the data you need, and define indexes to speed up lookups.
- Test [Offline Scenarios](https://rxdb.info/offline-first.html.md): Make sure your offline logic works as expected by simulating network disconnections and reconnections.
- [Plan Conflict Resolution](https://rxdb.info/transactions-conflicts-revisions.html.md): For multi-user apps, decide how to merge concurrent changes to prevent data inconsistencies.

## FAQ

Vue is a frontend framework and SQLite is a database engine, so one does not replace the other. An Vue app can use SQLite on the server behind an API, as a WebAssembly build in the browser, or as native SQLite in a Capacitor or Ionic app. SQLite does not notify the UI when data changes. **[RxDB](https://rxdb.info/)** is a database that is made for the client side: its queries are observable and it syncs with a backend. The section [Vue and SQLite](#vue-vs-sqlite) compares both.

Yes. In the browser you load a WebAssembly build of SQLite, which has [about 938.9 kB](https://sqlite.org/download.html). In a Capacitor or Ionic app you use a SQLite plugin. RxDB can run on that native SQLite with the [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md), so you get observable queries and replication with SQLite as the storage engine.

Accessing raw standard LocalStorage or IndexedDB inside Vue components directly creates synchronization and lifecycle vulnerabilities. Instead, you safely access [browser storage](https://rxdb.info/articles/browser-storage.html.md) by initializing a specialized local-first database like **[RxDB](https://rxdb.info)**. RxDB provides cross-tab synchronization bindings, robust event routing, and integrates flawlessly into Vue 3's Composition API by exposing query results as reactive arrays you can strictly monitor with local `ref()` variables.

## Follow Up

To explore more about RxDB and leverage its capabilities for browser database development, check out the following resources:

- [RxDB GitHub Repository](/code/): Visit the official GitHub repository of RxDB to access the source code, documentation, and community support.
- [RxDB Quickstart](https://rxdb.info/quickstart.html.md): Get started quickly with RxDB by following the provided quickstart guide, which offers step-by-step instructions for setting up and using RxDB in your projects.
- [RxDB Reactivity for Vue](https://rxdb.info/reactivity.html.md): Discover how RxDB observables can directly produce Vue refs, simplifying integration with your Vue components.
- [RxDB Vue Example at GitHub](https://github.com/pubkey/rxdb/tree/master/examples/vue): Explore an official Vue example to see RxDB in action within a Vue application.
- [RxDB Examples](https://github.com/pubkey/rxdb/tree/master/examples): Browse even more official examples to learn best practices you can apply to your own projects.
