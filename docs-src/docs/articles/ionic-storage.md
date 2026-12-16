---
title: RxDB - Local Ionic Storage with Encryption, Compression & Sync
slug: ionic-storage.html
description: The best Ionic storage solution? RxDB empowers your hybrid apps with offline-first capabilities, secure encryption, data compression, and seamless data syncing to any backend.
image: /headers/ionic-storage.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# RxDB - Local Ionic Storage with Encryption, Compression & Sync


When building **Ionic** apps, developers face the challenge of choosing a robust **Ionic storage** mechanism that supports:
- **Offline-First** usage
- **Data Encryption** to protect sensitive content
- **Compression** to reduce storage usage and improve performance
- **Seamless Sync** with any backend for real-time updates

[RxDB](https://rxdb.info/) (Reactive Database) offers all these features in a single, [local-first](./local-first-future.md) database solution tailored to **Ionic** and other hybrid frameworks. Keep reading to learn how RxDB solves the most common storage pitfalls in hybrid app development while providing unmatched flexibility.

<br />
<CenteredImage src="../files/icons/ionic.svg" alt="Ionic Database Storage" width={120} height={120} href="https://rxdb.info/" />
<br />

## Why RxDB for Ionic Storage?

### 1. Offline-Ready NoSQL Storage
[Offline functionality](../offline-first.md) is crucial for modern mobile applications, particularly when devices encounter unreliable or slow networks. RxDB stores all data **locally** so your Ionic app can run seamlessly without needing a continuous internet connection. When a network is available again, RxDB automatically synchronizes changes with your backend - no extra code required.

### 2. Powerful Encryption
Securing on-device data is paramount when handling sensitive information. RxDB includes [encryption plugins](../encryption.html) that let you:
- **Encrypt** data fields at rest with AES
- Invalidate data access by simply withholding the password
- Keep your users' data confidential, even if the device is stolen

This built-in encryption sets RxDB apart from many other Ionic storage options that lack integrated security.

### 3. Built-In Data Compression
Large or repetitive data can significantly slow down devices with minimal memory. RxDB's [key-compression](../key-compression.md) feature decreases document size stored on the device, improving overall performance by:
- Reducing disk usage
- Accelerating queries
- Minimizing network overhead when syncing

### 4. Real-Time Sync & Conflict Handling
In addition to functioning fully offline, RxDB supports advanced [replication](../replication.md) options. Your Ionic app can instantly sync updates with any backend ([CouchDB](../replication-couchdb.md), [Firestore](../replication-firestore.md), [GraphQL](../replication-graphql.md), or [custom REST](../replication-http.md)), maintaining a [real-time](./realtime-database.md) user experience. Plus, RxDB handles [conflicts](../transactions-conflicts-revisions.md) gracefully - meaning less worry about clashing user edits.

<CenteredImage src="../files/database-replication.png" alt="database replication" width={200} height={200} />

### 5. Easy to Adopt and Extend
RxDB runs with a **NoSQL** approach and integrates seamlessly into [Ionic Angular](https://ionicframework.com/docs/angular/overview) or other frameworks you might use with Ionic. You can extend or replace storage backends, add encryption, or build advanced offline-first features with minimal overhead.


<RxdbLogo alt="Ionic Storage Database" />



## Quick Start: Implementing RxDB with LocalSTorage Storage

For a simple proof-of-concept or testing environment in [Ionic](./ionic-database.md), you can use [localstorage](../rx-storage-localstorage.md) as your underlying storage. Later, if you need better native performance, you can **switch to the SQLite storage** offered by the [RxDB Premium plugins](https://rxdb.info/premium/).

1. **Install RxDB**
```bash
npm install rxdb rxjs
```


2. **Initialize the Database**

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

async function initDB() {
  const db = await createRxDatabase({
    name: 'myionicdb',
    storage: getRxStorageLocalstorage(),
    multiInstance: false // or true if you plan multi-tab usage
    // Note: If you need encryption, set `password` here
  });

  await db.addCollections({
    todos: {
      schema: {
        title: 'todo schema',
        version: 0,
        type: 'object',
        primaryKey: 'id',
        properties: {
          id: { type: 'string', maxLength: 100 },
          name: { type: 'string' },
          done: { type: 'boolean', default: false },
          dueAt: { type: 'string', format: 'date-time', maxLength: 30 }
        },
        required: ['id', 'name', 'done', 'dueAt']
      }
    }
  });

  return db;
}
```

3. **Ready to Upgrade Later?**

When you need the best performance on mobile devices, purchase the RxDB [Premium](/premium/) [SQLite Storage](../rx-storage-sqlite.md) and replace `getRxStorageLocalstorage()` with `getRxStoragePremiumSQLite()` - your app logic remains largely the same. You only have to change the configuration.


## Encryption Example

To secure local data, add the crypto-js [encryption plugin](../encryption.md) (free version) or the [premium](/premium/) web-crypto plugin. Below is an example using the free crypto-js plugin:

```ts
import {
  wrappedKeyEncryptionCryptoJsStorage
} from 'rxdb/plugins/encryption-crypto-js';
import {
  getRxStorageLocalstorage
} from 'rxdb/plugins/storage-localstorage';
import { createRxDatabase } from 'rxdb/plugins/core';

async function initEncryptedDB() {
  const encryptedStorage = wrappedKeyEncryptionCryptoJsStorage({
    storage: getRxStorageLocalstorage()
  });

  const db = await createRxDatabase({
    name: 'secureIonicDB',
    storage: encryptedStorage,
    password: 'myS3cretP4ssw0rd'
  });

  await db.addCollections({
    todos: {
      schema: {
        title: 'todo schema',
        version: 0,
        type: 'object',
        primaryKey: 'id',
        properties: {
          id: { type: 'string', maxLength: 100 },
          name: { type: 'string' },
          note: { type: 'string' }
        },
        required: ['id', 'name'],
        // all fields in this array will be stored encrypted:
        encrypted: ['note']
      }
    }
  });

  return db;
}
```

With encryption enabled:

- `note` is automatically encrypted at rest.
- [Queries](../rx-query.md) on encrypted fields are not directly possible (since data is encrypted), but once a document is loaded, RxDB decrypts it for normal usage.


## Compression Example

To minimize the storage footprint, RxDB offers a [key-compression](../key-compression.md) feature. You can enable it in your schema:

```ts
await db.addCollections({
  todos: {
    schema: {
      title: 'todo schema',
      version: 0,
      keyCompression: true, // enable compression
      type: 'object',
      primaryKey: 'id',
      properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        dueAt: { type: 'string', format: 'date-time', maxLength: 30 }
      },
      required: ['id', 'name', 'dueAt']
    }
  }
});
```

With `keyCompression: true`, RxDB shortens field names internally, significantly reducing document size. This helps both stored data and network transport during replication.


## RxDB vs. Other Ionic Storage Options

**Ionic Native Storage** or **Capacitor-based** key-value stores may handle small amounts of data but lack advanced features like:

- Complex queries
- Full NoSQL document model
- [Offline-first](../offline-first.md) [sync](../replication.md)
- Encryption & key compression out of the box
- RxDB stands out by delivering all these capabilities in a unified library.

## FAQ

<Faq>
<FaqItem question="What is Ionic Storage?">

Ionic Storage (`@ionic/storage`) is a key-value storage library from the Ionic team. In a browser it stores the data in IndexedDB or localStorage. In a native app it can use SQLite when a SQLite plugin is installed. It stores and loads values by key and has no queries and no sync.

</FaqItem>
<FaqItem question="Is Ionic Storage encrypted?">

Not in the open source version. The Ionic documentation offers encryption through Ionic Secure Storage, which is a commercial product. RxDB encrypts chosen document fields with its [encryption plugin](../encryption.md) on each storage.

</FaqItem>
<FaqItem question="What is the difference between Ionic Storage and localStorage?">

localStorage is a browser API that is limited to about 5 MB of strings and blocks the main thread. Ionic Storage has an asynchronous API and picks IndexedDB or SQLite as its engine, so it can hold more data. Both are key-value stores. For queries over many records you need a database.

</FaqItem>
<FaqItem question="Which database should I use in an Ionic app?">

For settings and small values, Ionic Storage or the Capacitor Preferences API is enough. For structured data, SQLite through a Capacitor plugin is the common choice. For data that has to work offline and sync with a backend, RxDB runs on [Capacitor](../capacitor-database.md) with observable queries and a [Sync Engine](../replication.md).

</FaqItem>
</Faq>

## Follow Up

For Ionic storage that supports offline-first operations, built-in encryption, optional data compression, and live syncing with any backend, RxDB provides a powerful solution. Start quickly with [localstorage](../rx-storage-localstorage.md) for local development and testing - then scale up to the premium SQLite storage for optimal performance on production mobile devices.

Ready to learn more?

- Explore the [RxDB Quickstart Guide](../quickstart.md)
- Check out [RxDB Encryption](../encryption.md) to protect user data
- Learn about [SQLite Storage](../rx-storage-sqlite.md) in [RxDB Premium](/premium/) for top [performance](../rx-storage-performance.md) on mobile.
- Join our community on the [RxDB Chat](/chat/)

**RxDB** - The ultimate toolkit for Ionic developers seeking offline-first, secure, and compressed local data, with real-time sync to any server.
