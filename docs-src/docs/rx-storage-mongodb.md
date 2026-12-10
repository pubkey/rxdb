---
title: Unlock MongoDB Power with RxDB
slug: rx-storage-mongodb.html
description: Combine RxDB's real-time sync with MongoDB's scalability. Harness the MongoDB RxStorage to seamlessly expand your database capabilities.
image: /headers/rx-storage-mongodb.jpg
---

import {Steps} from '@site/src/components/steps';

# MongoDB RxStorage

RxDB MongoDB RxStorage is an RxDB [RxStorage](./rx-storage.md) that allows you to use [MongoDB](https://www.mongodb.com/) as the underlying storage engine for your RxDB database. With this you can take advantage of MongoDB's features and scalability while benefiting from RxDB's real-time data synchronization capabilities.

<p align="center">
  <img src="./files/icons/mongodb.svg" alt="MongoDB storage" height="100" className="img-padding" />
</p>

The storage is made to work with any plain MongoDB Server, [MongoDB Replica Set](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/), [Sharded MongoDB Cluster](https://www.mongodb.com/docs/manual/sharding/) or [Atlas Cloud Database](https://www.mongodb.com/atlas/database).


## Limitations of the MongoDB RxStorage
- Multiple Node.js servers using the same MongoDB database is currently not supported
- [RxAttachments](./rx-attachment.md) are currently not supported
- Doing non-RxDB writes on the MongoDB database is not supported. RxDB expects all writes to come from RxDB which update the required metadata. Doing non-RxDB writes can confuse the RxDatabase and lead to undefined behavior. But you can perform read-queries on the MongoDB storage from the outside at any time.
- Queries run on the MongoDB server, so some operators follow the MongoDB rules instead of the rules of the other [RxStorages](./rx-storage.md):
  - `$eq`, `$ne`, `$in` and `$nin` with an object value compare the [embedded document](https://www.mongodb.com/docs/manual/tutorial/query-embedded-documents/) including the order of its keys. `{ name: 'Alice', email: 'alice@example.com' }` does not match a stored `{ email: 'alice@example.com', name: 'Alice' }`. To match independently of the key order, query each field on its own, for example `{ 'assignee.name': 'Alice', 'assignee.email': 'alice@example.com' }`.
  - `null` [matches missing fields](https://www.mongodb.com/docs/manual/tutorial/query-for-null-fields/), so `{ note: { $gte: null } }` also returns documents without a `note` field. When sorting, missing fields and `null` values are [treated as equal](https://www.mongodb.com/docs/manual/reference/bson-type-comparison-order/).
  - [`$type`](https://www.mongodb.com/docs/manual/reference/operator/query/type/) also matches the elements of an array field and uses the type alias `'bool'`. A query with `$type: 'boolean'` throws an error.
  - [`$mod`](https://www.mongodb.com/docs/manual/reference/operator/query/mod/) truncates decimal values and never matches non-number values.


## Using the MongoDB RxStorage


<Steps>

### Install the mongodb package

```bash
npm install mongodb --save
```

### Setups the MongoDB RxStorage

To use the storage, you simply import the `getRxStorageMongoDB` method and use that when creating the [RxDatabase](./rx-database.md). The `connection` parameter contains the [MongoDB connection string](https://www.mongodb.com/docs/manual/reference/connection-string/).

```ts
import {
    createRxDatabase
} from 'rxdb';
import {
    getRxStorageMongoDB
} from 'rxdb/plugins/storage-mongodb';

const myRxDatabase = await createRxDatabase({
    name: 'exampledb',
    storage: getRxStorageMongoDB({
        /**
         * MongoDB connection string
         * @link https://www.mongodb.com/docs/manual/reference/connection-string/
         */
        connection: 'mongodb://localhost:27017,localhost:27018,localhost:27019'
    })
});
```

</Steps>
