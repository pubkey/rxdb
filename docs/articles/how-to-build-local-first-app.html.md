# How to Build a Local-First App with Sync - A Step by Step Guide

> Build a local-first app in six steps. Store data in a local database, render the UI from live queries, add the sync endpoints, and sync between devices with conflict handling.

import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';

# How to Build a Local-First App with Sync

To build a local-first app, you store the data in a database on the device of the user, render the UI from that local database, and run a sync with your backend in the background. The app reads and writes locally, so it responds without a network request and keeps working offline. This guide builds a to-do app with that architecture in six steps, with [RxDB](https://rxdb.info/) as the local database and a small Node.js server as the backend. The code on this page was run against RxDB in a browser test on December 10, 2026, with two clients that sync through the server.

For the idea behind the architecture and its tradeoffs, read [Why Local-First Software Is the Future and its Limitations](https://rxdb.info/articles/local-first-future.html.md). This page is the practical part.

## What a Local-First App Consists Of

A local-first app has four parts. Each step of this guide adds one of them.

| Part | What it does | In this guide |
|:--- |:--- |:--- |
| **Local database** | Stores the data on the device and answers queries without the network | RxDB on [localStorage](https://rxdb.info/rx-storage-localstorage.html.md) |
| **Reactive UI** | Renders from the local database and updates when the data changes | Observable queries |
| **Sync endpoints** | Let clients pull changes from the server and push their own | Two HTTP routes, plus an optional stream route |
| **Conflict handling** | Decides what happens when two devices changed the same data while offline | The conflict handler of RxDB |

The term comes from the essay ["Local-first software: You own your data, in spite of the cloud"](https://www.inkandswitch.com/essay/local-first/) by Ink & Switch, published in 2019.

## Build the App

### Create the Local Database

Install RxDB with `npm install rxdb rxjs`. Then create a database and a `todos` collection. The schema has an `updatedAt` field, which the server later uses to detect conflicts.

```ts
import { createRxDatabase, addRxPlugin } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { RxDBDevModePlugin } from 'rxdb/plugins/dev-mode';

addRxPlugin(RxDBDevModePlugin);

const db = await createRxDatabase({
    name: 'todoapp',
    storage: wrappedValidateAjvStorage({
        storage: getRxStorageLocalstorage()
    })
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
                done: { type: 'boolean' },
                updatedAt: { type: 'number' }
            },
            required: ['id', 'name', 'done', 'updatedAt']
        }
    }
});
```

This example uses the localStorage storage because it is free and needs no setup. For larger datasets in the browser, use the [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) or [OPFS](https://rxdb.info/rx-storage-opfs.html.md) storage. In [React Native](https://rxdb.info/react-native-database.html.md), [Expo](https://rxdb.info/articles/expo-database.html.md), [Capacitor](https://rxdb.info/capacitor-database.html.md), [Electron](https://rxdb.info/electron-database.html.md), and [Tauri](https://rxdb.info/tauri-database.html.md), use the [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md). Only the `storage` option changes.

### Read and Write Locally

All reads and writes go to the local database. None of these calls sends a network request, so they also work when the device is offline.

```ts
await db.todos.insert({
    id: crypto.randomUUID(),
    name: 'Buy milk',
    done: false,
    updatedAt: Date.now()
});

const openTodos = await db.todos.find({
    selector: { done: false },
    sort: [{ updatedAt: 'asc' }]
}).exec();

await openTodos[0].patch({ done: true, updatedAt: Date.now() });
```

Each write sets `updatedAt` to the current time. A removed document is not deleted from the storage at once. It is kept with a `_deleted` flag so that the deletion can be synced to other devices.

### Render the UI from Live Queries

In a local-first app the UI does not wait for a server response. It subscribes to a query on the local database. The query emits a new result after each change, no matter if the change comes from this tab, from another browser tab, or from the sync.

```ts
db.todos.find({
    selector: { done: false }
}).$.subscribe(openTodos => {
    renderTodoList(openTodos);
});
```

In React you use the `useLiveRxQuery` hook of the [React integration](https://rxdb.info/react.html.md) instead of the subscription. For Angular, Vue, and other frameworks, RxDB can return [signals](https://rxdb.info/reactivity.html.md).

This is also the reason why a local-first app has an [optimistic UI](https://rxdb.info/articles/optimistic-ui.html.md) without extra code. A write changes the local database, the query emits, and the screen shows the new state before the server has seen the change.

### Add the Sync Endpoints to Your Server

The [replication protocol](https://rxdb.info/replication.html.md) of RxDB needs two endpoints, one to pull and one to push changes. A third endpoint that streams changes is optional and adds realtime updates. They can be added to any backend, in any language. This example implements all three with Express and keeps the data in a `Map`, so that the whole server fits on one screen.

- `GET /api/todos/pull` returns the documents that changed after a checkpoint.
- `POST /api/todos/push` accepts changed documents from a client and returns the ones that had a conflict.
- `GET /api/todos/pull-stream` is a [Server-Sent Events](https://rxdb.info/articles/websockets-sse-polling-webrtc-webtransport.html.md#what-are-server-sent-events) stream that tells connected clients about new changes.

```ts
import express from 'express';

const app = express();
app.use(express.json());

// id -> { doc, seq }. Replace this Map with your database.
const todos = new Map();
let seq = 0;
const listeners = new Set();

app.get('/api/todos/pull', (req, res) => {
    const since = parseInt(req.query.seq, 10);
    const limit = parseInt(req.query.limit, 10);
    const rows = [...todos.values()]
        .filter(row => row.seq > since)
        .sort((a, b) => a.seq - b.seq)
        .slice(0, limit);
    const last = rows[rows.length - 1];
    res.json({
        documents: rows.map(row => row.doc),
        checkpoint: { seq: last ? last.seq : since }
    });
});

app.post('/api/todos/push', (req, res) => {
    const conflicts = [];
    const written = [];
    for (const row of req.body) {
        const newDoc = row.newDocumentState;
        const current = todos.get(newDoc.id);
        const assumed = row.assumedMasterState;
        const isConflict = current &&
            (!assumed || assumed.updatedAt !== current.doc.updatedAt);
        if (isConflict) {
            // The client did not know the latest state. Send it back.
            conflicts.push(current.doc);
        } else {
            seq = seq + 1;
            todos.set(newDoc.id, { doc: newDoc, seq });
            written.push(newDoc);
        }
    }
    if (written.length > 0) {
        const event = { documents: written, checkpoint: { seq } };
        listeners.forEach(send => send(event));
    }
    res.json(conflicts);
});

app.get('/api/todos/pull-stream', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });
    const send = event => res.write('data: ' + JSON.stringify(event) + '\n\n');
    listeners.add(send);
    req.on('close', () => listeners.delete(send));
});

app.listen(3000);
```

Two details make this server correct:

- **The checkpoint is a sequence number of the server.** The server counts up `seq` on each write. A client that asks for all changes after `seq` 41 gets each later write exactly once. Timestamps of the clients are not used for this, because the clocks of devices differ.
- **The push endpoint checks the assumed state.** Each pushed row contains the new document state and the state that the client assumed to be on the server. When the server has a different state, another client was faster. The server does not write the row and returns its current document.

### Start the Replication on the Client

On the client, `replicateRxCollection()` connects the collection with the endpoints.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';
import { Subject } from 'rxjs';

const pullStream$ = new Subject();
const eventSource = new EventSource('/api/todos/pull-stream');
eventSource.onmessage = event => pullStream$.next(JSON.parse(event.data));
// After a (re)connect, events can be missing. RESYNC runs the pull handler.
eventSource.onopen = () => pullStream$.next('RESYNC');

const replicationState = replicateRxCollection({
    collection: db.todos,
    replicationIdentifier: 'todos-http',
    live: true,
    push: {
        async handler(changeRows) {
            const response = await fetch('/api/todos/push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(changeRows)
            });
            // The server returns the documents that had a conflict.
            return await response.json();
        }
    },
    pull: {
        async handler(checkpoint, batchSize) {
            const seq = checkpoint ? checkpoint.seq : 0;
            const response = await fetch(
                '/api/todos/pull?seq=' + seq + '&limit=' + batchSize
            );
            return await response.json();
        },
        stream$: pullStream$.asObservable()
    }
});

replicationState.error$.subscribe(error => console.error(error));
```

From now on the replication runs in the background. It pushes each local write to the server, pulls the changes of other clients, and with `live: true` it keeps doing that. When a request fails because the device is offline, the replication retries. The writes that were made offline stay in the local database and are pushed when the connection is back. In production you can [send the replication errors to Sentry](https://rxdb.info/articles/sentry.html.md) instead of the console.

### Handle Conflicts

A conflict happens when two devices change the same document before they have synced. In the test of this guide, one client renamed a to-do while it was offline and another client renamed the same to-do while online. After the offline client came back, both clients showed the name of the online client.

This is the default of RxDB: when the push endpoint returns a conflict, the state of the server wins and the local change is dropped. You can replace that behavior with a [custom conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md#custom-conflict-handler) that merges both states, for example by keeping the `done` flag of one side and the `name` of the other. For data where many users edit the same document at the same time, RxDB also has a [CRDT plugin](https://rxdb.info/crdt.html.md).

## Test the Offline Behavior

A local-first app has to be tested in the states that a normal web app never reaches. Run these checks by hand or in a browser test:

1. **Offline write.** Set the network to offline in the developer tools, add a to-do, and reload the page. The to-do has to be there.
2. **Reconnect.** Go online again. The to-do has to arrive on a second device without a reload.
3. **Conflict.** Change the same to-do on two devices while one of them is offline. After the reconnect, both have to show the same state.
4. **New device.** Open the app in a fresh browser profile. It has to pull the full state from the server.
5. **Two tabs.** Open the app in two tabs of the same browser. A change in one tab has to show up in the other one. RxDB shares the data [between tabs](https://rxdb.info/rx-database.html.md#multiinstance) and runs the replication in only one of them.

## What to Add for Production

- **Authentication.** Send a token in the `headers` of the `fetch()` calls and check it in each endpoint. The server must only return and accept the documents of that user.
- **A real database on the server.** Store the documents and the sequence number in your database. The sequence must be assigned in the same transaction as the write.
- **Partial sync.** A client should not pull the data of all users. Run one replication per user, team, or project, as described in [partial sync](https://rxdb.info/partial-sync.html.md).
- **Schema migration.** Each installed client has its own database. When the schema changes, the [migration](https://rxdb.info/migration-schema.html.md) runs on the device.
- **Validation on the server.** A client can send anything. Validate pushed documents on the server with the same JSON schema.

When you do not want to write the endpoints yourself, there are replication plugins for existing backends, for example [Supabase](https://rxdb.info/replication-supabase.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), [CouchDB](https://rxdb.info/replication-couchdb.html.md), and [WebRTC](https://rxdb.info/replication-webrtc.html.md) for peer-to-peer sync without a central server. The [RxDB Server](https://rxdb.info/rx-server.html.md) provides the endpoints for a Node.js backend.

## When Not to Build Local-First

Local-first is not the right architecture for each app. The data of one user has to fit on the device, which the browser limits with a [storage quota](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md). Data that must be checked by the server before it counts, like a payment or a stock level, should not be written optimistically. The article on the [downsides of offline-first](https://rxdb.info/downsides-of-offline-first.html.md) lists more cases.

## FAQ

Store the data in a local database on the device, render the UI from live queries on that database, and add a background sync with your backend. The sync needs an endpoint to pull changes, an endpoint to push changes, and a rule for conflicts. With **[RxDB](https://rxdb.info/)** the local database, the live queries, and the sync protocol are included, and you write the pull and push endpoints on your server.

Any backend that can store documents and answer two requests, return the changes after a checkpoint and accept changed documents. Optionally it notifies clients about new changes with a stream. The backend does not have to be written in JavaScript. RxDB also has plugins for [Supabase](https://rxdb.info/replication-supabase.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), and [CouchDB](https://rxdb.info/replication-couchdb.html.md).

The server detects a conflict when a client pushes a change that is based on an outdated state. The app then decides which state wins or how both are merged. The default of RxDB keeps the state of the server. A [custom conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md#custom-conflict-handler) can merge fields, and [CRDTs](https://rxdb.info/crdt.html.md) merge concurrent changes without a decision by the server.

No. CRDTs are one way to merge concurrent changes. Most apps work with a simpler rule, like "the server state wins" or a merge function per document type. CRDTs fit when many users edit the same document at the same time, like in a text editor.

Yes. In the browser the local database stores its data in IndexedDB, OPFS, or localStorage. The browser limits the size with a quota and can evict the data of a site, so a web app should request [persistent storage](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md) and keep the server as a backup through the sync.

That depends on the backend. The client side is one call to `replicateRxCollection()` per collection. On the server you need the endpoints from this guide and a sequence number or another checkpoint on each table that is synced.

## Follow Up

- Read the full protocol in the [HTTP replication tutorial](https://rxdb.info/replication-http.html.md).
- Build the same app for mobile: [How to Build an Offline-First React Native App](https://rxdb.info/articles/offline-first-react-native-app.html.md).
- Learn the basics of RxDB in the [Quickstart](https://rxdb.info/quickstart.html.md).
- Run the [quickstart project](https://github.com/pubkey/rxdb-quickstart), a to-do app with peer-to-peer sync.
- Read about the idea and its limits in [Why Local-First Software Is the Future and its Limitations](https://rxdb.info/articles/local-first-future.html.md).
- Check out the [RxDB GitHub repository](/code/) and leave a star ⭐.
