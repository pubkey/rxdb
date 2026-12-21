---
title: MongoDB Realtime Sync Engine for Local-First Apps
slug: replication-mongodb.html
description: Build real-time, offline-capable apps with RxDB + MongoDB replication. Push/pull changes, use change streams, and keep data in sync across devices.
image: /headers/replication-mongodb.jpg
---

import {Tabs} from '@site/src/components/tabs';
import {Steps} from '@site/src/components/steps';
import {VideoBox} from '@site/src/components/video-box';
import {SyncDiagram} from '@site/src/components/sync-diagram';
import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';

# <HeadlineWithIcon h1 icon={<img src="/files/icons/mongodb-icon.svg" alt="MongoDB" />} subtitle="Real-Time, Offline-First Sync">MongoDB Replication Plugin</HeadlineWithIcon>


The [MongoDB](https://www.mongodb.com/) Replication Plugin for RxDB delivers seamless, two-way synchronization between [MongoDB](./rx-storage-mongodb.md) and RxDB, enabling [real-time](./articles/realtime-database.md) updates and [offline-first](./offline-first.md) functionality for your applications. Built on **MongoDB Change Streams**, it supports both Atlas and self-hosted deployments, ensuring your data stays consistent across every device and service.


Behind the scenes, the plugin is powered by the RxDB [Sync Engine](./replication.md), which manages the complexities of real-world data replication for you. It automatically handles [conflict detection and resolution](./transactions-conflicts-revisions.md), maintains precise checkpoints for incremental updates, and gracefully manages transitions between offline and online states. This means you don't need to manually implement retry logic, reconcile divergent changes, or worry about data loss during connectivity drops, the Sync Engine ensures consistency and reliability in every sync cycle.


## Key Features

- **Two-way replication** between MongoDB and RxDB collections
- **Offline-first support** with automatic incremental re-sync
- **Incremental updates** via MongoDB Change Streams
- **Conflict resolution** handled by the RxDB Sync Engine
- **Atlas and self-hosted support** for replica sets and sharded clusters


## Architecture Overview

The plugin operates in a three-tier architecture: Clients connect to [RxServer](./rx-server.md), which in turn connects to MongoDB. RxServer streams changes from MongoDB to connected clients and pushes client-side updates back to MongoDB.

For the client side, RxServer exposes a [replication endpoint](./rx-server.md#replication-endpoint) over WebSocket or HTTP, which your RxDB-powered applications can consume.

The following diagram illustrates the flow of updates between clients, RxServer, and MongoDB in a live synchronization setup:

<SyncDiagram backend={{ label: "MongoDB", icon: "/files/icons/mongodb-icon.svg" }} clientConnectionLabel="HTTP" backendConnectionLabel="Change Stream" simulateOffline />
<br />
<br />


:::note
The MongoDB Replication Plugin is optimized for Node.js environments (e.g., when RxDB runs within RxServer or other backend services). Direct connections from browsers or mobile apps to MongoDB are not supported because MongoDB does not use HTTP as its wire protocol and requires a driver-level connection to a replica set or sharded cluster.
:::



## Setting up the Client-RxServer-MongoDB Sync


<Steps>


### Install the Client Dependencies

In your JavaScript project, install the RxDB libraries and the MongoDB node.js driver:

```npm install rxdb rxdb-server mongodb --save```



### Set up a MongoDB Server

As first step, you need access to a running
MongoDB Server. This can be done by either
running a server locally or using the Atlas
Cloud. Notice that we need to have a
[replica set](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)
because only on these, the MongoDB changestream
can be used.

<Tabs>

### Shell

If you have installed MongoDB locally, you can start the server with this command:

```mongod --replSet rs0 --bind_ip_all```

### Docker

If you have docker installed, you can start a container that runs the MongoDB server:

```docker run -p 27017:27017 -p 27018:27018 -p 27019:27019 --rm --name rxdb-mongodb mongo:8.0.4 mongod --replSet rs0 --bind_ip_all```

### MongoDB Atlas

Learn here how to create a MongoDB atlas
account and how to start a MongoDB cluster
that runs in the cloud:

<br />
<center>
    <VideoBox
        videoId="bBA9rUdqmgY"
        title="Create MongoDB Atlas Server"
        duration="19:55"
        uploadDate="2022-09-20"
    />
</center>


</Tabs>
<br />

After this step you should have a valid
connection string that points to a running
MongoDB Server like
`mongodb://localhost:27017/`.

### Create a MongoDB Database and Collection

On your MongoDB server, make sure to create a database and a collection.

```ts
//> server.ts

import { MongoClient } from 'mongodb';
const mongoClient = new MongoClient(
    'mongodb://localhost:27017/?directConnection=true'
);
const mongoDatabase = mongoClient.db('my-database');
await mongoDatabase.createCollection('my-collection', {
  changeStreamPreAndPostImages: { enabled: true }
});
```

:::note
To observe document deletions on the
changestream, `changeStreamPreAndPostImages`
must be enabled. This is not required if you
have an insert/update-only collection where
no documents are deleted ever.
:::

When the primary key of your RxDB collection is not the `_id` field, create a unique index on it. Without the index, two clients that insert a document with the same primary key at the same time both get their write accepted and the collection contains the document twice.

```ts
await mongoDatabase.collection('my-collection').createIndex(
    { myPrimaryKey: 1 },
    { unique: true }
);
```

:::note
To check that the MongoDB collection rejects invalid documents and detects conflicts, [test the MongoDB collection with the replication endpoint tester](#testing-the-mongodb-collection).
:::


### Create a RxDB Database and Collection

Now we create an RxDB
[database](./rx-database.md) and a
[collection](./rx-collection.md). In this
example the
[memory storage](./rx-storage-memory.md),
in production you would use a
[persistent storage](./rx-storage.md) instead.

```ts
//> server.ts

import { createRxDatabase, addRxPlugin } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

// Create server-side RxDB instance
const db = await createRxDatabase({
  name: 'serverdb',
  storage: getRxStorageMemory()
});

// Add your collection schema
await db.addCollections({
  todos: {
    schema: {
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        done: { type: 'boolean', default: false }
      },
      required: ['id', 'name', 'done']
    }
  }
});
```

### Sync the Collection with the MongoDB Server

Now we can start a
[replication](./replication.md) that does a
two-way replication between the RxDB
Collection and the MongoDB Collection.

```ts
//> server.ts

import { replicateMongoDB } from 'rxdb/plugins/replication-mongodb';

const replicationState = replicateMongoDB({
  mongodb: {
    collectionName: 'my-collection',
    connection: 'mongodb://localhost:27017',
    databaseName: 'my-database',
    deletedAtField: 'deletedAt'
  },
  collection: db.todos,
  replicationIdentifier: 'todos-mongodb-sync',
  pull: { batchSize: 50 },
  push: { batchSize: 50 },
  live: true
});

```

:::note You can do many things with the replication state
The `RxMongoDBReplicationState` which is
returned from `replicateMongoDB()` allows
you to run all functionality of the normal
[RxReplicationState](./rx-replication-state.md) like
observing errors or doing start/stop
operations.
:::

### Soft Deletes with a deletedAt Field

By default, a document that is deleted in RxDB is removed from the MongoDB collection. With the `deletedAtField` option the document stays in the MongoDB collection and the given field is set to the time of the deletion as a MongoDB date. This is called a **soft delete**. The example above uses `deletedAtField: 'deletedAt'`.

```json
{
  "_id": "6650c5e2f1a2b3c4d5e6f708",
  "id": "todo1",
  "name": "Learn RxDB",
  "done": false,
  "deletedAt": "2026-01-05T08:00:00.000Z"
}
```

When the replication pulls a document where `deletedAt` is set, the document is deleted on the RxDB side. The `deletedAt` field itself is not part of the RxDB document. When a deleted document is inserted again, the field is removed.

It is recommended to use soft deletes:

- A client that was offline when the document was deleted pulls the deletion later, because the deleted document is still there.
- An insert of a document that was deleted before is detected as a conflict.
- Other software that reads the MongoDB collection can see which documents are deleted and when.

The deleted documents stay in the collection and use disk space. To remove them, run a cleanup job on the server that deletes documents with an old `deletedAt` value, for example `deleteMany({ deletedAt: { $lt: oneMonthAgo } })`. Clients that were offline longer than that time keep these documents.

### Start a RxServer

Now that we have a RxDatabase and Collection
that is replicated with MongoDB, we can
spawn a [RxServer](./rx-server.md) on top
of it. This server can then be used by
client devices to connect.

```ts
//> server.ts

import { createRxServer } from 'rxdb-server/plugins/server';
import { RxServerAdapterExpress } from 'rxdb-server/plugins/adapter-express';

const server = await createRxServer({
  database: db,
  adapter: RxServerAdapterExpress,
  port: 8080,
  cors: '*'
});

const endpoint = server.addReplicationEndpoint({
    name: 'todos',
    collection: db.todos
});
console.log('Replication endpoint:', `http://localhost:8080/${endpoint.urlPath}`);

// do not forget to start the server!
await server.start();
```


### Sync a Client with the RxServer

On the client-side we create the exact same
RxDatabase and collection and then replicate
it with the replication endpoint of the
RxServer.

```ts
//> client.ts

import { createRxDatabase } from 'rxdb';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { replicateServer } from 'rxdb-server/plugins/replication-server';

const db = await createRxDatabase({
  name: 'mydb-client',
  storage: getRxStorageDexie()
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
        done: { type: 'boolean', default: false }
      },
      required: ['id', 'name', 'done']
    }
  }
});

// Start replication to the RxServer endpoint printed by the server:
// e.g. http://localhost:8080/todos/0
const replicationState = replicateServer({
  replicationIdentifier: 'todos-rxserver',
  collection: db.todos,
  url: 'http://localhost:8080/todos/0',
  live: true,
  pull: { batchSize: 50 },
  push: { batchSize: 50 }
});

```


</Steps>



## Testing the MongoDB Collection

The settings of the MongoDB collection decide which writes the replication accepts. Without a unique index on the primary key, two concurrent inserts of the same document are both accepted. Without a validator, a client with a wrong or outdated schema can write documents that the other clients fail to store. With the [replication endpoint tester](./replication-endpoint-tester.md) you can check the MongoDB collection together with the replication plugin before the clients use it.

At first, add a [$jsonSchema validator](https://www.mongodb.com/docs/manual/core/schema-validation/specify-json-schema/) that matches the schema of the RxDB collection:

```ts
//> server.ts
await mongoDatabase.createCollection('my-collection', {
  changeStreamPreAndPostImages: { enabled: true },
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id', 'name', 'done'],
      additionalProperties: false,
      properties: {
        _id: { bsonType: 'objectId' },
        id: { bsonType: 'string', maxLength: 100 },
        name: { bsonType: 'string' },
        done: { bsonType: 'bool' },
        deletedAt: { bsonType: 'date' }
      }
    }
  }
});
```

Then run the tester with the handlers of the `RxMongoDBReplicationState`:

```ts
//> server.ts
import {
  testReplicationEndpoint,
  replicationEndpointTestReportToString
} from 'rxdb/plugins/replication-endpoint-tester';

const report = await testReplicationEndpoint<TodoDocType, any>({
  schema: db.todos.schema.jsonSchema,
  createDocument: id => ({ id, name: 'Learn RxDB', done: false }),
  modifyDocument: doc => ({ ...doc, name: doc.name + '!' }),
  pull: {
    handler: replicationState.pull.handler,
    stream$: replicationState.pull.stream$
  },
  push: { handler: replicationState.push.handler }
});
console.log(replicationEndpointTestReportToString(report));
```

The `_id` field is set by MongoDB and the `deletedAt` field is set by the [soft deletes](#soft-deletes-with-a-deletedat-field) of the replication, so the validator must allow both. Without `deletedAtField`, deleted documents are removed from the MongoDB collection and two checks fail. In `push-conflict-deleted-insert`, an insert of a document that was deleted before is written as a new document instead of a conflict. In `push-update-unknown-document`, a document that is missing on the server is returned as a deleted conflict, because the replication cannot tell a deleted document from a purged one. Run the tester against a test database, because it writes test documents to the collection.

## Follow Up

- Try it out with the RxDB-MongoDB
  [example repository](https://github.com/pubkey/rxdb-mongodb-sync-example)
- Read [From Local to Global: Scalable
  Edge Apps with RxDB + MongoDB][1]

[1]: https://www.mongodb.com/company/blog/innovation/from-local-global-scalable-edge-apps-rxdb
- [Replication API Reference](./replication.md)
- [RxServer Documentation](./rx-server.md)
- Join our [Discord Forum](./chat) for questions and feedback
