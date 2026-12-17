# Encryption - Secure Local Data at Rest in JavaScript

> Encrypt document fields in RxDB before they are written to disk. Learn how the encryption plugin works with IndexedDB, OPFS, and SQLite, and where its limits are.

import {Steps} from '@site/src/components/steps';
import {PremiumBlock} from '@site/src/components/premium-block';
import { PerformanceChart } from '@site/src/components/performance-chart';
import { PERFORMANCE_DATA_ENCRYPTION, PERFORMANCE_METRICS } from '@site/src/components/performance-data';

import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';
import {IconEncryption} from '@site/src/components/icons/encryption';
import {Faq, FaqItem} from '@site/src/components/faq';
import {DocsAnimation} from '@site/src/components/docs-animation';
import {EncryptionLogo} from '@site/src/components/animations/encryption-logo';

# Encrypted Local Storage with RxDB

With the **encryption plugin**, [RxDB](https://rxdb.info/) encrypts the fields of a document **with a password** before they are written to the storage, and decrypts them when the document is read. You list the fields as `encrypted` in the [schema](https://rxdb.info/rx-schema.html.md) and set a `password` when you create the [RxDatabase](https://rxdb.info/rx-database.html.md). The data on the disk of the device is then not readable without the password. The encryption works on all platforms that RxDB supports, like the **[browser](https://rxdb.info/articles/browser-database.html.md)**, **[React Native](https://rxdb.info/react-native-database.html.md)**, or **[Node.js](https://rxdb.info/nodejs-database.html.md)**.

Encrypting client-side stored data in RxDB offers numerous advantages:
- **Enhanced Security**: In the unfortunate event of a user's device being stolen, the encrypted data remains safeguarded on the hard drive, inaccessible without the correct password.
- **Access Control**: You can retain control over stored data by revoking access at any time simply by withholding the password.
- **Tamper proof** Other applications on the device cannot read out the stored data when the password is only kept in the process-specific memory

## Querying encrypted data

RxDB handles the encryption and decryption of data internally. This means that when you work with a [RxDocument](https://rxdb.info/rx-document.html.md), you can access the properties of the document just like you would with normal, unencrypted data. RxDB automatically decrypts the data for you when you retrieve it, making it transparent to your application code.
This means the encryption works with all [RxStorage](https://rxdb.info/rx-storage.html.md) like **[SQLite](https://rxdb.info/rx-storage-sqlite.html.md)**, **[IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md)**, **[OPFS](https://rxdb.info/rx-storage-opfs.html.md)** and so on.

Keep in mind that everything which reads the documents through the collection sees the decrypted values. A [JSON dump](https://rxdb.info/json-import-export.html.md) therefore contains your encrypted fields in plain text, so treat such a dump as sensitive data.

However, there's a limitation when it comes to querying encrypted fields. **Encrypted fields cannot be used as operators in queries**. This means you cannot perform queries like "find all documents where the encrypted field equals a certain value." RxDB does not expose the encrypted data in a way that allows direct querying based on the encrypted content. To filter or search for documents based on the contents of encrypted fields, you would need to first decrypt the data and then perform the query, which might not be efficient or practical in some cases. For the same reason an encrypted field cannot be part of the `indexes` of the schema. In [dev-mode](https://rxdb.info/dev-mode.html.md), `addCollections()` rejects such a schema with the error [`SC46`](https://rxdb.info/errors.html.md#SC46). Also an encrypted field cannot be one of the `fields` of a [composite primary key](https://rxdb.info/rx-schema.html.md#composite-primary-key), because the primary key is stored in plain text. Dev-mode rejects such a schema with the error [`SC47`](https://rxdb.info/errors.html.md#SC47).
You could however use the [memory mapped](https://rxdb.info/rx-storage-memory-mapped.html.md) RxStorage to replicate the encrypted documents into a non-encrypted in-memory storage and then query them like normal.

## Password handling
RxDB does not define how you should store or retrieve the encryption password. It only requires you to provide the password on database creation which grants you flexibility in how you manage encryption passwords.
You could ask the user on app-start to insert the password, or you can retrieve the password from your backend on app start (or revoke access by no longer providing the password).
The password is also required when you delete an encrypted database with `removeRxDatabase()`, see [removing an encrypted database](https://rxdb.info/rx-database.html.md#removing-an-encrypted-database).

## Asymmetric encryption

The encryption plugin itself uses **symmetric encryption** with a password to guarantee best performance when reading and storing data.
It is not able to do **Asymmetric encryption** by itself. If you need Asymmetric encryption with a private/publicKey, it is recommended to encrypted the password itself with the asymmetric keys and store the encrypted password beside the other data. On app-start you can decrypt the password with the private key and use the decrypted password in the RxDB encryption plugin

## Using the RxDB Encryption Plugins

RxDB currently has two plugins for encryption:

- The free `encryption-crypto-js` plugin that is based on the `AES` algorithm of the [crypto-js](https://www.npmjs.com/package/crypto-js) library
- `encryption-web-crypto` plugin that is based on the native [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API) which makes it faster and more secure to use. Document inserts are about 10x faster compared to `crypto-js` and it has a smaller build size because it uses the browsers API instead of bundling an npm module.

:::warning Use `encryption-web-crypto` for security relevant data

The free `encryption-crypto-js` plugin exists for convenience and for projects where the encryption only has to keep data out of plain sight. Do not use it when the confidentiality of the data is part of your threat model.

The [crypto-js](https://www.npmjs.com/package/crypto-js) library is no longer maintained. Its npm page marks it as discontinued and its own README recommends the native crypto module instead. On top of that, `encryption-crypto-js` passes your password straight to `AES.encrypt()`, so crypto-js derives the key with the OpenSSL compatible scheme that runs a single MD5 round, and the result is unauthenticated AES-CBC with no integrity check. A short password is therefore cheap to brute force, and an attacker who can write to the storage can change the stored plaintext without the change being detected.

`encryption-web-crypto` uses the browser's own [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API) with authenticated `AES-GCM`, so the stored data carries an integrity tag and tampering is detected. For anything security relevant, use it.

:::

An RxDB encryption plugin is a wrapper around any other [RxStorage](https://rxdb.info/rx-storage.html.md). 

### Wrap your RxStorage with the encryption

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

### Create a RxDatabase with the wrapped storage

Also you have to set a **password** when creating the database. The format of the password depends on which encryption plugin is used.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
// create an encrypted database
const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: encryptedStorage,
    password: 'sudoLetMeIn'
});
```

### Create an RxCollection with an encrypted property

To define a field as being encrypted, you have to add it to the `encrypted` fields list in the schema.

```ts
const todoSchema = {
    version: 0,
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
    required: ['id', 'name'],
    encrypted: ['note']
};

await myDatabase.addCollections({
    todos: {
        schema: todoSchema
    }
});

await myDatabase.todos.insert({
    id: 'todo2',
    name: 'Buy groceries',
    note: 'Milk, eggs, bread' // <- stored encrypted
});
const doc = await myDatabase.todos.findOne('todo2').exec();
console.log(doc.note);
// > 'Milk, eggs, bread'
```

## Using the WebCrypto API

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import {
    wrappedKeyEncryptionWebCryptoStorage
} from 'rxdb-premium/plugins/encryption-web-crypto';
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';

// wrap the normal storage with the encryption plugin
const encryptedIndexedDbStorage = wrappedKeyEncryptionWebCryptoStorage({
    storage: getRxStorageIndexedDB()
});

const myPasswordObject = {
    // Algorithm can be oneOf: 'AES-CTR' | 'AES-CBC' | 'AES-GCM'
    algorithm: 'AES-CTR',
    password: 'myRandomPasswordWithMin8Length'
};

// create an encrypted database
const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: encryptedIndexedDbStorage,
    password: myPasswordObject
});

/* ... */
```

## Changing the password

The password is set database specific and it is not possible to change the password of a database. Opening an existing database with a different password will throw an error. To change the password you can either:
- Use the [storage migration plugin](https://rxdb.info/migration-storage.html.md) to migrate the database state into a new database.
- Store a randomly created meta-password in a different RxDatabase as a value of a [local document](https://rxdb.info/rx-local-document.html.md). Encrypt the meta password with the actual user password and read it out before creating the actual database.

## Encrypted attachments

To store the [attachments](https://rxdb.info/rx-attachment.html.md) data encrypted, you have to set `encrypted: true` in the `attachments` property of the schema.

```ts
const todoSchema = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        /* ... */
    },
    attachments: {
        // if true, the attachment-data will be
        // encrypted with the db-password
        encrypted: true
    }
};
```

## Encryption and workers

If you are using [Worker RxStorage](https://rxdb.info/rx-storage-worker.html.md) or [SharedWorker RxStorage](https://rxdb.info/rx-storage-shared-worker.html.md) with encryption, it's recommended to run encryption inside of the worker. Encryption can be very cpu intensive and would take away CPU-power from the main thread which is the main reason to use workers.

You do not need to worry about setting the password inside of the worker. The password will be set when calling createRxDatabase from the main thread, and will be passed internally to the storage in the worker automatically.

### Using encryption inside the worker with OPFS

When you wrap a storage like [OPFS](https://rxdb.info/rx-storage-opfs.html.md) with encryption inside of a worker, you have to set the `usesRxDatabaseInWorker` option on the OPFS storage. Without this option, the OPFS storage returns raw JSON strings instead of parsed objects as a performance optimization. The encryption wrapper cannot process these strings and will throw an error.

```ts
// inside of the worker.js file
import { getRxStorageOPFS } from 'rxdb-premium/plugins/storage-opfs';
import {
    wrappedKeyEncryptionWebCryptoStorage
} from 'rxdb-premium/plugins/encryption-web-crypto';

const storage = wrappedKeyEncryptionWebCryptoStorage({
    storage: getRxStorageOPFS({
        // Required when wrapping OPFS with encryption inside a worker
        usesRxDatabaseInWorker: true
    })
});
```

## Encryption Performance

As shown in the chart, the WebCrypto based encryption plugins are generally **5 times faster** than the `crypto-js` plugin.

## FAQ

RxDB has two plugins for client side field encryption directly within your javascript database. You encrypt sensitive document properties transparently before they are saved to local storage. The `encryption-web-crypto` plugin uses the native browser APIs with authenticated `AES-GCM`, and it is the one to use for security relevant data. The free `encryption-crypto-js` plugin is based on the unmaintained `crypto-js` library and is meant for cases where the encryption only has to keep data out of plain sight. Both work across Web, React Native, and Node.js environments.

You can implement encryption in JavaScript by manually encrypting fields with the native `WebCrypto API` before storing them, but this breaks standard querying. Advanced databases like **[RxDB](https://rxdb.info/rx-database.html.md)** simplify this through schema-level encryption plugins (`encryption-web-crypto`). By flagging specific document fields as `encrypted: true` in your JSON Schema, RxDB automatically encrypts the data before writing to the storage engine (like IndexedDB or SQLite) and decrypts it instantly upon retrieval.

No, `chrome.storage.local` (and standard `IndexedDB` in the browser) is **not** encrypted at rest by default. Any user or potentially malicious extension with adequate local machine access can read the underlying data files. To properly secure sensitive data at rest in a browser extension or Web App, you must explicitly encrypt strings before saving them, a process seamlessly automated by using an encrypted [RxStorage](https://rxdb.info/rx-storage.html.md) wrapper. See [IndexedDB Encryption](https://rxdb.info/articles/indexeddb/indexeddb-encryption.html.md) for the details.

Yes. The native [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API) is built into every modern browser, Node.js and React Native, and it is the one to reach for. Avoid `crypto-js`, which is no longer maintained and whose own README points you at the native crypto module. For developers building native mobile apps (React Native, Expo, Ionic) or browser applications, a database that ships with native encryption wrappers like **[RxDB's Encryption Plugins](https://rxdb.info/encryption.html)** is the most reliable method. It keeps data from being written to disk in plain text and lets you swap the underlying storage layer without rewriting your cryptography logic.

No. When you encrypt a parent field, the entire object at that path is encrypted as a single string. You cannot also encrypt a child path of an already-encrypted parent. For example, if you encrypt `assignee`, you must **not** also add `assignee.email` to the `encrypted` array. Doing so will throw an error in [dev-mode](https://rxdb.info/dev-mode.html.md).

```ts
// NOT ALLOWED - 'assignee.email' is a child of 'assignee'
const todoSchema = {
    encrypted: ['assignee', 'assignee.email']
};

// CORRECT - only encrypt the parent
const todoSchema = {
    encrypted: ['assignee']
};
```
