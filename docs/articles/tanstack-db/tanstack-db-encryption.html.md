# Encrypting Local Data in TanStack DB with RxDB

> Store TanStack DB data securely on-device. Use RxDB's encryption to protect local IndexedDB and SQLite storage, ideal for health, fintech, and compliance apps.

import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';



**TanStack DB encryption** is not something the store handles itself: TanStack DB is an in-memory reactive client store with live queries and optimistic mutations, and persistence belongs to the collection implementation underneath. When that implementation is the official `@tanstack/rxdb-db-collection` package, [RxDB](https://rxdb.info/) owns the storage layer, and the RxDB [encryption plugins](https://rxdb.info/encryption.html.md) can encrypt sensitive document fields before they are written to disk. The [TanStack DB + RxDB integration](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html.md) needs no changes for this, because encryption happens below the collection. This page explains why local data needs encryption at rest, how the RxDB encryption plugins work under TanStack DB, and walks through a runnable setup with an encrypted field.

## Why Encrypt Local Data at All

Local-first apps store data on the user's device. That is the whole point. But [browser storage](https://rxdb.info/articles/browser-storage.html.md) like [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) and on-device [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) files are **not encrypted at rest by default**. Anyone with access to the device can open the profile folder and read the raw data files. Other applications on the same machine can do the same.

For a todo app this is acceptable. For health records, financial data, or anything covered by regulations like [GDPR](https://gdpr.eu/) or [HIPAA](https://www.hhs.gov/hipaa/index.html), it is not. When a device is lost or stolen, the data on its disk must stay unreadable without the password. Encryption at rest is the standard answer, and with RxDB under TanStack DB you get it as a storage wrapper, not as a rewrite of your app.

One thing has to be stated honestly up front: this protects data **at rest**, not in memory. TanStack DB holds a decrypted copy of your documents in memory so that live queries stay fast, and RxDB decrypts documents when it reads them. An attacker who can inspect the memory of your running app sees plain data. Encryption at rest defends the files on disk, which is exactly what device theft and compliance requirements are about.

## How Encryption Works Under TanStack DB

An RxDB encryption plugin is a wrapper around any other [RxStorage](https://rxdb.info/rx-storage.html.md). You wrap your storage, set a `password` on `createRxDatabase()`, and list the sensitive fields in the `encrypted` array of your [schema](https://rxdb.info/rx-schema.html.md). RxDB then encrypts those fields before they hit the storage and decrypts them transparently when documents are read.

Because the [RxDB collection for TanStack DB](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html.md) feeds TanStack DB from that same storage, the TanStack DB layer stays untouched. `useLiveQuery` sees normal, decrypted documents. Writes on the TanStack collection persist through RxDB's `bulkUpsert()`, `incrementalPatch()`, and `bulkRemove()` handlers, and the encryption wrapper encrypts the flagged fields on the way down. No TanStack DB code changes, no manual crypto calls.

RxDB ships two [encryption plugins](https://rxdb.info/encryption.html.md):

- **`encryption-crypto-js`**: The free plugin, based on the `AES` algorithm of the [crypto-js](https://www.npmjs.com/package/crypto-js) library.
- **`encryption-web-crypto`** : A [premium](/premium/) plugin based on the native [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API). It is faster and more secure to use, with document inserts about 10x faster compared to `crypto-js`, and it has a smaller build size because it uses the browser's API instead of bundling an npm module.

Both plugins use symmetric encryption with a password. The encryption works with all RxStorage implementations, so the same setup covers [localStorage](https://rxdb.info/rx-storage-localstorage.html.md), [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md), [OPFS](https://rxdb.info/rx-storage-opfs.html.md), and [SQLite](https://rxdb.info/rx-storage-sqlite.html.md).

## Setup: TanStack DB with an Encrypted Field

The following example builds a `todos` collection where the `note` field of each todo is encrypted at rest. It uses the free `encryption-crypto-js` plugin and the free [localStorage-based storage](https://rxdb.info/rx-storage-localstorage.html.md); any other storage works the same way. The TanStack DB basics are covered in the [hub article](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html.md), so the shared parts stay short here.

### Install the Packages

```bash
npm install rxdb rxjs @tanstack/react-db @tanstack/rxdb-db-collection
```

### Wrap the Storage with the Encryption Plugin

```ts
import {
    wrappedKeyEncryptionCryptoJsStorage
} from 'rxdb/plugins/encryption-crypto-js';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

// wrap the normal storage with the encryption plugin
const encryptedStorage = wrappedKeyEncryptionCryptoJsStorage({
    storage: getRxStorageLocalstorage()
});
```

### Create the Database with a Password

```ts
import { createRxDatabase } from 'rxdb/plugins/core';

const db = await createRxDatabase({
    name: 'todosdb',
    storage: encryptedStorage,
    // In production, do not hardcode this. See the password handling section below.
    password: 'sudoLetMeIn'
});
```

### Define the Schema with an `encrypted` Fields List

Fields listed in the `encrypted` array are encrypted before they are written to the storage. The primary key and the `name` and `done` fields stay unencrypted so that RxDB can still index and query them.

```ts
await db.addCollections({
    todos: {
        schema: {
            title: 'todos',
            version: 0,
            type: 'object',
            primaryKey: 'id',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                done: { type: 'boolean', default: false },
                note: { type: 'string' }
            },
            required: ['id', 'name', 'done'],
            encrypted: ['note']
        }
    }
});
```

### Wrap the RxCollection in a TanStack DB Collection

```ts
import { createCollection } from '@tanstack/react-db';
import { rxdbCollectionOptions } from '@tanstack/rxdb-db-collection';

const todosCollection = createCollection(
    rxdbCollectionOptions({
        rxCollection: db.todos
    })
);
```

### Query and Mutate as Usual

The TanStack DB side does not know that encryption exists. Live queries see decrypted documents, and writes are encrypted on their way to disk.

```tsx
import { useLiveQuery, eq } from '@tanstack/react-db';

function TodoNotes() {
    // The in-memory data is decrypted, so live queries work on all fields.
    const { data: todos } = useLiveQuery((q) =>
        q.from({ todo: todosCollection })
    );
    return (
        <ul>
            {todos.map((todo) => (
                <li key={todo.id}>{todo.name}: {todo.note}</li>
            ))}
        </ul>
    );
}

// The note field is stored as ciphertext on disk.
todosCollection.insert({
    id: 'todo-1',
    name: 'Call the bank',
    done: false,
    note: 'PIN is 1234'
});
```

## The Premium Web Crypto Plugin 

For production apps with larger datasets, the [premium](/premium/) `encryption-web-crypto` plugin is the better choice. It uses the same wrapper pattern, and the `password` becomes an object that also selects the algorithm:

```ts
import {
    wrappedKeyEncryptionWebCryptoStorage,
    createPassword
} from 'rxdb-premium/plugins/encryption-web-crypto';
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';

const encryptedIndexedDbStorage = wrappedKeyEncryptionWebCryptoStorage({
    storage: getRxStorageIndexedDB()
});

const myPasswordObject = {
    // Algorithm can be oneOf: 'AES-CTR' | 'AES-CBC' | 'AES-GCM'
    algorithm: 'AES-CTR',
    password: 'myRandomPasswordWithMin8Length'
};

const db = await createRxDatabase({
    name: 'todosdb',
    storage: encryptedIndexedDbStorage,
    password: myPasswordObject
});
```

Everything else, including the `encrypted` fields list and the TanStack DB wiring, stays the same. Switching storages is a configuration change, not a rewrite.

## Password Handling

RxDB does not define how you store or retrieve the encryption password. It only requires you to provide the password on database creation. This grants you flexibility: you can ask the user for the password on app start, or you can retrieve it from your backend on app start and revoke access by no longer providing it.

Keep in mind that the password is set per database and cannot be changed later. Opening an existing database with a different password throws an error. To change the password you can either use the [storage migration plugin](https://rxdb.info/migration-storage.html.md) to migrate the data into a new database, or store a randomly created meta-password as a [local document](https://rxdb.info/rx-local-document.html.md) in a separate database, encrypted with the actual user password.

## Limitations

- **Encrypted fields cannot be used as operators in queries** on the RxDB level. RxDB does not expose the encrypted data in a way that allows direct querying based on the encrypted content, so a query like "find all documents where `note` equals X" does not work against the storage. Keep the fields you filter on unencrypted, as the example above does with `name`. When you have to query encrypted fields on the RxDB side, you can replicate the documents into a non-encrypted in-memory storage with the [memory mapped](https://rxdb.info/rx-storage-memory-mapped.html.md) RxStorage and query them there.
- **TanStack DB live queries are not affected** by this limitation, because they run against the decrypted in-memory copy. A `where()` clause on an encrypted field works. But this also means the decrypted data lives in memory, as stated above.
- **Attachments** can be encrypted too by setting `encrypted: true` in the `attachments` property of the schema. See the [attachments documentation](https://rxdb.info/rx-attachment.html.md).

## Encryption on Mobile

The same pattern runs on [React Native](https://rxdb.info/articles/tanstack-db/tanstack-db-react-native.html.md) and [Capacitor](https://rxdb.info/articles/tanstack-db/tanstack-db-capacitor.html.md), where the storage underneath is typically the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) . On mobile you should fetch the database password from the platform's secure keystore instead of storing it in plain JavaScript. The [React Native encryption guide](https://rxdb.info/articles/react-native-encryption.html.md) shows this with `react-native-keychain` and covers best practices for encrypted mobile databases.

## FAQ

No. TanStack DB is an in-memory store and does not encrypt anything itself. Encryption at rest belongs to the persistence layer. With the official RxDB collection, the **[RxDB encryption plugins](https://rxdb.info/encryption.html.md)** encrypt document fields before they are written to the storage, and TanStack DB works on the decrypted in-memory copy without any changes.

Yes, this works with a storage wrapper. Wrap your [RxStorage](https://rxdb.info/rx-storage.html.md) with `wrappedKeyEncryptionCryptoJsStorage` (free) or `wrappedKeyEncryptionWebCryptoStorage` (premium ), set a `password` on `createRxDatabase()`, and list the sensitive fields in the schema's `encrypted` array. The **[RxDB collection for TanStack DB](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html.md)** then persists all writes through that encrypted storage.

Yes, on the TanStack DB side. Live queries run against the decrypted in-memory data, so filters on encrypted fields work there. On the **[RxDB](https://rxdb.info/rx-database.html.md)** side, encrypted fields cannot be used as query operators because they are stored as ciphertext, so keep filter fields for RxDB-level queries and replication unencrypted.

No single feature is enough on its own, but encryption at rest is a core requirement. The RxDB encryption plugins keep sensitive fields unreadable on disk when a device is lost, which supports compliance with regulations like GDPR and HIPAA. Combine it with secure password handling, HTTPS for [replication](https://rxdb.info/replication.html.md), and the practices from the **[React Native encryption guide](https://rxdb.info/articles/react-native-encryption.html.md)** on mobile.

No data is returned. The password is set per database and cannot be changed afterwards, and opening an existing database with a different password throws an error. To change the password, migrate the data with the **[storage migration plugin](https://rxdb.info/migration-storage.html.md)** into a new database, or use the meta-password pattern described in the [encryption docs](https://rxdb.info/encryption.html.md).

## Follow Up

- Read the full [RxDB encryption documentation](https://rxdb.info/encryption.html.md) for attachments, workers, and performance details.
- Start with the hub article [TanStack DB + RxDB](https://rxdb.info/articles/tanstack-db/rxdb-collection-for-tanstack-db.html.md) for the complete integration setup.
- New to RxDB? Begin with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).
- Going mobile? See [TanStack DB in React Native & Expo](https://rxdb.info/articles/tanstack-db/tanstack-db-react-native.html.md) and the [React Native encryption guide](https://rxdb.info/articles/react-native-encryption.html.md).
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐.
- Join the [RxDB Discord](/chat/) to discuss your setup.
