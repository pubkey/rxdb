# HTTP Replication

> Learn how to establish HTTP replication between RxDB clients and a Node.js Express server for data synchronization.

import {Steps} from '@site/src/components/steps';
import {Tabs} from '@site/src/components/tabs';

import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';

# HTTP Replication from a custom server to RxDB clients

While RxDB has a range of backend-specific replication plugins (like [GraphQL](https://rxdb.info/replication-graphql.html.md) or [Firestore](https://rxdb.info/replication-firestore.html.md)), the replication is built in a way to make it very easy to replicate data from a custom server to RxDB clients. 

  ![HTTP replication](./files/icons/with-gradient/replication.svg)

Using **HTTP** as a transport protocol makes it simple to create a compatible backend on top of your existing infrastructure. For events that must be sent from the server to the client, we can use [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events).

In this tutorial we will implement a HTTP replication between an RxDB client and a [MongoDB](https://rxdb.info/rx-storage-mongodb.html.md) express server. You can adapt this for any other backend database technology like PostgreSQL or even a non-Node.js server like go or java.

To create a compatible server for replication, we will start a server and implement the correct HTTP routes and replication handlers. We need a push-handler, a pull-handler and for the ongoing changes `pull.stream` we use **Server-Sent Events**.

For a complete todo app that is built on such endpoints, with offline writes and conflict handling, read the guide [How to Build a Local-First App with Sync](https://rxdb.info/articles/how-to-build-local-first-app.html.md).

## Setup

### Start the Replication on the RxDB Client

RxDB does not have a specific HTTP-replication plugin because the [replication primitives plugin](https://rxdb.info/replication.html.md) is simple enough to start a HTTP replication on top of it.
We import the `replicateRxCollection` function and start the replication from there for a single [RxCollection](https://rxdb.info/rx-collection.html.md).

```ts
// > client.ts
import { replicateRxCollection } from 'rxdb/plugins/replication';
const replicationState = await replicateRxCollection({
    collection: myRxCollection,
    replicationIdentifier: 'my-http-replication',
    push: { /* add settings from below */ },
    pull: { /* add settings from below */ }
});
```

### Start a Node.js process with Express and MongoDB

On the server side, we start an express server that has a MongoDB connection and serves the HTTP requests of the client.

```ts
// > server.ts
import { MongoClient } from 'mongodb';
import express from 'express';
const mongoClient = new MongoClient('mongodb://localhost:27017/');
const mongoConnection = await mongoClient.connect();
const mongoDatabase = mongoConnection.db('myDatabase');
const mongoCollection = await mongoDatabase.collection('myDocs');

const app = express();
app.use(express.json());

/* ... add routes from below */

app.listen(80, () => {
  console.log(`Example app listening on port 80`)
});
```

### Implement the Pull Endpoint

As first HTTP Endpoint, we need to implement the pull handler. This is used by the RxDB replication to fetch all documents writes that happened after a given `checkpoint`.

The `checkpoint` format is not determined by RxDB, instead the server can use any type of changepoint that can be used to iterate across document writes. Here we will just use a unix timestamp `updatedAt` and a string `id` which is the most common used format.

When the pull endpoint is called, the server responds with an array of document data based on the given checkpoint and a new checkpoint.
Also the server has to respect the batchSize so that RxDB knows when there are no more new documents and the server returns a non-full array.

```ts
// > server.ts
import { lastOfArray } from 'rxdb/plugins/core';
app.get('/pull', async (req, res) => {
    const id = req.query.id;
    const updatedAt = parseFloat(req.query.updatedAt);
    const documents = await mongoCollection.find({
            $or: [
                /**
                 * Notice that we have to compare the updatedAt AND the id field
                 * because the updateAt field is not unique and when two documents
                 * have the same updateAt, we can still "sort" them by their id.
                 */
                {
                    updatedAt: { $gt: updatedAt }
                },
                {
                    updatedAt: { $eq: updatedAt },
                    id: { $gt: id }
                }
            ]
        }, {
            // the _id field of MongoDB is not part of the RxDB schema
            projection: { _id: 0 }
        })
        .sort({updatedAt: 1, id: 1})
        .limit(parseInt(req.query.limit, 10)).toArray();
    const newCheckpoint = documents.length === 0 ? { id, updatedAt } : {
        id: lastOfArray(documents).id,
        updatedAt: lastOfArray(documents).updatedAt
    };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ documents, checkpoint: newCheckpoint }));
});
```

### Implement the Pull Handler

On the client we add the `pull.handler` to the replication setting. The handler requests the correct server url and fetches the documents.

```ts
// > client.ts
const replicationState = await replicateRxCollection({
    /* ... */
    pull: {
        async handler(checkpointOrNull, batchSize){
            const updatedAt = checkpointOrNull ? checkpointOrNull.updatedAt : 0;
            const id = checkpointOrNull ? checkpointOrNull.id : '';
            const url = 'http://localhost/pull'
                + `?updatedAt=${updatedAt}`
                + `&id=${id}`
                + `&limit=${batchSize}`;
            const response = await fetch(url);
            const data = await response.json();
            return {
                documents: data.documents,
                checkpoint: data.checkpoint
            };
        }

    }
    /* ... */
});
```

### Implement the Push Endpoint

To send client side writes to the server, we have to implement the `push.handler`. It gets an array of change rows as input and has to return only the conflicting documents that have not been written to the server. Each change row contains a `newDocumentState` and an optional `assumedMasterState`.

For [conflict detection](https://rxdb.info/transactions-conflicts-revisions.html.md), on the server we first have to detect if the `assumedMasterState` is correct for each row. If yes, we have to write the new document state to the database, otherwise we have to return the "real" master state in the conflict array.

When a row has an `assumedMasterState` but the document does not exist on the server, the server has already removed the tombstone of the deleted document, for example to free disk space. In that case, write the `newDocumentState` like an insert and do not return a conflict.

:::note
The conflict detection is the part of a custom server where most bugs happen. After you have implemented both handlers, you can [test the push and pull handlers with the replication endpoint tester](https://rxdb.info/replication-endpoint-tester.html.md), which also covers concurrent writes and retried requests.
:::

The server also creates an `event` that is emitted to the `pullStream$` which is later used in the [pull.stream$](#implement-the-pullstream-endpoint).

```ts
// > server.ts
import { lastOfArray } from 'rxdb/plugins/core';
import { Subject } from 'rxjs';

// used in the pull.stream$ below
let lastEventId = 0;
const pullStream$ = new Subject();

app.post('/push', async (req, res) => {
    const changeRows = req.body;
    const conflicts = [];
    const event = {
        id: lastEventId++,
        documents: [],
        checkpoint: null
    };
    for(const changeRow of changeRows){
        const realMasterState =
            await mongoCollection.findOne(
                {id: changeRow.newDocumentState.id},
                { projection: { _id: 0 } }
            );
        if(
            realMasterState && !changeRow.assumedMasterState ||
            (
                realMasterState && changeRow.assumedMasterState &&
                /*
                 * For simplicity we detect conflicts
                 * on the server by only compare the
                 * updateAt value.
                 * In reality you might want to do a
                 * more complex check or do a
                 * deep-equal comparison.
                 */
                realMasterState.updatedAt !== changeRow.assumedMasterState.updatedAt
            )
        ) {
            // we have a conflict
            conflicts.push(realMasterState);
        } else {
            // no conflict -> write the document
            await mongoCollection.replaceOne(
                {id: changeRow.newDocumentState.id},
                changeRow.newDocumentState,
                {upsert: true}
            );
            event.documents.push(changeRow.newDocumentState);
            event.checkpoint = {
                id: changeRow.newDocumentState.id,
                updatedAt:
                    changeRow.newDocumentState.updatedAt
            };
        }
    }
    if(event.documents.length > 0){
        pullStream$.next(event);
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(conflicts));
});
```

:::note
For simplicity in this tutorial, we do not use transactions. In reality you should run the full push function inside of a MongoDB transaction to ensure that no other process can mix up the document state while the writes are processed. Also you should call batch operations on MongoDB instead of running the operations for each change row.
:::

### Implement the Push Handler

With the push endpoint in place, we can add a `push.handler` to the replication settings on the client.

```ts
// > client.ts
const replicationState = await replicateRxCollection({
    /* ... */
    push: {
        async handler(changeRows){
            const rawResponse = await fetch('http://localhost/push', {
                method: 'POST',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(changeRows)
            });
            const conflictsArray = await rawResponse.json();
            return conflictsArray;
        }
    }
    /* ... */
});
```

### Implement the pullStream$ Endpoint

While the normal pull handler is used when the replication is in [iteration mode](https://rxdb.info/replication.html.md#checkpoint-iteration), we also need a stream of ongoing changes when the replication is in [event observation mode](https://rxdb.info/replication.html.md#event-observation). This brings the realtime replication to RxDB where changes on the server or on a client will directly get propagated to the other instances.

On the server we have to implement the `pullStream` route and emit the events. We use the `pullStream$` observable from [above](#implement-the-push-endpoint) to fetch all ongoing events and respond them to the client. Here we use Server-Sent-Events (SSE) which is the most commonly used way to stream data from the server to the client. Other method also exist like [WebSockets or Long-Polling](https://rxdb.info/articles/websockets-sse-polling-webrtc-webtransport.html.md).

```ts
// > server.ts
app.get('/pullStream', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Connection': 'keep-alive',
        'Cache-Control': 'no-cache'
    });
    const subscription = pullStream$.subscribe(event => {
        res.write('data: ' + JSON.stringify(event) + '\n\n');
    });
    req.on('close', () => subscription.unsubscribe());
});
```

:::note
How to build the `pullStream$` Observable is not part of this tutorial. This heavily depends on your backend and infrastructure. Likely you have to observe the MongoDB event stream.
:::

### Implement the pullStream$ Handler

From the client we can observe this endpoint and create a `pull.stream$` observable that emits all events that are sent from the server to the client.
The client connects to an url and receives server-sent-events that contain all ongoing writes.

```ts
// > client.ts
import { Subject } from 'rxjs';
const myPullStream$ = new Subject();
const eventSource = new EventSource(
    'http://localhost/pullStream',
    { withCredentials: true }
);
eventSource.onmessage = event => {
    const eventData = JSON.parse(event.data);
    myPullStream$.next({
        documents: eventData.documents,
        checkpoint: eventData.checkpoint
    });
};

const replicationState = await replicateRxCollection({
    /* ... */
    pull: {
        /* ... */
        stream$: myPullStream$.asObservable()
    }
    /* ... */
});
```

### pullStream$ RESYNC flag

In case the client loses the connection, the EventSource will automatically reconnect but there might have been some changes that have been missed out in the meantime. The replication has to be informed that it might have missed events by emitting a `RESYNC` flag from the `pull.stream$`.
The replication will then catch up by switching to the [iteration mode](https://rxdb.info/replication.html.md#checkpoint-iteration) until it is in sync with the server again.

```ts
// > client.ts
eventSource.onerror = () => myPullStream$.next('RESYNC');
```

The purpose of the `RESYNC` flag is to tell the client that "something might have changed" and then the client can react on that information without having to run operations in an interval.

If your backend is not capable of emitting the actual documents and checkpoint in the pull stream, you could just map all events to the `RESYNC` flag. This would make the replication work with a slight performance drawback:

```ts
// > client.ts
import { Subject } from 'rxjs';
const myPullStream$ = new Subject();
const eventSource = new EventSource(
    'http://localhost/pullStream',
    { withCredentials: true }
);
eventSource.onmessage = () => myPullStream$.next('RESYNC');
const replicationState = await replicateRxCollection({
    /* ... */
    pull: {
        /* ... */
        stream$: myPullStream$.asObservable()
    }
    /* ... */
});
```

### Close the pullStream$ connection on pause

A [paused](https://rxdb.info/rx-replication-state.html.md#pause) replication does not need the events of the `pull.stream$`. But the replication does not know the connection that is behind your observable, so the `EventSource` stays open when you call `pause()` or `cancel()`. Close the connection at the place where you pause or cancel the replication, and open a new one before you call `start()` again.

```ts
// > client.ts
function openEventSource() {
    const eventSource = new EventSource(
        'http://localhost/pullStream',
        { withCredentials: true }
    );
    eventSource.onmessage = event => {
        const eventData = JSON.parse(event.data);
        myPullStream$.next({
            documents: eventData.documents,
            checkpoint: eventData.checkpoint
        });
    };
    eventSource.onopen = () => myPullStream$.next('RESYNC');
    eventSource.onerror = () => myPullStream$.next('RESYNC');
    return eventSource;
}
let eventSource = openEventSource();

// pause: close the connection, then pause the replication
eventSource.close();
await replicationState.pause();

// resume: open a new connection, then start the replication again
eventSource = openEventSource();
await replicationState.start();

// cancel: close the connection, it is no longer needed
eventSource.close();
await replicationState.cancel();
```

When a replication is started after a pause, it runs one resync cycle by itself, which fetches the changes that happened on the server during the pause with the [checkpoint iteration](https://rxdb.info/replication.html.md#checkpoint-iteration). But the new connection is not open at that moment. A write that happens on the server after the pull of that resync cycle and before the connection is open is in neither of them, and the next event of the stream moves the checkpoint past it. Therefore the example emits the `RESYNC` flag in `onopen`, each time a connection is open, also after an automatic reconnect.

## Missing implementation details

In this tutorial we only covered the basics of doing a HTTP replication between RxDB clients and a server. We did not cover the following aspects of the implementation:

- Authentication: To authenticate the client on the server, you might want to send authentication headers with the HTTP requests
- Skip events on the `pull.stream$` for the client that caused the changes to improve performance.
- Version upgrades: You should add a version-flag to the endpoint urls. If you then update the version of your endpoints in any way, your old endpoints should emit a `Code 426` to outdated clients so that they can update their client version.
