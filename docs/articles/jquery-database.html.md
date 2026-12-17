# RxDB as a Database in a jQuery Application

> Level up your jQuery-based projects with RxDB. Build real-time, resilient, and responsive apps powered by a reactive NoSQL database right in the browser.

import {Faq, FaqItem} from '@site/src/components/faq';
import {VideoBox} from '@site/src/components/video-box';
import {CenteredImage} from '@site/src/components/centered-image';



In the early days of dynamic web development, **jQuery** emerged as a popular library that simplified DOM manipulation and AJAX requests. Despite the rise of modern frameworks, many developers still maintain or extend existing jQuery projects, or leverage jQuery in specific contexts. As jQuery applications grow in complexity, they often require efficient data handling, offline support, and synchronization capabilities. This is where [RxDB](https://rxdb.info/), a reactive JavaScript database for the browser, node.js, and [mobile devices](https://rxdb.info/articles/mobile-database.html.md), steps in.

## jQuery Web Applications
jQuery provides a simple API for DOM manipulation, event handling, and AJAX calls. It has been widely adopted due to its ease of use and strong community support. Many projects continue to rely on jQuery for handling client-side functionality, UI interactions, and animations. As these applications evolve, the need for a robust database solution that can manage data locally (and offline) becomes increasingly important.

## Importance of Databases in jQuery Applications
Modern, data-driven jQuery applications often need to:

- **Store and retrieve data locally** for quick and responsive user experiences.
- **Synchronize data** between clients or with a [central server](https://rxdb.info/rx-server.html.md).
- **Handle offline scenarios** seamlessly.
- **Handle large or complex data structures** without repeatedly hitting the server.

Relying solely on server endpoints or basic [browser storage](https://rxdb.info/articles/browser-storage.html.md) (like `localStorage`) can quickly become unwieldy for larger or more complex use cases. Enter RxDB, a dedicated solution that manages data on the client side while offering real-time synchronization and offline-first capabilities.

## Introducing RxDB as a Database Solution
RxDB (short for Reactive Database) is built on top of [IndexedDB](https://rxdb.info/articles/browser-database.html.md) and leverages [RxJS](https://rxjs.dev/) to provide a modern, reactive approach to handling data in the browser. With RxDB, you can store documents locally, query them in real-time, and synchronize changes with a remote server whenever an internet connection is available.

### Key Features

- **Reactive Data Handling**: RxDB emits real-time updates whenever your data changes, allowing you to instantly reflect these changes in the DOM with jQuery.
- **Offline-First Approach**: Keep your application usable even when the user's network is unavailable. Data is automatically synchronized once connectivity is restored.
- **Data Replication**: Enable multi-device or multi-tab synchronization with minimal effort.
- **[Observable Queries](https://rxdb.info/rx-query.html.md)**: Reduce code complexity by subscribing to queries instead of constantly polling for changes.
- **Multi-Tab Support**: If a user opens your jQuery application in multiple tabs, RxDB keeps data in sync across all sessions.

<center>

</center>

## Getting Started with RxDB

### What is RxDB?
[RxDB](https://rxdb.info/) is a client-side NoSQL database that stores data in the browser (or [node.js](https://rxdb.info/nodejs-database.html.md)) and synchronizes changes with other instances or servers. Its design embraces reactive programming principles, making it well-suited for real-time applications, offline scenarios, and multi-tab use cases.

### Reactive Data Handling
RxDB's use of observables enables an event-driven architecture where data mutations automatically trigger UI updates. In a jQuery application, you can subscribe to these changes and update DOM elements as soon as data changes occur - no need for manual refresh or complicated change detection logic.

### Offline-First Approach
One of RxDB's distinguishing traits is its emphasis on offline-first design. This means your jQuery application continues to function, display, and update data even when there's no network connection. When connectivity is restored, RxDB synchronizes updates with the server or other peers, ensuring consistency across all instances.

### Data Replication
RxDB supports real-time data [replication](https://rxdb.info/replication.html.md) with different backends. By enabling replication, you ensure that multiple clients - be they multiple [browser](https://rxdb.info/articles/browser-database.html.md) tabs or separate devices - stay in sync. RxDB's conflict resolution strategies help keep the data consistent even when multiple users make changes simultaneously.

### Observable Queries
Instead of static queries, RxDB provides observable queries. Whenever data relevant to a query changes, RxDB re-emits the new result set. You can subscribe to these updates within your jQuery code and instantly reflect them in the UI.

### Multi-Tab Support
Running your jQuery app in multiple tabs? RxDB automatically synchronizes changes between those tabs. Users can freely switch windows without missing real-time updates.

### RxDB vs. Other jQuery Database Options
Historically, jQuery developers might use `localStorage` or raw `IndexedDB` for storing data. However, these solutions can require significant boilerplate, lack [reactivity](https://rxdb.info/reactivity.html.md), and offer no built-in sync or conflict resolution. RxDB fills these gaps with an out-of-the-box solution, abstracting away low-level database complexities and providing an event-driven, offline-capable approach.

## Using RxDB in a jQuery Application

### Installing RxDB
Install RxDB (and `rxjs`) via npm or yarn:
```bash
npm install rxdb rxjs
```

If your project isn't set up with a build process, you can still use bundlers like Webpack or Rollup, or serve RxDB as a UMD bundle. Once included, you'll have access to RxDB globally or via import statements.

## Creating and Configuring a Database

Below is a minimal example of how to create an RxDB instance and collection. You can call this when your page initializes, then store the `db` object for later use:

```js
import { createRxDatabase } from 'rxdb';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

async function initDatabase() {
  const db = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage(),
    password: 'myPassword',         // optional encryption password
    multiInstance: true,            // multi-tab support
    eventReduce: true               // optimizes event handling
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
          done: { type: 'boolean', default: false },
          priority: { type: 'integer', minimum: 0, maximum: 10, multipleOf: 1 }
        },
        required: ['id', 'name', 'done', 'priority']
      }
    }
  });

  return db;
}
```

## Updating the DOM with jQuery

Once you have your RxDB instance, you can query data reactively and use jQuery to manipulate the DOM:

```js
// Example: Displaying todos using jQuery
$(document).ready(async function () {
  const db = await initDatabase();

  // Subscribing to all todo documents
  db.todos
    .find()
    .$  // the observable
    .subscribe((todos) => {
      // Clear the list
      $('#todoList').empty();

      // Append each todo to the DOM
      todos.forEach((todo) => {
        $('#todoList').append(`
          <li>
            <strong>${todo.name}</strong> - Priority: ${todo.priority}
          </li>
        `);
      });
    });

  // Example of adding a new todo
  $('#addTodoBtn').on('click', async () => {
    const todoName = $('#todoName').val();
    const todoPriority = parseInt($('#todoPriority').val(), 10);
    await db.todos.insert({
      id: Date.now().toString(),
      name: todoName,
      done: false,
      priority: todoPriority
    });
  });
});
```

With this approach, any time data in the `todos` collection changes - like when a new todo is added - your jQuery code re-renders the list of todos automatically.

## Different RxStorage layers for RxDB

RxDB supports multiple storage backends ([RxStorage](https://rxdb.info/rx-storage.html.md) layers). Some popular ones:

- [LocalStorage.js RxStorage](https://rxdb.info/rx-storage-localstorage.html.md): Uses the browsers [localstorage](https://rxdb.info/articles/localstorage.html.md). Fast and easy to set up.
- [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md): Direct IndexedDB usage, suitable for modern browsers.
- [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html.md): Uses the File System Access API for better performance in supported browsers.
- [Memory RxStorage](https://rxdb.info/rx-storage-memory.html.md): Stores data in memory, handy for tests or ephemeral data.
- [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md): Uses SQLite (potentially via WebAssembly). In typical browser-based scenarios, localstorage or IndexedDB storage is usually more straightforward.

## Synchronizing Data with RxDB between Clients and Servers

### Offline-First Approach
RxDB's [offline-first](https://rxdb.info/offline-first.html.md) approach allows your jQuery application to store and query data locally. Users can continue interacting, even offline. When connectivity returns, RxDB syncs to the server.

### Conflict Resolution
Should multiple clients update the same document, RxDB offers [conflict handling strategies](https://rxdb.info/transactions-conflicts-revisions.html.md). You decide how to resolve conflicts - like keeping the latest edit or merging changes - ensuring data integrity across distributed systems.

### Bidirectional Synchronization
With RxDB, data changes flow both ways: from client to server and from server to client. This real-time synchronization ensures that all users or tabs see consistent, up-to-date data.

## Advanced RxDB Features and Techniques

### Indexing and Performance Optimization
Create indexes on frequently queried fields to speed up performance. For large data sets, indexing can drastically improve query times, keeping your jQuery UI snappy.

### Encryption of Local Data
RxDB supports [encryption to secure data stored in the browser](https://rxdb.info/encryption.html.md). This is crucial if your application handles sensitive user information.

### Change Streams and Event Handling
Use change streams to listen for data modifications at the database or collection level. This can trigger [real-time](https://rxdb.info/articles/realtime-database.html.md) [UI updates](https://rxdb.info/articles/optimistic-ui.html.md), notifications, or custom logic whenever the data changes.

### JSON Key Compression
If your data model has large or repetitive field names, [JSON key compression](https://rxdb.info/key-compression.html.md) can minimize stored document size and potentially boost performance.

## Best Practices for Using RxDB in jQuery Applications

- Centralize Your Database: Initialize and configure RxDB in one place. Expose the instance where needed or store it globally to avoid re-creating it on every script.
- Leverage Observables: Instead of polling or manually refreshing data, rely on RxDB's reactivity. Subscribe to queries and let RxDB inform you when data changes.
- Handle Subscriptions: If you create subscriptions in a single-page context, ensure you don't re-subscribe endlessly or create memory leaks. Clean them up if you're navigating away or removing DOM elements.
- Offline Testing: Thoroughly test how your jQuery app behaves without a network connection. Simulate offline states in your browser's dev tools or with flight mode to ensure the user experience remains smooth.
- Performance Profiling: For large data sets or frequent data updates, add indexes and carefully measure query performance. Optimize only where needed.

## FAQ

Not directly. jQuery is a library for DOM handling and Ajax requests and has no database driver. A jQuery application either sends requests to a backend with `$.ajax()`, or it uses a client-side database like RxDB that runs in the browser next to jQuery.

For a few values, `localStorage` is enough. For structured data, a client-side database stores JSON documents in the browser and can query them. With RxDB you subscribe to a query and update the DOM with jQuery each time the result changes, as shown in the section [Updating the DOM with jQuery](#updating-the-dom-with-jquery).

Yes. RxDB is a plain JavaScript library and does not depend on React, Angular, or Vue. Its queries return RxJS observables, which can be used from jQuery code or from code without any library.

## Follow Up
To explore more about RxDB and leverage its capabilities for browser database development, check out the following resources:

- [RxDB GitHub Repository](/code/): Visit the official GitHub repository of RxDB to access the source code, documentation, and community support.
- [RxDB Quickstart](https://rxdb.info/quickstart.html.md): Get started quickly with RxDB by following the provided quickstart guide, which offers step-by-step instructions for setting up and using RxDB in your projects.
- [RxDB Examples](https://github.com/pubkey/rxdb/tree/master/examples): Browse official examples to see RxDB in action and learn best practices you can apply to your own project - even if jQuery isn't explicitly featured, the patterns are similar.
