---
title: Optimize Client-Side Queries with RxDB
slug: query-optimizer.html
description: Harness real-world data to fine-tune queries. The build-time RxDB Optimizer finds the perfect index, boosting query speed in any environment.
image: /headers/query-optimizer.jpg
---

import {PremiumBlock} from '@site/src/components/premium-block';

# Query Optimizer

The query optimizer can be used to determine which index is the best to use for a given query. To see which index a single query uses right now, run it with the Explain button of the [database viewer](./db-viewer.md).
Because RxDB is used in client side applications, it cannot do any background checks or measurements to optimize the query plan because that would cause significant performance problems.

<PremiumBlock />

## Usage

```ts
import {
    findBestIndex
} from 'rxdb-premium/plugins/query-optimizer';

import { 
    getRxStorageIndexedDB
} from 'rxdb-premium/plugins/storage-indexeddb';

const bestIndexes = await findBestIndex({
    schema: myRxJsonSchema, // see Schema Validation
    /**
     * In this example we use the IndexedDB RxStorage,
     * but any other storage can be used for testing.
     */
    storage: getRxStorageIndexedDB(),
    /**
     * Multiple queries can be optimized at the same time
     * which decreases the overall runtime.
     */
    queries: {
        /**
         * Queries can be mapped by a query id,
         * here we use myFirstQuery as query id.
         */
        myFirstQuery: {
            selector: {
                age: {
                    $gt: 10
                }
            },
        },
        mySecondQuery: {
            selector: {
                age: {
                    $gt: 10
                },
                lastName: {
                    $eq: 'Nakamoto'
                }
            },
        }
    },
    testData: [/** data for the documents. **/]
});

```

## Schemas with Encrypted Fields

When your schema has `encrypted` fields, you have to run the optimizer with a storage that is wrapped with the [encryption plugin](./encryption.md), the same as your production [RxDatabase](./rx-database.md). Pass the same `password` that you use for `createRxDatabase()`. Without the `password`, `findBestIndex()` throws the error [`EN3`](./errors.md#EN3).

```ts
import {
    findBestIndex
} from 'rxdb-premium/plugins/query-optimizer';
import {
    wrappedKeyEncryptionWebCryptoStorage
} from 'rxdb-premium/plugins/encryption-web-crypto';
import {
    getRxStorageIndexedDB
} from 'rxdb-premium/plugins/storage-indexeddb';

const bestIndexes = await findBestIndex({
    schema: todoSchema, // has encrypted: ['note']
    storage: wrappedKeyEncryptionWebCryptoStorage({
        storage: getRxStorageIndexedDB()
    }),
    password: {
        algorithm: 'AES-CTR',
        password: 'myRandomPasswordWithMin8Length'
    },
    queries: {
        openTodos: {
            selector: {
                priority: { $gt: 5 }
            }
        }
    },
    testData: [/** data for the documents. **/]
});
```



## Important details

- This is a build time tool. You should use it to find the best indexes for your queries during **build time**. Then you store these results and you application can use the best indexes during **run time**.

- It makes no sense to run time optimization with a different [RxStorage](./rx-storage.md) (+settings) that what you use in production. The result of the query optimizer is heavily dependent on the RxStorage and JavaScript runtime. For example it makes no sense to run the optimization in Node.js and then use the optimized indexes in the browser.

- It is very important that you use **production like** `testData`. Finding the best index heavily depends on data distribution and amount of stored/queried documents. For example if you store and query users with an `age` field, it makes no sense to just use a random number for the age because in production the `age` of your users is not equally distributed.

- The higher you set `runs` (default: `20`), the more test cycles will be performed and the more **significant** will be the time measurements which leads to a better index selection.

