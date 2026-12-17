# Unlock MongoDB Power with RxDB

> Combine RxDB's real-time sync with MongoDB's scalability. Harness the MongoDB RxStorage to seamlessly expand your database capabilities.

import {Steps} from '@site/src/components/steps';

# MongoDB RxStorage

RxDB MongoDB RxStorage is an RxDB [RxStorage](https://rxdb.info/rx-storage.html.md) that allows you to use [MongoDB](https://www.mongodb.com/) as the underlying storage engine for your RxDB database. With this you can take advantage of MongoDB's features and scalability while benefiting from RxDB's real-time data synchronization capabilities.

  ![MongoDB storage](./files/icons/mongodb.svg)

The storage is made to work with any plain MongoDB Server, [MongoDB Replica Set](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/), [Sharded MongoDB Cluster](https://www.mongodb.com/docs/manual/sharding/) or [Atlas Cloud Database](https://www.mongodb.com/atlas/database).

## Limitations of the MongoDB RxStorage
- Multiple Node.js servers using the same MongoDB database is currently not supported
- [RxAttachments](https://rxdb.info/rx-attachment.html.md) are currently not supported
- Doing non-RxDB writes on the MongoDB database is not supported. RxDB expects all writes to come from RxDB which update the required metadata. Doing non-RxDB writes can confuse the RxDatabase and lead to undefined behavior. But you can perform read-queries on the MongoDB storage from the outside at any time.
- Some queries return other documents than on the other RxStorages, because the MongoDB server evaluates them and not the RxDB query matcher: `$eq`, `$ne`, `$in` and `$nin` with an object value (MongoDB also compares the order of the object keys), `$gte` and `$lte` with `null` (MongoDB also matches a missing field), `$type` (MongoDB also matches arrays that contain the type), `$mod` on decimal numbers (MongoDB truncates them), and a sort on a field that is missing in one document and `null` in another one (MongoDB sorts both as equal).

## Using the MongoDB RxStorage

### Install the mongodb package

```bash
npm install mongodb --save
```

### Setups the MongoDB RxStorage

To use the storage, you simply import the `getRxStorageMongoDB` method and use that when creating the [RxDatabase](https://rxdb.info/rx-database.html.md). The `connection` parameter contains the [MongoDB connection string](https://www.mongodb.com/docs/manual/reference/connection-string/).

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
