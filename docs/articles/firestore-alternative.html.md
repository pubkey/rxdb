# Firestore Alternatives - Backends Compared, RxDB on the Client

> Compare the Firestore alternatives Supabase, PocketBase, Appwrite, MongoDB Atlas, DynamoDB and Convex, and see how RxDB adds offline-first sync on top of any of them.

import {Faq, FaqItem} from '@site/src/components/faq';

# RxDB - The Firestore Alternative That Can Sync with Your Own Backend

When you search for a **Firestore alternative**, you find two different kinds of products. The first kind replaces the Firestore **server**: hosted backends like Supabase, MongoDB Atlas, Appwrite, or Amazon DynamoDB. The second kind replaces the Firestore **client SDK**: a database that runs inside your app, stores the data on the device, and syncs with a backend of your choice.

[RxDB](https://rxdb.info/) belongs to the second kind. It is a [local-first](https://rxdb.info/articles/local-first-future.html.md) NoSQL database for JavaScript that runs in the [browser](https://rxdb.info/articles/browser-database.html.md), in [React Native](https://rxdb.info/react-native-database.html.md), in [Electron](https://rxdb.info/electron-database.html.md), and in [Node.js](https://rxdb.info/nodejs-database.html.md). It can replicate with Firestore itself, with one of the hosted backends above, or with your own server. This page explains what Firestore is, compares the server alternatives in a table, shows where the documented limits of Firestore are, and how RxDB works as an alternative.

## What is Firestore?

Cloud Firestore is the hosted document database of Firebase and Google Cloud. Your app talks to it through the Firebase SDK, which gives you realtime listeners, security rules, and an offline cache. There is no server to operate, which is why Firestore is a popular choice to get an app online fast.

Firestore is a good product for that job. The trouble starts when your app has to work offline for long periods, when the read volume grows, or when you want to move to a different backend.

## Firestore Alternatives Compared

The alternatives that replace the Firestore server differ in their data model, in their license, and in how they are billed. Most of them have one thing in common: their client SDK has no documented offline mode that stores data on the device and queues writes. All statements in this table were checked against the linked official pages on December 10, 2026.

| Alternative | Data model | License and hosting | Realtime | Offline in the official client SDK | Billing |
|:--- |:--- |:--- |:--- |:--- |:--- |
| **[Supabase](https://supabase.com/docs/guides/database/overview)** | Relational (Postgres) | Apache 2.0, cloud or [self-hosted](https://supabase.com/docs/guides/self-hosting) | ✅ [Postgres Changes](https://supabase.com/docs/guides/realtime) | ❌ Not documented | Plan, compute per hour, and usage ([pricing](https://supabase.com/pricing)) |
| **[PocketBase](https://pocketbase.io/docs/collections/)** | Relational (SQLite) | MIT, [self-hosted only](https://pocketbase.io/faq/) | ✅ [Realtime API](https://pocketbase.io/docs/api-realtime/) over SSE | ❌ Not documented | Free, you run the server |
| **[Appwrite](https://appwrite.io/docs/products/databases)** | Relational tables, optional documents | BSD 3-Clause, cloud or [self-hosted](https://appwrite.io/docs/advanced/self-hosting) | ✅ [Realtime](https://appwrite.io/docs/apis/realtime) | ⚠️ A [pattern](https://appwrite.io/docs/products/databases/offline) with a separate local store | Plan quota, then overage ([pricing](https://appwrite.io/pricing)) |
| **[MongoDB Atlas](https://www.mongodb.com/docs/manual/core/document/)** | Documents (BSON) | SSPL server, managed cloud or self-managed | ⚠️ [Change streams](https://www.mongodb.com/docs/manual/changeStreams/) on the server | ❌ Device Sync [was removed](https://www.mongodb.com/docs/atlas/app-services/sync/device-sync-deprecation/) on September 30, 2025 | Per cluster hour ([pricing](https://www.mongodb.com/pricing)) |
| **[Amazon DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)** | Key-value and documents | Managed AWS service | ⚠️ [Streams](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Streams.html) on the server | ❌ Amplify DataStore is Gen 1 only | Per read and write request ([pricing](https://aws.amazon.com/dynamodb/pricing/)) |
| **[Convex](https://docs.convex.dev/database)** | Documents with relations | FSL-1.1-Apache-2.0 (fair source), cloud or [self-hosted](https://docs.convex.dev/self-hosting) | ✅ [Reactive queries](https://docs.convex.dev/realtime) | ❌ No on-disk persistence documented | Per developer and usage ([pricing](https://www.convex.dev/pricing)) |
| **[Firebase Realtime Database](https://firebase.google.com/docs/database)** | One JSON tree | Hosted by Google | ✅ Listeners | ⚠️ Apple and Android, [not on the web](https://firebase.google.com/docs/database/rtdb-vs-firestore) | Per GB stored and downloaded ([billing](https://firebase.google.com/docs/database/usage/billing)) |

Notes on the rows:

- **Supabase** gives each project "a full Postgres database, not a Postgres abstraction" ([docs](https://supabase.com/docs/guides/database/overview)). Its partner catalog lists RxDB as one of the tools that add offline support ([catalog](https://supabase.com/partners/catalog/rxdb)).
- **PocketBase** is one executable with an embedded SQLite. Its FAQ answers the hosting question with "No. PocketBase is self-hosted only." ([FAQ](https://pocketbase.io/faq/)).
- **Appwrite** describes offline sync as a pattern where the app "saves it locally on their device via local-first data stores like IndexedDB, LocalStorage, SQLite, or RxDB" ([docs](https://appwrite.io/docs/products/databases/offline)).
- **MongoDB Atlas** had an offline-first client with Realm and Atlas Device Sync. That product is gone, see the [MongoDB Realm alternative](https://rxdb.info/articles/alternatives/mongodb-realm-alternative.html.md) page.
- **Amazon DynamoDB** bills like Firestore: "You are billed per read or write request consumed" ([pricing](https://aws.amazon.com/dynamodb/pricing/)). The offline layer of AWS was Amplify DataStore, which exists only in Amplify Gen 1. The Amplify docs state that "Amplify Gen 1 has entered maintenance mode and will reach end of life on May 1, 2027" ([docs](https://docs.amplify.aws/react/build-a-backend/data/)). See the [AWS Amplify DataStore alternative](https://rxdb.info/articles/alternatives/aws-amplify-datastore-alternative.html.md) page.
- **Convex** states that its license "is a fair source license" and that the code becomes Apache 2.0 after two years ([self-hosting docs](https://docs.convex.dev/self-hosting)).
- **Firebase Realtime Database** is the older database of Firebase. See the [Firebase Realtime Database alternative](https://rxdb.info/articles/firebase-realtime-database-alternative.html.md) page.

So a move from Firestore to one of these backends changes the billing, the data model, or the hosting. It does not give the app an offline mode. That part is solved on the client, and this is where RxDB fits: it runs on top of the backend that you pick, with replication plugins for [Supabase](https://rxdb.info/replication-supabase.html.md), [Appwrite](https://rxdb.info/replication-appwrite.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), and [Firestore](https://rxdb.info/replication-firestore.html.md), and with the [HTTP replication](https://rxdb.info/replication-http.html.md) for every other backend.

## Where Firestore Falls Short

All statements in this section are taken from the official Firebase documentation, checked on December 9, 2026.

### 1. Every Document Read Is Billed

Firestore charges for "the number of documents you read, write, and delete" ([Firestore pricing](https://firebase.google.com/docs/firestore/pricing)). In the Standard edition in `us-central1`, the list price is **$0.03** per `100,000` document reads and **$0.09** per `100,000` document writes, with a free quota of `50,000` reads and `20,000` writes per day ([Google Cloud pricing](https://cloud.google.com/firestore/pricing)).

Let's say your app shows a list of `500` documents and `10,000` users open it once per day. This means 5 million reads per day and about 150 million reads per month. After the free quota this costs about **$45 per month** for one list on one screen. Every additional screen, every reload, and every new listener adds to that number.

Listeners are billed again after a connection loss. With offline persistence enabled, a listener that was "disconnected for more than 30 minutes" is charged "as if you had issued a brand-new query". Without offline persistence this happens on every reconnect ([Firestore pricing](https://firebase.google.com/docs/firestore/pricing)).

### 2. The Offline Mode Is a Cache

Firestore stores a copy of the documents that your app has already loaded. It is a cache of the server state and it has limits:

- **Disabled on the web by default**: "For the web, offline persistence is disabled by default" and it is "supported only by the Chrome, Safari, and Firefox web browsers" ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)).
- **Size threshold**: The default cache size is `40 MB` on the web ([JS SDK reference](https://firebase.google.com/docs/reference/js/firestore_.persistentcachesettings)) and `100 MB` on Android and Apple platforms. When the cache grows beyond that, Firestore "periodically attempts to clean up older, unused documents".
- **Slow offline queries**: "By default, the Firestore SDK scans all documents in a collection in its local cache when executing offline queries. With this default behavior, offline query performance can suffer when users are offline for long periods of time."
- **Only cached data**: A query that runs offline only returns the documents that an earlier query has loaded while the device was online.

### 3. Last Write Wins

When two clients change the same document, Firestore does not merge them: "For multiple changes to the same document, it's last write wins" ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). The edit of the user who synced first is overwritten without a notice. You can prevent this with transactions, but "transactions will fail when the client is offline" ([transaction docs](https://firebase.google.com/docs/firestore/manage-data/transactions)).

### 4. Query Limits

The Standard edition has fixed query limits ([query docs](https://firebase.google.com/docs/firestore/query-data/queries)):

- `or`, `in`, and `array-contains-any` queries are "limited to 30 disjunctions".
- "Only a single `not-in` or `!=` is allowed per query", and `not-in` "supports up to 10 comparison values".
- A document can have a maximum size of `1 MiB` ([quotas](https://firebase.google.com/docs/firestore/quotas)).

Text search became generally available in October 2026, but it "requires a Firestore Enterprise edition database" ([text search docs](https://firebase.google.com/docs/firestore/solutions/search)). It runs through pipeline operations. "Pipeline operations don't have realtime and offline capabilities" ([pipeline docs](https://firebase.google.com/docs/firestore/pipelines/get-started-with-pipelines)).

### 5. Your Client Code Is Bound to One Vendor

The Firestore SDK only talks to Firestore. Queries, listeners, security rules, and the offline cache are all specific to that one service. You can export your data, and the "output of a managed export uses the LevelDB log format" ([export docs](https://firebase.google.com/docs/firestore/manage-data/export-import)). But the data is the small part of a migration. When you move to another backend, you have to rewrite the whole data layer of your client.

## What RxDB Does Differently

RxDB turns the architecture around. The database on the device is the **source of truth** for your app. All reads and writes go to the [local database](https://rxdb.info/articles/local-database.html.md), and a [Sync Engine](https://rxdb.info/replication.html.md) replicates the changes with the backend in the background.

### 1. Reads Are Local and Not Billed

A query in RxDB runs against the local storage. It does not create a network request, so there is nothing to bill. The replication only transfers documents that have changed since the last [checkpoint](https://rxdb.info/replication.html.md). In the example from above, a user who opens the list of `500` documents every day causes `500` document reads once, and afterward only the changed documents are read from the server.

### 2. Offline-First Instead of an Offline Cache

The whole dataset of the user is stored on the device, with the indexes that you define in the [schema](https://rxdb.info/rx-schema.html.md). Queries use these indexes and return complete results without a connection. There is no cache threshold that removes documents. The app can also start [offline](https://rxdb.info/offline-first.html.md) and write data before it has ever reached the server.

### 3. Custom Conflict Handling

By default, RxDB keeps the server state on a conflict. You can replace that with your own [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) per collection. The handler gets both document states and returns the merged document.

```ts
import type { RxConflictHandler } from 'rxdb';

type TodoDocType = {
    id: string;
    title: string;
    notes: string;
    updatedAt: number;
};

export const todoConflictHandler: RxConflictHandler<TodoDocType> = {
    // conflicts are only resolved when the two states differ
    isEqual(a, b) {
        return a.updatedAt === b.updatedAt;
    },
    resolve(input) {
        // keep the title from the server, but do not lose the notes of the user
        return {
            ...input.realMasterState,
            notes: input.newDocumentState.notes
        };
    }
};
```

### 4. Any Backend

The replication protocol is not bound to a vendor. There are plugins for [Firestore](https://rxdb.info/replication-firestore.html.md), [Supabase](https://rxdb.info/replication-supabase.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), [Appwrite](https://rxdb.info/replication-appwrite.html.md), [CouchDB](https://rxdb.info/replication-couchdb.html.md), and [GraphQL](https://rxdb.info/replication-graphql.html.md). For your own server you implement two [HTTP endpoints](https://rxdb.info/replication-http.html.md). When you switch the backend, you replace the replication plugin. The schemas, queries, and UI code of your app stay the same.

### 5. Queries Without Server Limits

RxDB runs [Mango queries](https://rxdb.info/rx-query.html.md) on the device, so the query limits of a server do not apply. Each query can be [observed](https://rxdb.info/rx-query.html.md#observe), which re-renders your UI when the result changes. Local [full-text search](https://rxdb.info/fulltext-search.html.md) and [vector search](https://rxdb.info/articles/javascript-vector-database.html.md) also work offline.

### 6. Open Source

The RxDB core is licensed under Apache 2.0 and developed in the open. As of December 9, 2026, the [RxDB repository](https://github.com/pubkey/rxdb) has `23,449` GitHub stars and the [`rxdb` npm package](https://www.npmjs.com/package/rxdb) was downloaded `560,926` times in the last 30 days.

## Code Sample: Keep Firestore and Move the Reads to the Client

You do not have to leave Firestore on day one. The [Firestore replication plugin](https://rxdb.info/replication-firestore.html.md) keeps Firestore as your backend while your app reads from and writes to RxDB.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { replicateFirestore } from 'rxdb/plugins/replication-firestore';
import { initializeApp } from 'firebase/app';
import { getFirestore, collection } from 'firebase/firestore';

const projectId = 'my-project-id';
const app = initializeApp({ projectId /* ... */ });
const firestoreDatabase = getFirestore(app);

const db = await createRxDatabase({
    name: 'mydb',
    storage: getRxStorageLocalstorage()
});

await db.addCollections({
    todos: {
        schema: {
            title: 'todo schema',
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                title: { type: 'string' },
                done: { type: 'boolean' }
            },
            required: ['id', 'title', 'done']
        }
    }
});

const replicationState = replicateFirestore({
    replicationIdentifier: `https://firestore.googleapis.com/${projectId}`,
    collection: db.todos,
    firestore: {
        projectId,
        database: firestoreDatabase,
        collection: collection(firestoreDatabase, 'todos')
    },
    pull: {},
    push: {},
    live: true
});

// This query runs on the device and is not billed by Firestore.
db.todos.find({
    selector: { done: false }
}).$.subscribe(todos => {
    console.log('open todos: ' + todos.length);
});
```

Notice that existing Firestore documents need a `serverTimestamp` field before they can be replicated. The [plugin documentation](https://rxdb.info/replication-firestore.html.md#using-the-replication-with-an-already-existing-firestore-database-state) shows how to add it.

## Code Sample: Sync with Your Own Backend

When you want to leave Firestore completely, you replace the replication and keep everything else. The following example syncs the same collection with a custom HTTP server. The `pull` handler fetches the documents that have changed since the last checkpoint, and the `push` handler sends the local writes to the server.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';

const replicationState = replicateRxCollection({
    collection: db.todos,
    replicationIdentifier: 'my-todos-http-api',
    pull: {
        handler: async (lastCheckpoint, batchSize) => {
            const url = 'https://example.com/api/todos/pull' +
                '?checkpoint=' + encodeURIComponent(JSON.stringify(lastCheckpoint)) +
                '&limit=' + batchSize;
            const response = await fetch(url);
            // must return { documents: [...], checkpoint: {...} }
            return await response.json();
        }
    },
    push: {
        handler: async (changedRows) => {
            const response = await fetch('https://example.com/api/todos/push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(changedRows)
            });
            // must return the conflicting documents, or an empty array
            return await response.json();
        }
    },
    live: true
});
```

The [HTTP replication guide](https://rxdb.info/replication-http.html.md) contains the matching server code.

## When Firestore Still Makes Sense

RxDB is not the better choice for every app.

- **You have no backend team and your app is mostly online**: Firestore with security rules gives you a working backend without a server. RxDB does not replace your server, it needs one to sync with.
- **Your dataset does not fit on the device**: A local-first database stores the data of the user on the device. When each user works on gigabytes of shared data, a cloud-first database or a [partial sync](https://rxdb.info/partial-sync.html.md) is the better fit.
- **Your read volume is small**: When you stay inside the free quota, the read billing is not a problem that you have to solve.
- **You need server-side text search or joins**: The Firestore Enterprise edition has both, as long as you do not need them offline.

Also keep in mind that RxDB is a JavaScript database. For native Swift or Kotlin apps the Firebase SDKs are the right tool.

## FAQ

It depends on which part of Firestore you want to replace. When you want a different hosted backend, Supabase, MongoDB Atlas, and Appwrite are common choices. When you want offline-first storage on the client, local queries that are not billed, and the freedom to pick any backend, **[RxDB](https://rxdb.info/)** is the alternative to the Firestore client SDK. Both can be combined, because RxDB has replication plugins for [Supabase](https://rxdb.info/replication-supabase.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), and [Appwrite](https://rxdb.info/replication-appwrite.html.md).

Yes, but only as a cache. Offline persistence is enabled by default on Android and Apple platforms and "disabled by default" on the web. The default cache size is `40 MB` on the web and `100 MB` on mobile, and offline queries scan all cached documents of a collection by default ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). For apps that have to work offline for days, an [offline-first](https://rxdb.info/offline-first.html.md) database is the safer choice.

Yes. The [Firestore replication plugin](https://rxdb.info/replication-firestore.html.md) runs a two-way realtime sync between RxDB on the client and Firestore on the server. Your app reads and writes locally, and Firestore stays your backend. This is also the easiest first step of a migration.

Firestore bills each document that a query or listener reads. With RxDB the queries run against the local database, which is not billed. The replication reads each document from Firestore once and afterward only when it has changed. The effect is largest in read-heavy apps where the same documents are shown many times.

Firestore uses last write wins: "For multiple changes to the same document, it's last write wins" ([offline data docs](https://firebase.google.com/docs/firestore/manage-data/enable-offline)). RxDB lets you define a [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) per collection that merges both document states.

Yes. The RxDB core, the replication plugins, and several storages are open source under the Apache 2.0 license. Some storages with higher performance, like the [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) and [SQLite](https://rxdb.info/rx-storage-sqlite.html.md) storage, are part of the paid [Premium Plugins](/premium/).

## Comparison Table

| Feature | Firestore (Standard edition) | RxDB |
|:--- |:--- |:--- |
| **Runs on** | Google Cloud, accessed over the network | The device of the user |
| **Backend** | Firestore only | Any: Firestore, Supabase, MongoDB, Appwrite, CouchDB, GraphQL, custom HTTP |
| **Read billing** | Per document read | Local reads are not billed |
| **Offline on the web** | ⚠️ Disabled by default, cache of `40 MB` by default | ✅ Local database is the source of truth |
| **Offline queries** | ⚠️ Scan all cached documents of a collection by default | ✅ Use the indexes of the schema |
| **Start the app offline** | ⚠️ Only with previously cached data | ✅ |
| **Conflict handling** | Last write wins | Custom conflict handler |
| **Query limits** | 30 disjunctions, one `not-in` or `!=` per query | No server limits, Mango queries run locally |
| **Text search** | ❌ Enterprise edition only, not offline | ✅ Local [full-text search](https://rxdb.info/fulltext-search.html.md) (Premium) |
| **Realtime updates** | ✅ Snapshot listeners | ✅ Observable queries |
| **Hosted backend included** | ✅ | ❌ You bring your own |
| **License** | Proprietary service | Apache 2.0 core |

## Follow Up

Now that you know where the two differ, the fastest way to decide is to run RxDB next to your existing Firestore project with the replication plugin and compare the read counts in the Firebase console.

More resources:
- [RxDB Quickstart](https://rxdb.info/quickstart.html.md)
- [Firestore Replication Plugin](https://rxdb.info/replication-firestore.html.md)
- [RxDB Sync Engine](https://rxdb.info/replication.html.md)
- [Custom Conflict Resolution](https://rxdb.info/transactions-conflicts-revisions.html.md)
- [Firebase Realtime Database Alternative](https://rxdb.info/articles/firebase-realtime-database-alternative.html.md)
- [RxDB GitHub Repository](/code/) (leave a star ⭐)
