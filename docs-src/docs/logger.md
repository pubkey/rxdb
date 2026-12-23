---
title: RxDB Logger Plugin - Track & Optimize
slug: logger.html
description: Take control of your RxDatabase logs. Monitor every write, query, or attachment retrieval to swiftly diagnose and fix performance bottlenecks.
image: /headers/logger.jpg
---

import {PremiumBlock} from '@site/src/components/premium-block';
import {Steps} from '@site/src/components/steps';

# RxDB Logger Plugin

With the logger plugin you can log all operations to the [storage layer](./rx-storage.md) of your [RxDatabase](./rx-database.md).

This is useful to debug performance problems and for monitoring with Application Performance Monitoring (APM) tools like **Bugsnag**, **Datadog**, **Elastic**, **[Sentry](./articles/sentry.md)** and others. When you want to browse and edit the stored documents instead of logging operations, use the [database viewer](./db-viewer.md).

<PremiumBlock />


<p align="center">
  <img src="./files/logger.png" alt="RxDB logger example" width="600px" />
</p>

## Using the logger plugin

The logger is a wrapper that can be wrapped around any [RxStorage](./rx-storage.md). Once your storage is wrapped, you can create your database with the wrapped storage and the logging will automatically happen.

<Steps>

### Import Plugins

```ts
import {
    wrappedLoggerStorage
} from 'rxdb-premium/plugins/logger';
import {
    getRxStorageIndexedDB
} from 'rxdb-premium/plugins/storage-indexeddb';
```

### Wrap Storage

```ts
// wrap a storage with the logger
const loggingStorage = wrappedLoggerStorage({
    storage: getRxStorageIndexedDB({})
});
```

### Create Database

```ts
// create your database with the wrapped storage
const db = await createRxDatabase({
    name: 'mydatabase',
    storage: loggingStorage
});

// create collections etc...
```

</Steps>



## Specify what to be logged

By default, the plugin will log all operations and it will also run a `console.time()/console.timeEnd()` around each operation. You can specify what to log so that your logs are less noisy. For this you provide a settings object when calling `wrappedLoggerStorage()`.

```ts
const loggingStorage = wrappedLoggerStorage({
    storage: getRxStorageIndexedDB({}),
    settings: {
        // can used to prefix all log strings, default=''
        prefix: 'my-prefix',


        /**
         * Be default, all settings are true.
         */

        // if true, it will log timings with console.time() and console.timeEnd()
        times: true,

        // if false, it will not log meta storage instances like used in replication
        metaStorageInstances: true,

        // operations
        bulkWrite: true,
        findDocumentsById: true,
        query: true,
        count: true,
        getAttachmentData: true,
        getChangedDocumentsSince: true,
        cleanup: true,
        close: true,
        remove: true
    }
});
```

## Using custom logging functions

With the logger plugin you can also run custom log functions for all operations. For example you can use them to [create Sentry spans for the storage operations](./articles/sentry.md#measure-storage-operations).

```ts
const loggingStorage = wrappedLoggerStorage({
    storage: getRxStorageIndexedDB({}),
    onOperationStart: (operationsName, logId, args) => void,
    onOperationEnd: (operationsName, logId, args) => void,
    onOperationError: (operationsName, logId, args, error) => void
});
```
