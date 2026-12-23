# RxStorage Layer - Choose the RxDB Storage for Your Use Case

> Discover how RxDB's modular RxStorage lets you swap engines and unlock top performance, no matter the environment or use case.

import { IconStorage } from '@site/src/components/icons/storage';
import { HeadlineWithIcon } from '@site/src/components/headline-with-icon';
import {DocsAnimation} from '@site/src/components/docs-animation';
import {StorageWrapperStack} from '@site/src/components/animations/storage-wrapper-stack';

# RxStorage

RxDB is not a self-contained database. Instead the data is stored in an implementation of the [RxStorage interface](https://github.com/pubkey/rxdb/blob/master/src/types/rx-storage.interface.d.ts). This allows you to **switch out** the underlying data layer, depending on the JavaScript environment and performance requirements. For example you can use the SQLite storage for a capacitor app or you can use the LocalStorage RxStorage to store data in localstorage in a browser-based application. There are also storages for other JavaScript runtimes like Node.js, React-Native, NativeScript and more. The import path of every storage is listed in the [import reference](https://rxdb.info/install.html.md#import-reference).

## Quick Recommendations

The page [Storage per Runtime](https://rxdb.info/storage-per-runtime.html.md) lists for the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri which storage is free, which is limited, and which is part of [ RxDB Premium](/premium/).

- In the Browser: Use the [LocalStorage](https://rxdb.info/rx-storage-localstorage.html.md) storage for simple setup and small build size. For bigger datasets, use either the [dexie.js storage](https://rxdb.info/rx-storage-dexie.html.md) (free) or the [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html.md) if you have [ premium access](/premium/) which is a bit faster and has a smaller build size.
- In [Electron](https://rxdb.info/electron-database.html.md) and [ReactNative](https://rxdb.info/react-native-database.html.md): Use the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) if you have [ premium access](/premium/) for more speed, or the free core [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md). For ultimate performance in Expo and React Native, use the [Expo Filesystem RxStorage](https://rxdb.info/rx-storage-filesystem-expo.html.md).
- In Capacitor: Use the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html.md) if you have [ premium access](/premium/), otherwise use the [localStorage](https://rxdb.info/rx-storage-localstorage.html.md) storage.

## Configuration Examples

The RxStorage layer of RxDB is very flexible. Here are some examples on how to configure more complex settings:

### Storing much data in a browser securely

Lets say you build a browser app that needs to store a big amount of data as securely as possible. Here we can use a combination of the storages (encryption, IndexedDB, compression, schema-checks) that increase security and reduce the stored data size.

We use the schema-validation on the top level to ensure schema-errors are clearly readable and do not contain [encrypted](https://rxdb.info/encryption.html.md)/[compressed](https://rxdb.info/key-compression.html.md) data. The encryption is used inside of the compression because encryption of compressed data is more efficient.

```ts
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { wrappedKeyCompressionStorage } from 'rxdb/plugins/key-compression';
import {
    wrappedKeyEncryptionCryptoJsStorage
} from 'rxdb/plugins/encryption-crypto-js';
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';

const myDatabase = await createRxDatabase({
    storage: wrappedValidateAjvStorage({
        storage: wrappedKeyCompressionStorage({
            storage: wrappedKeyEncryptionCryptoJsStorage({
                storage: getRxStorageIndexedDB()
            })
        })
    })
});
```

### High query Load

Also we can utilize a combination of storages to create a database that is optimized to run complex queries on the data really fast. Here we use the sharding storage together with the worker storage. This allows to run queries in parallel multithreading instead of a single JavaScript process. Because the worker initialization can slow down the initial page load, we also use the [localstorage-meta-optimizer](https://rxdb.info/rx-storage-localstorage-meta-optimizer.html.md) to improve initialization time.

```ts
import { getRxStorageSharding } from 'rxdb-premium/plugins/storage-sharding';
import { getRxStorageWorker } from 'rxdb-premium/plugins/storage-worker';
import { getRxStorageIndexedDB } from 'rxdb-premium/plugins/storage-indexeddb';
import {
    getLocalstorageMetaOptimizerRxStorage
} from 'rxdb-premium/plugins/storage-localstorage-meta-optimizer';

const myDatabase = await createRxDatabase({
    storage: getLocalstorageMetaOptimizerRxStorage({
        storage: getRxStorageSharding({
            storage: getRxStorageWorker({
                workerInput: 'path/to/worker.js',
                storage: getRxStorageIndexedDB()
            })
        })
    })
});
```

### Low Latency on Writes and Simple Reads

Here we create a storage configuration that is optimized to have a low latency on simple reads and writes. It uses the memory-mapped storage to fetch and store data in memory. For persistence the OPFS storage is used in the main thread which has lower latency for fetching big chunks of data when at initialization the data is loaded from disk into memory. We do not use workers because sending data from the main thread to workers and backwards would increase the latency.

```ts
import {
    getLocalstorageMetaOptimizerRxStorage
} from 'rxdb-premium/plugins/storage-localstorage-meta-optimizer';
import {
    getMemoryMappedRxStorage
} from 'rxdb-premium/plugins/storage-memory-mapped';
import { getRxStorageOPFSMainThread } from 'rxdb-premium/plugins/storage-opfs';


const myDatabase = await createRxDatabase({
    storage: getLocalstorageMetaOptimizerRxStorage({
        storage: getMemoryMappedRxStorage({
            storage: getRxStorageOPFSMainThread()
        })
    })
});
```

## All RxStorage Implementations List

### Memory

A storage that stores the data as plain data in the memory of the JavaScript process. Really fast and can be used in all environments. [Read more](https://rxdb.info/rx-storage-memory.html.md)

### LocalStorage

The localStorage based storage stores the data inside of a browsers [localStorage API](https://rxdb.info/articles/localstorage.html.md). It is the easiest to set up and has a small bundle size. **If you are new to RxDB, you should start with the LocalStorage RxStorage**. [Read more](https://rxdb.info/rx-storage-localstorage.html.md)

###  IndexedDB

The IndexedDB `RxStorage` is based on plain IndexedDB. For most use cases, this has the best performance together with the OPFS storage. [Read more](https://rxdb.info/rx-storage-indexeddb.html.md)

###  OPFS

The OPFS `RxStorage` is based on the File System Access API. This has the best performance of all other non-in-memory storage, when RxDB is used inside of a browser. [Read more](https://rxdb.info/rx-storage-opfs.html.md)

###  Filesystem Node

The Filesystem Node storage is best suited when you use RxDB in a Node.js process or with [electron.js](https://rxdb.info/electron.html.md). [Read more](https://rxdb.info/rx-storage-filesystem-node.html.md)

### Storage Wrapper Plugins

####  Worker

The worker RxStorage is a wrapper around any other RxStorage which allows to run the storage in a WebWorker (in browsers) or a Worker Thread (in Node.js). By doing so, you can take CPU load from the main process and move it into the worker's process which can improve the perceived performance of your application. [Read more](https://rxdb.info/rx-storage-worker.html.md)

####  SharedWorker

The SharedWorker RxStorage is a wrapper around any other RxStorage which allows to run the storage in a SharedWorker (only in browsers). By doing so, you can take CPU load from the main process and move it into the worker's process which can improve the perceived performance of your application. [Read more](https://rxdb.info/rx-storage-shared-worker.html.md)

#### Remote
The Remote RxStorage is made to use a remote storage and communicate with it over an asynchronous message channel. The remote part could be on another JavaScript process or even on a different host machine. Mostly used internally in other storages like Worker or Electron-ipc. [Read more](https://rxdb.info/rx-storage-remote.html.md)

####  Sharding

On some `RxStorage` implementations (like IndexedDB), a huge performance improvement can be done by sharding the documents into multiple database instances. With the sharding plugin you can wrap any other `RxStorage` into a sharded storage. [Read more](https://rxdb.info/rx-storage-sharding.html.md)

####  Memory Mapped

The memory-mapped [RxStorage](https://rxdb.info/rx-storage.html.md) is a wrapper around any other RxStorage. The wrapper creates an in-memory storage that is used for query and write operations. This memory instance stores its data in an underlying storage for persistence.
The main reason to use this is to improve query/write performance while still having the data stored on disk. [Read more](https://rxdb.info/rx-storage-memory-mapped.html.md)

####  Localstorage Meta Optimizer

The [RxStorage](https://rxdb.info/rx-storage.html.md) Localstorage Meta Optimizer is a wrapper around any other RxStorage. The wrapper uses the original RxStorage for normal collection documents. But to optimize the initial page load time, it uses [localstorage](https://rxdb.info/articles/localstorage.html.md) to store the plain key-value metadata that RxDB needs to create databases and collections. This plugin can only be used in browsers. [Read more](https://rxdb.info/rx-storage-localstorage-meta-optimizer.html.md)

#### Electron IpcRenderer & IpcMain

To use RxDB in [electron](https://rxdb.info/electron-database.html.md), it is recommended to run the RxStorage in the main process and the [RxDatabase](https://rxdb.info/rx-database.html.md) in the renderer processes. With the rxdb electron plugin you can create a remote RxStorage and consume it from the renderer process. [Read more](https://rxdb.info/electron.html.md)

### Third Party based Storages

####  Expo Filesystem

The Expo Filesystem storage brings blazing-fast OPFS capabilities to React Native and Expo applications, bypassing the bridge via JSI bindings for maximum performance. This is the fastest storage engine for React Native. [Read more](https://rxdb.info/rx-storage-filesystem-expo.html.md)

####  SQLite

The SQLite storage has great performance when RxDB is used on **Node.js**, **Electron**, **React Native**, **Cordova** or **Capacitor**. [Read more](https://rxdb.info/rx-storage-sqlite.html.md)

#### Dexie.js

The Dexie.js based storage is based on the Dexie.js IndexedDB wrapper library. [Read more](https://rxdb.info/rx-storage-dexie.html.md)

#### MongoDB

To use RxDB on the server side, the MongoDB RxStorage provides a way of having a secure, scalable and performant storage based on the popular MongoDB NoSQL database. [Read more](https://rxdb.info/rx-storage-mongodb.html.md)

#### DenoKV

To use RxDB in Deno. The DenoKV RxStorage provides a way of having a secure, scalable and performant storage based on the Deno Key Value Store. It is deprecated because Deno Deploy shuts down, and it will be removed in the next major version. [Read more](https://rxdb.info/rx-storage-denokv.html.md)

#### FoundationDB

To use RxDB on the server side, the FoundationDB RxStorage provides a way of having a secure, fault-tolerant and performant storage. [Read more](https://rxdb.info/rx-storage-foundationdb.html.md)
