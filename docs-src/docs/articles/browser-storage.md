---
title: Browser Storage - Types, Limits, Security, and RxDB as a Browser Database
slug: browser-storage.html
description: Browser storage is the set of APIs a website uses to store data on the user's device. Compare cookies, localStorage, sessionStorage, IndexedDB, the Cache API, and OPFS by size, speed, and security.
image: /headers/browser-storage.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Browser Storage - RxDB as a Database for Browsers

Browser storage is the set of APIs that a website can use to store data on the device of the user, inside of the browser. The data stays there between page loads, so the site can read it again without a request to a server. The browser separates the data by origin, which means a website can only read what it stored itself.

There are six storage APIs in current browsers: cookies, localStorage, sessionStorage, IndexedDB, the Cache API, and the Origin Private File System (OPFS). They differ in how much data they hold, what kind of data they store, and where they can be used.

<RxdbLogo alt="JavaScript Browser Storage" />

## Types of Browser Storage

| Storage | Data model | Size limit | API | Works in workers | Use it for |
| --- | --- | --- | --- | --- | --- |
| Cookies | Small strings, sent to the server with each request | About 4 KB per cookie | Sync | No | Session ids that the server has to read |
| [localStorage](./localstorage.md) | Key-value pairs of strings | 5 MiB per origin | Sync | No | Settings and small values |
| sessionStorage | Key-value pairs of strings, per tab | 5 MiB per origin | Sync | No | State of one tab that should end with it |
| [IndexedDB](../rx-storage-indexeddb.md) | Objects with indexes | Up to 60% of the disk | Async | Yes | Application data, large datasets |
| Cache API | HTTP request and response pairs | Shares the quota of IndexedDB | Async | Yes | Offline copies of files and API responses |
| [OPFS](../rx-storage-opfs.md) | Files | Shares the quota of IndexedDB | Async, sync in workers | Yes | Binary data and database files |

The size limits are from the MDN page [Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), checked on December 10, 2026. The 60% applies to Chrome, Edge, and Safari. Firefox allows 10% of the disk with a cap of 10 GiB. The details are in the article about the [IndexedDB storage limit](./indexeddb-max-storage-limit.md).

### LocalStorage {#localstorage}

[LocalStorage](./localstorage.md) stores key-value pairs of strings. It has four methods and needs no setup. It is synchronous, so each call blocks the main thread, and it has no indexes and no queries. It fits settings and other small values.

### IndexedDB {#indexeddb}

[IndexedDB](../rx-storage-indexeddb.md) is the database of the browser. MDN defines it as ["a low-level API for client-side storage of significant amounts of structured data, including files/blobs"](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API). It stores JavaScript objects, has indexes and transactions, and works in workers. Its API is low-level, which is why most apps use it through a library. See the [IndexedDB tutorial](./indexeddb/indexeddb-tutorial.md).

### Cookies, sessionStorage, Cache API, and OPFS

- **Cookies** are the only storage that the server receives with each HTTP request. This makes them the place for session ids, and a bad place for anything else.
- **sessionStorage** has the same API as localStorage, but each tab has its own data and the data is deleted when the tab is closed.
- **The Cache API** stores HTTP responses by request. Service workers use it to serve a web app without a network.
- **OPFS** gives each origin a private file system. In a worker it has a synchronous file handle, which makes it the fastest persistent storage in the browser.

A comparison with measured read and write times is in [LocalStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md).

## Why Store Data in the Browser

1. **Caching.** Data that is already on the device does not have to be fetched again.
2. **Offline access.** The user can open the app and work with the saved data without a connection.
3. **Faster interactions.** A query against local data has no network latency. See [zero latency local-first](./zero-latency-local-first.md).
4. **Faster start.** An app that renders from local data can show content before the first response of the server arrives.
5. **Less server load.** A query that runs on the device is a query that the server does not have to answer.
6. **Privacy.** Data that is processed in the browser does not have to be sent to a server.

## Is Browser Storage Secure

Browser storage is isolated per origin, so another website cannot read it. Inside of the origin there is no protection:

- **All scripts on the page can read it.** A cross-site scripting bug or a compromised third-party script has access to localStorage, sessionStorage, IndexedDB, and OPFS. The [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage) says: "Do not store session identifiers in local storage as the data is always accessible by JavaScript."
- **The data is stored unencrypted on the disk.** Anyone with access to the files of the browser profile can read it.
- **Cookies are the exception for session ids.** A cookie with the `HttpOnly` flag cannot be read by JavaScript, and the `Secure` flag limits it to HTTPS.

For data that has to be protected on the device, encrypt it before it is written. RxDB has an [encryption plugin](../encryption.md) that encrypts the fields you mark in the schema. See also [IndexedDB encryption](./indexeddb/indexeddb-encryption.md).

## Browser Storage Limitations

- **The storage can be deleted.** The browser evicts data when the disk is full, and Safari deletes script-written data after seven days of browser use without interaction with the site. See [how long data stays in IndexedDB](./indexeddb-max-storage-limit.md#is-there-a-time-limit-for-data-stored-in-indexeddb).
- **The size is limited.** The [quota](./indexeddb-max-storage-limit.md) depends on the browser and the size of the disk.
- **It is slower than a native database.** The storage APIs run inside of the browser sandbox. The [RxDB storage performance](../rx-storage-performance.md) page compares them.
- **There is no sync.** None of the storage APIs sends data to a server or to another device.
- **There are no queries.** Only IndexedDB has indexes, and it has no query language.

## Why SQL Databases Like SQLite Aren't a Good Fit for the Browser

SQLite can run in the browser when it is compiled to WebAssembly. It works, with these costs:

- **Download size.** The compiled WebAssembly file of SQLite has [about 938.9 kB](https://sqlite.org/download.html), which the browser has to download and parse on the first page load.
- **Startup time.** In the [measurements of the storage comparison](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md), downloading and parsing WASM SQLite and creating one table takes about half a second in Chrome 128.
- **No reactivity.** SQLite answers a query once. It does not tell the UI when the result of a query has changed, so the app has to run queries again after each write.
- **Data crosses a boundary.** WebAssembly cannot access the storage APIs directly. The data is passed between the WebAssembly code and JavaScript on each read and write.

SQLite is the right choice on mobile and desktop, where it runs natively. RxDB uses it there through the [SQLite storage](../rx-storage-sqlite.md) <PremiumIcon />.

## Why RxDB Is a Good Fit as Browser Storage

[RxDB](/) is a database that runs on top of the browser storage APIs. You pick the [storage](../rx-storage.md), for example localStorage, IndexedDB, or OPFS, and RxDB adds what the raw APIs do not have.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const db = await createRxDatabase({
  name: 'mydb',
  storage: getRxStorageLocalstorage()
});

await db.addCollections({
  users: {
    schema: {
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        age: { type: 'number' }
      },
      required: ['id', 'name', 'age']
    }
  }
});

const query = db.users.find({
  selector: { age: { $gt: 21 } }
});

// emits the result again when a matching document changes
query.$.subscribe(results => {
  console.log('got results: ' + results.length);
});
```

- **Queries.** [Queries](../rx-query.md) are written as JSON objects and use the indexes of the schema.
- **Observable queries and fields.** A query or a single field of a document can be subscribed to, and the UI updates when the data changes. See [reactivity](../reactivity.md). The [EventReduce algorithm](https://github.com/pubkey/event-reduce) calculates the new result from the old result and the change, so the query is not run again.
- **JSON documents.** The data is stored as [JSON documents](./json-database.md), the same shape that the UI code works with, with TypeScript types inferred from the schema.
- **Multi-tab support.** All tabs of the same origin share one state.

<CenteredImage src="../files/multiwindow.gif" alt="multi tab support for browser storage" width={450} height={284} />

- **Schema migrations.** When the schema changes, RxDB [migrates](../migration-schema.md) the stored documents.
- **Compression.** The [key-compression](../key-compression.md) plugin shortens the field names of the stored documents.
- **Sync with any backend.** The [Sync Engine](../replication.md) replicates the data with your server over HTTP, GraphQL, WebSockets, or WebRTC.

<CenteredImage src="../files/database-replication.png" alt="database replication" width={200} height={200} />

- **A storage layer that can be swapped.** The same code runs on localStorage, IndexedDB, OPFS, and on SQLite in mobile apps. Changing the storage is a configuration change.

## FAQ

<Faq>
<FaqItem question="What is browser storage?">

Browser storage is the set of APIs that lets a website store data on the device of the user, inside of the browser. The APIs are cookies, localStorage, sessionStorage, IndexedDB, the Cache API, and OPFS. The data is separated per origin and stays available between page loads.

</FaqItem>
<FaqItem question="What are the types of browser storage?">

Cookies for small values that the server has to read. localStorage and sessionStorage for key-value pairs of strings up to 5 MiB. IndexedDB for structured application data. The Cache API for HTTP responses. OPFS for files.

</FaqItem>
<FaqItem question="Which browser storage should I use?">

Use a cookie with the `HttpOnly` flag for the session id. Use localStorage for a few settings. Use IndexedDB or OPFS for application data, because they hold much more data, do not block the main thread, and work in workers. Use the Cache API for files that have to be available offline.

</FaqItem>
<FaqItem question="Is browser local storage considered secure for sensitive data?">

No. Data in [localStorage](./localstorage.md), [IndexedDB](../rx-storage-indexeddb.md), and OPFS is stored unencrypted on the disk, and each script that runs on the origin can read it. A cross-site scripting bug exposes all of it. Store session ids in `HttpOnly` cookies, and [encrypt](../encryption.md) sensitive data before it is written.

</FaqItem>
<FaqItem question="How much data can browser storage hold?">

Cookies hold about 4 KB each, localStorage and sessionStorage 5 MiB per origin. IndexedDB, the Cache API, and OPFS share one quota per origin: up to 60% of the total disk size in Chrome, Edge, and Safari, and 10% with a cap of 10 GiB in Firefox.

</FaqItem>
<FaqItem question="Does chrome.storage.local.get return a promise?">

Yes. In browser extensions with Manifest V3, the methods of `chrome.storage.local`, including `get()`, `set()`, and `remove()`, return promises when no callback is passed. `chrome.storage` is an API for extensions and is not available to normal websites.

</FaqItem>
<FaqItem question="What is the role of browser storage in modern web applications?">

It is the base of [local-first](../offline-first.md) apps. The app stores its data in IndexedDB or OPFS, renders the UI from that local data, works offline, and syncs the changes with a backend in the background.

</FaqItem>
</Faq>

## Follow Up

- Compare the storage APIs with measured numbers in [LocalStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md).
- Read about the [IndexedDB storage limit](./indexeddb-max-storage-limit.md) and about [localStorage](./localstorage.md).
- Start with the [RxDB Quickstart](../quickstart.md).
- The source code is on [GitHub](/code/).
