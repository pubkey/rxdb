---
title: localStorage in JavaScript - Usage, Limits, and When to Use a Database Instead
slug: localstorage.html
description: Learn how localStorage works in JavaScript, how long it persists, its 5 MiB limit, how it compares to IndexedDB, and when a database is the better choice.
image: /headers/localstorage.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';

# localStorage in JavaScript: Usage, Limits, and Alternatives

**localStorage** is a key-value store that is built into every browser. It saves strings under a key, per origin, and the data is still there after the browser was closed. This page explains how to use the localStorage API, how long the data persists, where its limits are, how it compares to [IndexedDB](../rx-storage-indexeddb.md), cookies, and sessionStorage, and how [RxDB](https://rxdb.info/) turns it into a [database](../rx-storage-localstorage.md) with queries and [replication](../replication.md).

<RxdbLogo alt="localStorage JavaScript Database" />

## What is localStorage?

localStorage is part of the [Web Storage API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API). The short version:

- It stores **key-value pairs**. Keys and values are always strings.
- The data is separated **per origin**, which is the combination of protocol, hostname, and port.
- The data has **no expiration time**. It stays until your code or the user deletes it.
- Each origin can store up to **5 MiB**.
- All operations are **synchronous**.

## How to Use localStorage

The API has four methods. There is no setup and nothing to import.

```js
// store a value
localStorage.setItem('username', 'alice');

// read a value, returns null when the key does not exist
const username = localStorage.getItem('username');

// remove one key
localStorage.removeItem('username');

// remove all keys of this origin
localStorage.clear();
```

### Storing Objects with JSON

Because values are strings, you have to serialize objects with `JSON.stringify()` and parse them when you read them.

```js
const user = {
    name: 'Alice',
    age: 30
};
localStorage.setItem('user', JSON.stringify(user));

const storedUser = JSON.parse(localStorage.getItem('user'));
```

Binary data like a `File` or a `Blob` cannot be stored directly. You would have to encode it as a base64 string, which makes it about one third bigger. Use IndexedDB or [OPFS](../rx-storage-opfs.md) for that.

### Observing Changes in Other Tabs

When one browser tab writes to localStorage, all other tabs of the same origin get a `storage` event. This is a simple way to keep tabs in sync.

```js
addEventListener('storage', (event) => {
    console.log(event.key + ' changed to ' + event.newValue);
});
```

Notice that the event is not fired in the tab that made the change.

### Handling a Full Storage

When the limit is reached, `setItem()` throws a `QuotaExceededError`. Wrap writes of bigger values in a `try...catch`.

```js
try {
    localStorage.setItem('bigValue', veryLongString);
} catch (err) {
    console.log('localStorage is full');
}
```

## How Long Does localStorage Persist?

localStorage data has no expiration time. It survives a page reload, a closed tab, and a restart of the device. It is removed in these cases:

- Your code calls `removeItem()` or `clear()`.
- The user clears the site data of the browser.
- The page was opened in a private window. Then the data is cleared when the last private tab is closed.
- The browser evicts the data of the origin, for example when the device runs out of disk space.

There is no built-in time-to-live. When a value has to expire, store a timestamp next to it and check the timestamp when you read it.

## The Limits of localStorage {#understanding-the-limitations-of-local-storage}

### 1. The 5 MiB Storage Limit

[MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria#web_storage) describes the limit like this:

> Browsers can store up to 5 MiB of local storage, and 5 MiB of session storage per origin.

This is enough for settings. It is not enough for the data of an app.

### 2. It Blocks the Main Thread

Each call to localStorage is synchronous. The [Web Storage documentation](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API) says that the operations are "blocking the execution of other JavaScript code until the operation is completed". A big read or write freezes the UI for that time. Heavy writes in one tab can also block the other tabs of the same origin. You can reproduce this when you open [this test page](https://pubkey.github.io/client-side-databases/database-comparison/index.html) in two browser windows and start the localStorage inserts in one of them.

### 3. Strings Only

Each object goes through `JSON.stringify()` on a write and `JSON.parse()` on a read. To change one field of a big object, you have to read, parse, change, stringify, and write the whole object.

### 4. No Queries and No Indexes

You can only read a value by its key. To find "all todos that are not done", you have to load and parse all of them and filter in JavaScript. There are no indexes and no range queries.

### 5. Not Available in Workers

localStorage does not exist in a WebWorker, SharedWorker, or ServiceWorker. Code that runs there has to use IndexedDB or OPFS.

### 6. Readable by Every Script on the Page

All JavaScript that runs on your origin can read the whole localStorage, including third-party scripts. The [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage) says: "Do not store session identifiers in local storage as the data is always accessible by JavaScript." Do not put secrets into localStorage.

## Is localStorage Slow?

No. For small key-value operations, localStorage is the fastest storage in the browser. These numbers are from the [storage comparison](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md#performance-comparison), measured in Chrome 128 (lower is better):

| Operation | localStorage | IndexedDB | Cookies |
|:--- |:--- |:--- |:--- |
| Write one small document | `0.017 ms` | `0.17 ms` | `0.058 ms` |
| Read one small document | `0.0052 ms` | `0.1 ms` | `0.132 ms` |
| Write 200 documents | `5.79 ms` | `13.41 ms` | `20.6 ms` |
| Read 100 documents | `0.39 ms` | `4.99 ms` | `6.34 ms` |

A single write to localStorage is about ten times faster than a write to IndexedDB. The trouble starts when the dataset grows. Without indexes, each query has to parse everything, and all of that runs on the main thread.

## localStorage vs IndexedDB

[IndexedDB](../slow-indexeddb.md) is the other storage API that is available in every browser. The two are made for different jobs.

| | localStorage | IndexedDB |
|:--- |:--- |:--- |
| **Data model** | Strings by key | JSON documents, binary data |
| **API** | Synchronous | Asynchronous |
| **Storage limit** | 5 MiB per origin | Depends on the free disk space, see the [IndexedDB limits](./indexeddb-max-storage-limit.md) |
| **Indexes and range queries** | ❌ | ✅ |
| **Works in workers** | ❌ | ✅ |
| **Change events across tabs** | ✅ `storage` event | ❌ |
| **Small reads and writes** | Faster | Slower |
| **Setup** | None | Open a database and create stores |

Use localStorage for a few small values. Use IndexedDB when you store documents, need more than 5 MiB, or run code in a worker. Because the IndexedDB API is hard to use directly, most projects use a [wrapper library](./indexeddb/best-indexeddb-wrapper.md) on top of it.

## localStorage vs sessionStorage vs Cookies

**sessionStorage** has the same API as localStorage. The difference is the lifetime. Its data belongs to one tab and is deleted when that tab is closed.

**Cookies** are sent to the server with each HTTP request, which is what they are made for. This makes them a bad place for app data, because each stored byte makes each request bigger. A cookie is also limited to about 4 KB. In the measurement from above, reading a cookie took `0.132 ms`, about 25 times longer than a localStorage read.

**WebSQL** is deprecated and was removed from Chrome. Do not use it for new projects.

## localStorage Outside of the Browser

### Node.js

Node.js has a `localStorage` global since version 22.4.0, and since version 25 it works without an experimental flag. According to the [Node.js documentation](https://nodejs.org/api/globals.html#localstorage), the data is stored unencrypted in the file that you set with the `--localstorage-file` flag, and the maximum is 10 MB. Without that flag, accessing `localStorage` throws an error in Node.js 26. On a server, notice that the data is shared between all users and requests.

In older versions you get `ReferenceError: localStorage is not defined`. This also happens when a framework like Next.js renders your component on the server. Access localStorage only in code that runs in the browser.

### Deno and Bun

**Deno** supports localStorage and [persists the data](https://docs.deno.com/runtime/reference/web_platform_apis/) from one run to the next. **Bun** does not list localStorage in its [supported Web APIs](https://bun.com/docs/runtime/web-apis) (checked on December 10, 2026). In Bun you can use the `bun:sqlite` module instead.

### React Native

React Native has no localStorage. The old built-in `AsyncStorage` was [removed from React Native](https://reactnative.dev/docs/asyncstorage) and lives on as a community package. For structured data, see the [React Native database](../react-native-database.md) guide.

### Browser Extensions

Extensions can use localStorage, but the browser clears it when the user clears the browsing history. Use the [extension storage API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage) instead. It is asynchronous and stores JSON values directly.

```ts
await chrome.storage.local.set({ foobar: { nr: 1 } });

const result = await chrome.storage.local.get('foobar');
console.log(result.foobar); // { nr: 1 }
```

## When to Use localStorage

localStorage is a good choice for:

- User settings like the theme or the language.
- Small UI state, like which panels are collapsed.
- A flag that a hint was already shown.

Use something else when:

- **The data has to be queried.** Filtering and sorting need indexes.
- **The data grows.** Lists of documents hit the 5 MiB limit or block the main thread.
- **The data is binary.** Files and images belong into IndexedDB or OPFS.
- **The data is secret.** Tokens and passwords do not belong into localStorage.
- **The data has to sync.** localStorage stays on one device. There is no replication with a server.

## From Key-Value Pairs to a Database

When your data outgrows key-value pairs, you do not have to give up the simple setup. RxDB is a [local-first](./local-first-future.md) database for JavaScript, and its [localStorage RxStorage](../rx-storage-localstorage.md) stores the documents in localStorage. You get a schema, MongoDB-style queries, and results that update when the data changes.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const db = await createRxDatabase({
    name: 'mydb',
    storage: getRxStorageLocalstorage()
});

await db.addCollections({
    todos: {
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean' }
            },
            required: ['id', 'name', 'done']
        }
    }
});

await db.todos.insert({ id: 'todo1', name: 'Learn RxDB', done: false });

// the query emits again each time the result changes
db.todos.find({
    selector: { done: false }
}).$.subscribe(todos => {
    console.log('open todos: ' + todos.length);
});
```

The limits of localStorage still apply to this storage, which is why it is the default for prototypes and small apps. When the app grows, you swap the storage for [IndexedDB](../rx-storage-indexeddb.md) <PremiumIcon />, [OPFS](../rx-storage-opfs.md) <PremiumIcon />, or [SQLite](../rx-storage-sqlite.md) <PremiumIcon />, which are part of [RxDB Premium](/premium/). Switching storages is a configuration change, not a rewrite. The [Sync Engine](../replication.md) replicates the data with your backend, which localStorage alone cannot do.

## FAQ

<Faq>
<FaqItem question="What is localStorage in JavaScript?">

localStorage is a browser API that stores key-value pairs of strings per origin. The data has no expiration time and is still available after the browser was closed. You use it with `localStorage.setItem()`, `getItem()`, `removeItem()`, and `clear()`.

</FaqItem>
<FaqItem question="How long does localStorage last?">

Until it is deleted. localStorage data has no expiration time. It is removed when your code deletes it, when the user clears the site data, or when a private browsing session ends.

</FaqItem>
<FaqItem question="What is the size limit of localStorage?">

Browsers can store up to 5 MiB of localStorage per origin. When the limit is reached, `setItem()` throws a `QuotaExceededError`. For more data, use [IndexedDB](./indexeddb-max-storage-limit.md) or OPFS.

</FaqItem>
<FaqItem question="What is the difference between localStorage and sessionStorage?">

Both have the same API. localStorage keeps the data until it is deleted and shares it between all tabs of an origin. sessionStorage belongs to one tab and is deleted when that tab is closed.

</FaqItem>
<FaqItem question="Should I use localStorage or IndexedDB?">

Use localStorage for a few small values like settings. Use IndexedDB when you store many documents, need indexes, need more than 5 MiB, or run code in a WebWorker. For small reads and writes localStorage is faster, for big datasets IndexedDB is.

</FaqItem>
<FaqItem question="Can localStorage store objects, files, or Blobs?">

Only strings. Objects and arrays have to be converted with `JSON.stringify()` and `JSON.parse()`. Files and Blobs have to be encoded as base64 strings, which is inefficient. Store them in IndexedDB or [OPFS](../rx-storage-opfs.md) instead.

</FaqItem>
<FaqItem question="Is localStorage shared between domains or subdomains?">

No. localStorage is separated per origin. `https://example.com`, `http://example.com`, and `https://app.example.com` each have their own storage and cannot read the data of the others.

</FaqItem>
<FaqItem question="Does localStorage sync between devices?">

No. The data stays in one browser profile on one device. To sync data between devices you need a backend and a replication, for example with the [RxDB Sync Engine](../replication.md).

</FaqItem>
<FaqItem question="Is it safe to store a JWT or password in localStorage?">

No. Every script that runs on your page can read localStorage, so a cross-site scripting bug exposes everything in it. The OWASP HTML5 Security Cheat Sheet recommends not storing session identifiers in localStorage.

</FaqItem>
</Faq>

## Follow Up

- Store and query data with the [RxDB Quickstart](../quickstart.md)
- [localStorage RxStorage](../rx-storage-localstorage.md)
- [localStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md)
- [Why IndexedDB is slow and how to fix it](../slow-indexeddb.md)
- [RxStorage performance comparison](../rx-storage-performance.md)
- [RxDB GitHub Repository](/code/) (leave a star ⭐)
