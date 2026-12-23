---
title: CouchDB Alternatives - Server Databases and RxDB on the Client
slug: couchdb-alternative.html
description: Compare the alternatives to CouchDB. See which server databases replace it and how RxDB adds local queries, offline support, and sync on the client.
image: /headers/alternatives/couchdb-alternative.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {Timeline} from '@site/src/components/timeline';
import { HeadlineWithIcon } from '@site/src/components/headline-with-icon';

# <HeadlineWithIcon h1 icon={<img src="/files/icons/couchdb.svg" alt="CouchDB" />}>RxDB as a CouchDB Alternative</HeadlineWithIcon>

[Apache CouchDB](https://couchdb.apache.org/) is a document database with an HTTP API and a replication protocol that syncs data between nodes that are not always connected. When you search for a **CouchDB alternative**, you are in one of two situations. You want a different database on the server, or you want what CouchDB promises for the client: an app that works [offline](../../offline-first.md) and syncs later. [RxDB](https://rxdb.info/) is an answer to the second one.

This page explains what CouchDB is, which server databases replace it, where it falls short on the client, and how RxDB runs [local queries](../../rx-query.md) on the device while it [replicates with CouchDB](../../replication-couchdb.md) or with any other backend.

<RxdbLogo alt="CouchDB Alternative" />

## Two Kinds of CouchDB Alternatives

The answer depends on which part of CouchDB you want to replace.

**You want a different server database.** RxDB does not run your backend, so one of these fits better:

| Alternative | What it is | How close it is to CouchDB |
|:--- |:--- |:--- |
| [IBM Cloudant](./cloudant-alternative.md) | Managed database service by IBM | Based on CouchDB, same HTTP API and replication |
| [Couchbase Server](./couchbase-alternative.md) | Distributed document database with a SQL-like query language | Different product, not compatible with the CouchDB API |
| MongoDB | Document database with a binary protocol and drivers | Similar JSON documents and query style, no HTTP document API |
| PostgreSQL | Relational database with `jsonb` columns | Stores JSON, adds joins and transactions over many rows |

**You want an offline-capable client.** CouchDB itself cannot do that, because it is a server. The CouchDB website says it like this:

> CouchDB is built for servers (from a Raspberry Pi to big cloud installations), while PouchDB is built for mobile & web-browsers.

So the client-side alternatives are [PouchDB](./pouchdb-alternative.md) and RxDB. The rest of this page is about that second case.

## A Short History of CouchDB

<p align="center">
  <img src="/files/icons/couchdb-text.svg" alt="CouchDB alternative" height="80" className="img-padding" />
</p>

CouchDB was started by Damien Katz in 2005 and became an Apache project in 2008. It stores JSON documents in named databases and exposes every operation as an HTTP request. Each document has a revision field (`_rev`) which is the basis of its conflict detection.

The best known feature is the [Couch Replication Protocol](https://docs.couchdb.org/en/stable/replication/protocol.html). Two nodes exchange the changes since their last checkpoint, in both directions, and continue where they stopped after a connection loss. This makes CouchDB a good fit for servers that are not always connected to each other.

### A Brief Timeline

<Timeline>

- **2005** - Damien Katz starts the development of CouchDB
- **2008** - CouchDB becomes a project of the Apache Software Foundation
- **2010** - Version 1.0 is released
- **2014** - IBM acquires Cloudant, a hosted service based on CouchDB
- **2016** - [CouchDB 2.0](https://blog.couchdb.org/2016/09/20/2-0/) adds clustering and the Mango query language
- **2020** - [CouchDB 3.0](https://blog.couchdb.org/2020/02/26/3-0/) is released
- **2026** - CouchDB 3.5.4 is released on December 8, 2026

</Timeline>

CouchDB is maintained and still gets releases. It is a stable choice for the server.

## What is RxDB?

RxDB (Reactive Database) is a local-first, NoSQL database for JavaScript applications. It runs in the browser, Node.js, Electron, React Native, Capacitor, Deno, and Bun. Your app reads and writes to a database on the device, and a [Sync Engine](../../replication.md) replicates the changes with the backend in the background.

RxDB was first built on top of PouchDB and the CouchDB protocol. In [version 10.0.0](../../releases/10.0.0.md) the storage layer was abstracted, so that RxDB does not depend on PouchDB anymore. The lessons from these years are the reason for the sections below.

## Where CouchDB Falls Short on the Client

### 1. CouchDB Is a Server Process

CouchDB cannot run inside a browser tab or inside a React Native app. When your app talks to CouchDB directly, every read is an HTTP request. The read is as slow as the network, and it fails when the user is offline.

### 2. The Replication Protocol Was Made for Servers

To stay compatible with CouchDB, a client has to speak the Couch Replication Protocol. The protocol compares the revisions of each changed document on both sides with a [`_revs_diff`](https://docs.couchdb.org/en/stable/replication/protocol.html) request, so the client has to keep the revision history of its documents and not only the current state. This costs disk space and requests on a device where both are limited.

### 3. Conflicts Are Resolved After the Fact

When two nodes change the same document, CouchDB stores both revisions and picks a winner. The [CouchDB documentation](https://docs.couchdb.org/en/stable/replication/conflicts.html) describes it like this:

> By default, CouchDB picks one arbitrary revision as the "winner", using a deterministic algorithm so that the same choice will be made on all peers.

A normal read returns only the winner and gives "no indication as to whether other conflicting revisions exist or not". To merge the data, your app has to request the document with `conflicts=true`, load the other revisions, write the merged state, and delete the losing revisions. When you forget this, the changes of one user are hidden.

### 4. Queries Need a Matching Index on the Server

CouchDB queries run with MapReduce views or with Mango. Both run on the server. When a Mango query has no index that fits, CouchDB falls back to the `_all_docs` index, which according to the [`_find` documentation](https://docs.couchdb.org/en/stable/api/database/find.html) "can be arbitrarily slow". CouchDB also has no observable queries. The changes feed tells your app that a document has changed, and your app has to work out which query results are affected.

### 5. Six Connections per Browser Tab

CouchDB streams changes over HTTP/1.1 long polling. A browser allows about six open connections per host, so a tab can keep about six CouchDB databases in sync at the same time. This is solved with a proxy that speaks HTTP/2. The [replication documentation](../../replication-couchdb.md#limitations) has an nginx configuration for it.

## What RxDB Does Differently

RxDB keeps the idea of CouchDB, documents with revisions that sync between nodes, and moves the database to the device.

### 1. Queries Run on the Device

A query in RxDB runs against the local storage and uses the indexes of your [schema](../../rx-schema.md). It does not create a network request. The app can start offline, read, and write, and the changes are pushed when the connection is back.

### 2. Only the Current Document State Is Stored

The [CouchDB replication plugin](../../replication-couchdb.md) of RxDB does not use the Couch Replication Protocol. It uses the RxDB Sync Engine on top of the normal CouchDB HTTP API and pulls and pushes documents in batches. The client stores the newest version of each document and no revision tree.

### 3. Conflicts Are Resolved During Replication

When a push is rejected because the server has a newer state, RxDB calls the [conflict handler](../../transactions-conflicts-revisions.md) of the collection. You write the merge logic once per collection, and no conflicting revisions are left behind in the database.

### 4. Observable Queries

Each query can be [observed](../../rx-query.md#observe). When a document changes, by a local write, another browser tab, or the replication, the query emits the new result and your UI re-renders. RxDB uses the [EventReduce algorithm](https://github.com/pubkey/event-reduce) to update the result without running the query again in most cases.

### 5. Any Storage and Any Backend

The storage layer is swappable. You start with the free [localStorage](../../rx-storage-localstorage.md) storage, and move to [IndexedDB](../../rx-storage-indexeddb.md) <PremiumIcon />, [OPFS](../../rx-storage-opfs.md) <PremiumIcon />, or [SQLite](../../rx-storage-sqlite.md) <PremiumIcon /> when the app grows. Switching storages is a configuration change, not a rewrite.

The same is true for the backend. When you move away from CouchDB later, you replace the replication plugin with [HTTP](../../replication-http.md), [GraphQL](../../replication-graphql.md), [Supabase](../../replication-supabase.md), [MongoDB](../../replication-mongodb.md), or [WebRTC](../../replication-webrtc.md). The schemas, queries, and UI code stay the same.

### 6. Adoption

As of December 10, 2026, the [RxDB repository](https://github.com/pubkey/rxdb) has `23,456` GitHub stars, the [PouchDB repository](https://github.com/pouchdb/pouchdb) has about `18,000`, and the [CouchDB repository](https://github.com/apache/couchdb) has about `7,000`. In the 30 days before December 8, 2026, the [`rxdb` npm package](https://www.npmjs.com/package/rxdb) was downloaded `560,926` times and the [`pouchdb` package](https://www.npmjs.com/package/pouchdb) `321,907` times. CouchDB is a server and has no comparable npm package.

## Code Sample: Keep CouchDB and Move the Reads to the Client

You do not have to replace CouchDB. The replication plugin keeps CouchDB as your backend while your app reads from and writes to RxDB.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { replicateCouchDB } from 'rxdb/plugins/replication-couchdb';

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

const replicationState = replicateCouchDB({
    replicationIdentifier: 'my-couchdb-replication',
    collection: db.todos,
    // url to the CouchDB database
    url: 'http://example.com/db/todos/',
    live: true,
    pull: {},
    push: {}
});

// This query runs on the device and also works offline.
db.todos.find({
    selector: { done: false }
}).$.subscribe(todos => {
    console.log('open todos: ' + todos.length);
});
```

When your CouchDB requires a login, pass a `fetch` method that adds the credentials. The plugin exports `getFetchWithCouchDBAuthorization()` for that, see the [auth example](../../replication-couchdb.md#auth-example).

## Code Sample: Custom Conflict Handling

By default, RxDB keeps the server state on a conflict. To merge both states, set a conflict handler on the collection. The handler gets the state of the server (`realMasterState`) and the state of the client (`newDocumentState`) and returns the document to store.

```ts
import type { RxConflictHandler } from 'rxdb';

type TodoDocType = {
    id: string;
    title: string;
    done: boolean;
    updatedAt: number;
};

export const todoConflictHandler: RxConflictHandler<TodoDocType> = {
    // conflicts are only resolved when the two states differ
    isEqual(a, b) {
        return a.updatedAt === b.updatedAt;
    },
    resolve(input) {
        // keep the title from the server, a todo that was done once stays done
        return {
            ...input.realMasterState,
            done: input.realMasterState.done || input.newDocumentState.done
        };
    }
};
```

For data where many users edit the same document, the [CRDT plugin](../../crdt.md) merges the changes without a handwritten handler.

<MigrationAgentPrompt
    from="CouchDB"
    task="Replace the direct CouchDB calls in this project with a local RxDB database that syncs with CouchDB over the RxDB CouchDB replication. Then show me the difference in read latency and offline support"
/>

## When CouchDB Still Makes Sense

RxDB is not the right choice for every project that uses CouchDB.

- **You need a server database.** RxDB runs on the client. It needs a backend to sync with, and CouchDB is a good one.
- **You replicate between servers.** For sync between data centers or between sites with an unstable connection, the Couch Replication Protocol is battle-tested. Keep it.
- **Your clients are not JavaScript.** RxDB is a JavaScript database. Other clients talk to CouchDB over HTTP.
- **You replicate attachments.** The CouchDB replication plugin of RxDB does not replicate [attachments](../../rx-attachment.md).
- **You depend on the protocol on the client.** When other tools read the revision trees that your clients write, stay with [PouchDB](./pouchdb-alternative.md).

## FAQ

<Faq>
<FaqItem question="What are the best alternatives to CouchDB?">

It depends on the part you want to replace. For the server, IBM Cloudant has the same API as a managed service, and MongoDB, Couchbase Server, and PostgreSQL are common replacements with a different API. For an offline-capable JavaScript client, the alternatives are PouchDB and RxDB.

</FaqItem>
<FaqItem question="Does RxDB replace CouchDB?">

No. RxDB is a client-side database and CouchDB is a server. RxDB replaces the direct HTTP calls from your app to CouchDB, and it replaces PouchDB. Your CouchDB server can stay and is synced with the [CouchDB replication plugin](../../replication-couchdb.md).

</FaqItem>
<FaqItem question="Can I use RxDB without CouchDB?">

Yes. CouchDB is one of many backends. RxDB replicates with your own [HTTP endpoints](../../replication-http.md), GraphQL, Supabase, MongoDB, Firestore, or with other clients over WebRTC. It also works with no backend at all.

</FaqItem>
<FaqItem question="How does conflict resolution differ between CouchDB and RxDB?">

CouchDB stores all conflicting revisions and picks one as the winner. Your app has to detect and merge the others later. RxDB calls the conflict handler of the collection during the replication, so each conflict is resolved once and no conflicting revisions are kept.

</FaqItem>
<FaqItem question="Does RxDB use the CouchDB replication protocol?">

No. The plugin uses the RxDB Sync Engine over the normal CouchDB HTTP API. This is why the client stores only the newest version of a document. It also means that the plugin does not replicate attachments.

</FaqItem>
<FaqItem question="Is RxDB free?">

The RxDB core, including the CouchDB replication, the localStorage storage, and a [SQLite storage](../../rx-storage-sqlite.md), is open source under Apache 2.0. Faster storages like IndexedDB, OPFS, and Premium SQLite are part of [RxDB Premium](/premium/).

</FaqItem>
</Faq>

## Comparison Table

| Feature | CouchDB | RxDB |
|:--- |:--- |:--- |
| **Runs on** | Server | The device of the user |
| **Works as a backend** | ✅ | ❌ You bring your own |
| **Reads while offline** | ❌ Each read is an HTTP request | ✅ Local queries |
| **Observable queries** | ❌ Changes feed only | ✅ |
| **Query language** | MapReduce views and Mango, on the server | MongoDB-style (Mango) queries, on the device |
| **Conflict handling** | Stores all revisions, app merges later | Conflict handler during replication, CRDT plugin |
| **Data stored on the client** | With PouchDB: documents and their revision history | Newest version of each document |
| **Server-to-server replication** | ✅ Couch Replication Protocol | ❌ |
| **Attachment replication** | ✅ | ❌ Not with the CouchDB plugin |
| **Backends** | CouchDB and compatible servers | CouchDB, HTTP, GraphQL, Supabase, MongoDB, Firestore, WebRTC |
| **License** | Apache 2.0 | Apache 2.0 core |

## Follow Up

Now that you know where the two differ, the fastest way to decide is to run RxDB next to your existing CouchDB with the replication plugin and compare the read latency of your app.

More resources:
- [RxDB Quickstart](../../quickstart.md)
- [CouchDB Replication Plugin](../../replication-couchdb.md)
- [RxDB Sync Engine](../../replication.md)
- [Custom Conflict Resolution](../../transactions-conflicts-revisions.md)
- [RxDB as a PouchDB Alternative](./pouchdb-alternative.md)
- [The Future of Local-First](../local-first-future.md)
- [RxDB GitHub Repository](/code/) (leave a star ⭐)
