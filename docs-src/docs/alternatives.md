---
title: Alternatives for realtime local-first JavaScript applications and local databases
slug: alternatives.html
description: Explore real-time, local-first JS alternatives to RxDB. Compare Firebase, Meteor, AWS, CouchDB, and more for robust, seamless web/mobile app development.
image: /headers/alternatives.jpg
---


# Alternatives for realtime offline-first JavaScript applications

To give you an augmented view over the topic of client side JavaScript databases, this page contains all known alternatives to **RxDB**. Remember that you are reading this inside of the RxDB documentation, so everything is **opinionated**.
If you disagree with anything or think that something is missing, make a pull request to this file on the RxDB github repository.

:::note
RxDB has these main benefits:

- RxDB is a battle proven tool [widely used](/#reviews) by companies in real projects in production.
- RxDB is not VC funded and therefore does not require you to use a specific cloud service to rip you off. RxDB can be used with your [own backend](./replication-http.md) or no backend at all.
- RxDB has a working business model of selling [premium plugins](/premium/) which ensures that RxDB will be maintained and improved continuously while many alternatives are dead already or seem to die soon.
- RxDB has years (since 2016) of performance optimization, bug fixing and feature adding. It is just working as is and there are close to zero [open issues](https://github.com/pubkey/rxdb/issues).

<RxdbLogo alt="JavaScript Database" />

:::


--------------------------------------------------------------------------------

<!--
  DO NOT ADD ANY LINKS TO THE PROJECTS.
  THEY WOULD HAVE TO BE UPDATED EVERY FEW MONTHS AND I DO NOT WANT TO MAINTAIN THEM.
-->

## Alternatives to RxDB

[RxDB](https://rxdb.info) is an **observable**, **replicating**, **[local first](./offline-first.md)**, **JavaScript** database. So it makes only sense to list similar projects as alternatives, not just any database or JavaScript store library. However, I will list up some projects that RxDB is often compared with, even if it only makes sense for some use cases.
Here are the alternatives to RxDB:

### Firebase

<p align="center">
  <img src="./files/alternatives/firebase.svg" alt="firebase alternative" 
  className="img-padding"
  height="60" />
</p>

Firebase is a **platform** developed by Google for creating mobile and web applications. Firebase has many features and products, two of which are client side databases. The [Realtime Database](./articles/firebase-realtime-database-alternative.md) and the [Cloud Firestore](./articles/firestore-alternative.md).

#### Firebase - Realtime Database

The firebase realtime database was the first database in firestore. It has to be mentioned that in this context, "realtime" means **"realtime replication"**, not "realtime computing". The firebase realtime database stores data as a big unstructured JSON tree that is replicated between clients and the backend.

<MigrationAgentPrompt id="firebase-realtime-database" />

#### Firebase - Cloud Firestore

The firestore is the successor to the realtime database. The big difference is that it behaves more like a 'normal' database that stores data as documents inside of collections. The conflict resolution strategy of firestore is always *last-write-wins* which might or might not be suitable for your use case.

The biggest difference to RxDB is that firebase products are only able to be used on top of the Firebase cloud hosted backend, which creates a vendor lock-in. RxDB can replicate with any self hosted CouchDB server or custom GraphQL endpoints. You can even replicate Firestore to RxDB with the [Firestore Replication Plugin](./replication-firestore.md).

[Read more about why RxDB is a good alternative to Firebase](./articles/firebase-realtime-database-alternative.md).

<MigrationAgentPrompt id="firestore" />

### Meteor

<p align="center">
  <img src="./files/alternatives/meteor_text.svg" alt="MeteorJS alternative"   className="img-padding"
  height="60" />
</p>

Meteor (since 2012) is one of the oldest technologies for JavaScript realtime applications. Meteor is not a library but a whole framework with its own package manager, database management and replication.
Because of how it works, it has proven to be hard to integrate it with other modern JavaScript frameworks like [angular](https://github.com/urigo/angular-meteor), [vue.js](./articles/vue-database.md) or svelte.

Meteor uses MongoDB in the backend and can replicate with a Minimongo database in the frontend.
While testing, it has proven to be impossible to make a meteor app **offline first** capable. There are [some projects](https://github.com/frozeman/meteor-persistent-minimongo2) that might do this, but all are unmaintained.

[Read more about why RxDB is a good alternative to Meteor](./articles/alternatives/meteor-alternative.md).

<MigrationAgentPrompt id="meteor" />

### Minimongo

Forked in Jan 2014 from meteorJSs' minimongo package, Minimongo is a client-side, in-memory, JavaScript version of MongoDB with backend replication over HTTP. Similar to MongoDB, it stores data in documents inside of [collections](./rx-collection.md) and also has the same query syntax. Minimongo has different storage adapters for IndexedDB, WebSQL, [LocalStorage](./articles/localstorage.md) and SQLite.
Compared to RxDB, Minimongo has no concept of revisions or conflict handling, which might lead to undefined behavior when used with replication or in multiple browser tabs. Minimongo has no observable queries or changestream.

[Read more about why RxDB is a good alternative to Minimongo](./articles/alternatives/minimongo-alternative.md).

<MigrationAgentPrompt id="minimongo" />

### WatermelonDB

<p align="center">
  <img src="./files/alternatives/watermelondb.png" alt="WatermelonDB alternative" height="60" />
</p>

WatermelonDB is a reactive & asynchronous JavaScript database. While originally made for [React](./articles/react-database.md) and [React Native](./react-native-database.md), it can also be used with other JavaScript frameworks. The main goal of WatermelonDB is **performance** within an application with lots of data.
In React Native, WatermelonDB uses the provided SQLite database. Also there is an Expo plugin for WatermelonDB. In a browser, WatermelonDB uses the LokiJS in-memory database to store and query data. WatermelonDB is one of the rare projects that support both Flow and Typescript at the same time.

[Read more about why RxDB is a good alternative to WatermelonDB](./articles/alternatives/watermelondb-alternative.md).

<MigrationAgentPrompt id="watermelondb" />

### AWS Amplify
<p align="center">
  <img src="./files/alternatives/aws-amplify.svg" alt="AWS Amplify alternative" height="60" className="img-padding" />
</p>

AWS Amplify is a collection of tools and libraries to develop web- and mobile frontend applications. Similar to firebase, it provides everything needed like authentication, analytics, a REST API, storage and so on. Everything hosted in the AWS Cloud, even when they state that *"AWS Amplify is designed to be open and pluggable for any custom backend or service"*. For realtime replication, AWS Amplify can connect to an AWS App-Sync GraphQL endpoint.

### AWS Datastore

Since December 2019 the Amplify library includes the AWS Datastore which is a document-based, client side database that is able to replicate data via AWS AppSync in the background.
The main difference to other projects is the complex project configuration via the amplify cli and the bit confusing query syntax that works over functions. Complex Queries with multiple `OR/AND` statements are not possible which might change in the future.
Local development is hard because the AWS AppSync mock does not support realtime replication. It also is not really offline-first because a user login is always required.

**DataStore is deprecated.** Amplify Gen 1 (which includes DataStore) entered maintenance mode in 2024 and reaches end-of-life on May 1, 2027. Amplify Gen 2 does not include a DataStore replacement, so teams must implement their own offline sync layer before that date.

```ts
// An AWS datastore OR query
const posts = await DataStore.query(Post, c => c.or(
  c => c.rating("gt", 4).status("eq", PostStatus.PUBLISHED)
));

// An AWS datastore SORT query
const posts = await DataStore.query(Post, Predicates.ALL, {
  sort: s => s.rating(SortDirection.ASCENDING).title(SortDirection.DESCENDING)
});
```

The biggest difference to RxDB is that you have to use the AWS cloud backends. This might not be a problem if your data is at AWS anyway.

[Read more about why RxDB is a good alternative to AWS Amplify DataStore](./articles/alternatives/aws-amplify-datastore-alternative.md).

<MigrationAgentPrompt id="aws-amplify-datastore" />


### RethinkDB

<p align="center">
  <img src="./files/alternatives/rethinkdb.svg" alt="RethinkDB alternative" height="60" className="img-padding" />
</p>

RethinkDB is a backend database that pushed dynamic JSON data to the client in realtime. It was founded in 2009 and the company shut down in 2016.
RethinkDB is not a client side database, it streams data from the backend to the client which of course does not work while offline.

[Read more about why RxDB is a good alternative to RethinkDB](./articles/alternatives/rethinkdb-alternative.md).

<MigrationAgentPrompt id="rethinkdb" />

### Horizon

Horizon is the client side library for RethinkDB which provides useful functions like authentication, permission management and subscription to a RethinkDB backend. Offline support [never made](https://github.com/rethinkdb/horizon/issues/58) it to horizon.

[Read more about why RxDB is a good alternative to Horizon](./articles/alternatives/horizon-alternative.md).

<MigrationAgentPrompt id="horizon" />

### Supabase

<p align="center">
  <img src="./files/icons/supabase.svg" alt="Supabase alternative" height="60" className="img-padding" />
</p>


Supabase labels itself as "*an open source Firebase alternative*". It is a collection of open source tools that together mimic many Firebase features, most of them by providing a wrapper around a PostgreSQL database. While it has realtime queries that run over the wire, like with RethinkDB, Supabase has no client-side storage or replication feature and therefore is not offline first.

[Read more about why RxDB is a good alternative to Supabase](./articles/alternatives/supabase-alternative.md).

<MigrationAgentPrompt id="supabase" />

### CouchDB

<p align="center">
  <img src="./files/icons/couchdb-text.svg" alt="CouchDB alternative" height="60" className="img-padding" />
</p>

Apache CouchDB is a server-side, document-oriented database that is mostly known for its multi-master replication feature. Instead of having a master-slave replication, with CouchDB you can run replication in any constellation without having a master server as bottleneck where the server even can go off- and online at any time. This comes with the drawback of having a slow replication with much network overhead.
CouchDB has a changestream and a query syntax similar to MongoDB.

[Read more about why RxDB is a good alternative to CouchDB](./articles/alternatives/couchdb-alternative.md).

<MigrationAgentPrompt id="couchdb" />

### PouchDB

<p align="center">
  <img src="./files/alternatives/pouchdb.svg" alt="PouchDB alternative" height="60" className="img-padding" />
</p>


PouchDB is a JavaScript database that is compatible with most of the CouchDB API. It has an adapter system that allows you to switch out the underlying storage layer. There are many adapters like for [IndexedDB](./rx-storage-indexeddb.md), [SQLite](./rx-storage-sqlite.md), the Filesystem and so on. The main benefit is to be able to replicate data with any CouchDB compatible endpoint.
Because of the CouchDB compatibility, PouchDB has to do a lot of overhead in handling the revision tree of documents, which is why it can show bad performance for bigger datasets.
RxDB was originally build around PouchDB until the storage layer was abstracted out in version [10.0.0](./releases/10.0.0.md) so it now allows to use different `RxStorage` implementations. PouchDB has some performance issues because of how it has to store the document revision tree to stay compatible with the CouchDB API.

[Read more about why RxDB is a good alternative to PouchDB](./articles/alternatives/pouchdb-alternative.md).

<MigrationAgentPrompt id="pouchdb" />

### Couchbase

Couchbase (originally known as Membase) is another NoSQL document database made for realtime applications.
It uses the N1QL query language which is more SQL like compared to other NoSQL query languages. In theory you can achieve replication of a Couchbase with a PouchDB database, but this has shown to be not [that easy](https://github.com/pouchdb/pouchdb/issues/7793#issuecomment-501624297).

[Read more about why RxDB is a good alternative to Couchbase](./articles/alternatives/couchbase-alternative.md).

<MigrationAgentPrompt id="couchbase" />

### Cloudant

Cloudant is a cloud-based service that is based on [CouchDB](./replication-couchdb.md) and has mostly the same features.
It was originally designed for cloud computing where data can automatically be distributed between servers. But it can also be used to replicate with frontend PouchDB instances to create scalable web applications.
It was bought by IBM in 2014 and since 2018 the Cloudant Shared Plan is retired and migrated to IBM Cloud.

[Read more about why RxDB is a good alternative to Cloudant](./articles/alternatives/cloudant-alternative.md).

<MigrationAgentPrompt id="cloudant" />

### Hoodie

Hoodie is a backend solution that enables offline-first JavaScript frontend development without having to write backend code. Its main goal is to abstract away configuration into simple calls to the Hoodie API.
It uses CouchDB in the backend and PouchDB in the frontend to enable offline-first capabilities.
The last commit for hoodie was one year ago and the website (hood.ie) is offline which indicates it is not an active project anymore.

[Read more about why RxDB is a good alternative to Hoodie](./articles/alternatives/hoodie-alternative.md).

<MigrationAgentPrompt id="hoodie" />

### LokiJS

LokiJS is a JavaScript embeddable, in-memory database. And because everything is handled in-memory, LokiJS has awesome performance when mutating or querying data. You can still persist to a permanent storage (IndexedDB, Filesystem etc.) with one of the provided storage adapters. The persistence happens after a timeout is reached after a write, or before the JavaScript process exits. This also means you could loose data when the JavaScript process exits ungracefully like when the power of the device is shut down or the browser crashes.
While the project is not that active anymore, it is more *finished* than *unmaintained*.

In the past, RxDB supported using [LokiJS as RxStorage](./rx-storage-lokijs.md) but because the LokiJS is not maintained anymore and had too many issues, this storage option was removed in RxDB version 16.

[Read more about why RxDB is a good alternative to LokiJS](./articles/alternatives/lokijs-alternative.md).

<MigrationAgentPrompt id="lokijs" />

### Gundb

GUN is a JavaScript graph database. While having many features, the **decentralized** replication is the main unique selling point. You can replicate data Peer-to-Peer without any centralized backend server. GUN has several other features that are useful on top of that, like [encryption](./encryption.md) and authentication.

While testing it was really hard to get basic things running. GUN is open source, but because of how the source code [is written](https://github.com/amark/gun/blob/master/src/put.js), it is very difficult to understand what is going wrong.

[Read more about why RxDB is a good alternative to Gundb](./articles/alternatives/gundb-alternative.md).

<MigrationAgentPrompt id="gundb" />

### sql.js

sql.js is a javascript library to run SQLite on the web. It uses a virtual database file stored in memory and does not have any persistence. All data is lost once the JavaScript process exits. sql.js is created by compiling SQLite to WebAssembly so it has about the same features as SQLite. For older browsers there is a JavaScript fallback.

[Read more about why RxDB is a good alternative to sql.js](./articles/alternatives/sql-js-alternative.md).

<MigrationAgentPrompt id="sql-js" />


### absurd-sQL

Absurd-sql is a project that implements an IndexedDB-based persistence for sql.js. Instead of directly writing data into the IndexedDB, it treats IndexedDB like a disk and stores data in blocks there which shows to have a much better performance, mostly because of how [performance expensive](./slow-indexeddb.md) IndexedDB transactions are.

[Read more about why RxDB is a good alternative to absurd-sQL](./articles/alternatives/absurd-sql-alternative.md).

<MigrationAgentPrompt id="absurd-sql" />

### NeDB

NeDB was a embedded persistent or in-memory database for Node.js, nw.js, [Electron](./electron-database.md) and browsers.
It is document-oriented and had the same query syntax as MongoDB. 
Like LokiJS it has persistence adapters for IndexedDB etc. to persist the database state on the disc.
The last commit to NeDB was in **2016**.

[Read more about why RxDB is a good alternative to NeDB](./articles/alternatives/nedb-alternative.md).

<MigrationAgentPrompt id="nedb" />

### Dexie.js

Dexie.js is a minimalistic wrapper for IndexedDB. While providing a better API than plain IndexedDB, Dexie also improves performance by batching transactions and other optimizations. It also adds additional non-IndexedDB features like observable queries or multi tab support or react hooks.
Compared to RxDB, Dexie.js does not support complex (MongoDB-like) queries and requires a lot of fiddling when a document range of a specific index must be fetched.
Dexie.js is used by Whatsapp Web, Microsoft To Do and Github Desktop.

RxDB supports using [Dexie.js as Database storage](./rx-storage-dexie.md) which enhances IndexedDB via dexie with RxDB features like MongoDB-like queries etc.

[Read more about why RxDB is a good alternative to Dexie.js](./articles/alternatives/dexie-alternative.md).

<MigrationAgentPrompt id="dexie" />

### LowDB

LowDB is a small, local JSON database powered by the Lodash library. It is designed to be simple, easy to use, and straightforward. LowDB allows you to perform native JavaScript queries and persist data in a flat JSON file. Written in TypeScript, it's particularly well-suited for small projects, prototyping, or when you need a lightweight, file-based database.

As an alternative to LowDB, [RxDB](./) offers real-time [reactivity](./reactivity.md), allowing developers to subscribe to database changes, a feature not natively available in LowDB. Additionally, RxDB provides robust [query capabilities](./rx-query.md), including the ability to subscribe to query results for automatic UI updates. These features make RxDB a strong alternative to LowDB for more complex and dynamic applications.

[Read more about why RxDB is a good alternative to LowDB](./articles/alternatives/lowdb-alternative.md).

<MigrationAgentPrompt id="lowdb" />

### localForage
localForage is a popular JavaScript library for offline storage that provides a simple, promise-based API. It abstracts over different storage mechanisms such as [IndexedDB](./rx-storage-indexeddb.md), WebSQL, or [localStorage](./articles/localstorage.md), making it easier to write code once and have it work seamlessly across various browsers. While localForage is great for storing data locally in a key-value manner, it doesn't provide the real-time reactive queries, [conflict handling](./transactions-conflicts-revisions.md), or revision-based replication that RxDB does. This makes localForage a useful choice for straightforward caching or persistent storage needs, but not ideal for advanced offline-first scenarios requiring multi-user collaboration or complex querying.

[Read more about why RxDB is a good alternative to localForage](./articles/alternatives/localforage-alternative.md).

<MigrationAgentPrompt id="localforage" />

### MongoDB Realm

Originally Realm was a mobile database for Android and iOS. Later they added support for other languages and runtimes, also for JavaScript. 
It was meant as replacement for SQLite but is more like an object store than a full SQL database.
In 2019 MongoDB bought Realm and changed the projects focus.
Now Realm is made for replication with the MongoDB Realm Sync based on the MongoDB Atlas Cloud platform. This tight coupling to the MongoDB cloud service is a big downside for most use cases.

[Read more about why RxDB is a good alternative to MongoDB Realm](./articles/alternatives/mongodb-realm-alternative.md). If you plan to switch, follow the [Realm to RxDB migration guide](./articles/realm-to-rxdb-migration.md).

<MigrationAgentPrompt id="mongodb-realm" />

### Apollo

The Apollo [GraphQL](./replication-graphql.md) platform is made to transfer data between a server to UI applications over GraphQL endpoints. It contains several tools like GraphQL clients in different languages or libraries to create GraphQL endpoints.

While it is has different caching features for offline usage, compared to RxDB it is not fully offline first because caching alone does not mean your application is fully usable when the user is offline.

[Read more about why RxDB is a good alternative to Apollo](./articles/alternatives/apollo-alternative.md).

<MigrationAgentPrompt id="apollo" />

### Replicache 

Replicache is a client-side sync framework for building realtime, collaborative, [local-first](./articles/local-first-future.md) web apps. It claims to work with most backend stacks. In contrast to other local first tools, replicache does not work like a local database. Instead it runs on so called `mutators` that unify behavior on the client and server side. So instead of implementing and calling REST routes on both sides of your stack, you will implement mutators that define a specific delta behavior based on the input data. To observe data in replicache, there are `subscriptions` that notify your frontend application about changes to the state.
Replicache can be used in most frontend technologies like browsers, React/Remix, NextJS/Vercel and React Native. While Replicache can be installed and used from npm, the Replicache source code is not open source and the Replicache github repo does not allow you to inspect or debug it. Still you can use replicache for in non-commercial projects, or for companies with < $200k revenue (ARR) and < $500k in funding. (2024: Replicache will be free and Rocicorp are working on a new Zerosync product to succeed Replicache and Reflect.)

[Read more about why RxDB is a good alternative to Replicache](./articles/alternatives/replicache-alternative.md).

<MigrationAgentPrompt id="replicache" />

### InstantDB

InstantDB is designed for real-time data synchronization with built-in offline support, allowing changes to be queued locally and [synced](./replication.md) when the user reconnects. While it offers seamless [optimistic updates](./articles/optimistic-ui.md) and rollback capabilities, its offline-first design is not as mature or comprehensive as RxDB's - the [offline data](./articles/offline-database.md) is more of a cache, not a full-database sync. The query language used is Datalog, and the backend sync service is written in Clojure. InstantDB is focused more on simplicity and real-time collaboration, with fewer customization options for storage or conflict resolution compared to RxDB, which supports various storage adapters and advanced conflict handling via CRDTs. In August 2026 the Instant team joined OpenAI, new Instant Cloud signups were closed, and all Instant Cloud apps shut down on August 31, 2027.

[Read more about why RxDB is a good alternative to InstantDB](./articles/alternatives/instantdb-alternative.md).

<MigrationAgentPrompt id="instantdb" />


### Yjs

Yjs is a [CRDT-based](./crdt.md) (Conflict-free Replicated Data Type) library focused on enabling real-time collaboration - particularly for text editing, although it can handle other data types as well. While it provides powerful conflict resolution and peer-to-peer synchronization out of the box, Yjs itself is not a full-fledged database. Instead, you typically combine Yjs with other storage or networking layers to achieve a [local-first architecture](./offline-first.md). This flexibility allows for sophisticated [real-time](./articles/realtime-database.md) features, but also means you must handle indexing, queries, and persistence on your own if you need them. Compared to RxDB, Yjs does not offer built-in replication adapters or a query system, so developers who require a more complete solution for conflict resolution, data persistence, and offline-first capabilities may find RxDB more convenient.

[Read more about why RxDB is a good alternative to Yjs](./articles/alternatives/yjs-alternative.md).

<MigrationAgentPrompt id="yjs" />

### ElectricSQL

ElectricSQL is a read-path sync engine that streams partial "shapes" of a Postgres database to clients over HTTP. Writes go through your own API, because Electric does not sync the write path. The sync service is written in Elixir. In August 2026 the Electric team joined Databricks and Electric Cloud was shut down, so Cloud users have to self-host the sync service or move to another stack.

[Read more about why RxDB is a good alternative to ElectricSQL](./articles/alternatives/electricsql-alternative.md).

<MigrationAgentPrompt id="electricsql" />

### SignalDB

SignalDB provides a reactive, in-memory local-first JavaScript database with real-time sync, but it doesn't offer the same level of multi-client replication or flexibility with storage backends that RxDB provides, and through a RxDB persistence adapters you can actually use SignalDB for the front-end reactivity while relying on RxDB for backend sync and persistence.

[Read more about why RxDB is a good alternative to SignalDB](./articles/alternatives/signaldb-alternative.md).

<MigrationAgentPrompt id="signaldb" />

### Ditto

Ditto is a closed-source, edge-native database whose native SDKs sync device-to-device over Bluetooth LE, peer-to-peer WiFi, and LAN without a server, which is a capability RxDB does not have. But the mesh is native only: per the Ditto docs, web browsers cannot use those peer-to-peer transports and the Web SDK connects to Ditto Server over WebSockets, so for a JavaScript client the connection shape is the same as RxDB WebSocket replication. Ditto Cloud is metered per device connection, storage, and data transfer, while the RxDB core is Apache 2.0 with a backend you own.

[Read more about why RxDB is a good alternative to Ditto](./articles/alternatives/ditto-alternative.md).

<MigrationAgentPrompt id="ditto" />

### PowerSync

PowerSync is a "framework" for implementing local-first solutions. It centralizes business logic and conflict resolution on a central, authoritative server (PostgreSQL or MongoDB), vs RxDB that also supports custom backends. Both RxDB and PowerSync can be used with a variety of storage backends, but PowerSync uses SQLite as the front-end database which has shown to be slow because the WASM-SQLite abstraction increases read and write latency. In terms of client SDKs, PowerSync offers Flutter, Kotlin, and Swift in addition to JS/TypeScript. PowerSync offers many client technologies, PowerSync is under a license that restricts commercial use that competes with PowerSync and the JourneyApps Platform.

[Read more about why RxDB is a good alternative to PowerSync](./articles/alternatives/powersync-alternative.md).

<MigrationAgentPrompt id="powersync" />

### Turso and libSQL

Turso maintains libSQL, an open source fork of SQLite, and Turso Database, a rewrite of SQLite in Rust. Both run in the browser through WebAssembly. Turso Database stores data in OPFS through a Web Worker, which requires COOP and COEP headers and does not allow the same database to be used from several tabs. The libSQL WASM client is experimental and does not support sync. Turso Cloud adds hosted databases and server-side sync, and in October 2026 Supabase announced that it is acquiring Turso.

[Read more about why RxDB is a good alternative to Turso and libSQL](./articles/alternatives/turso-alternative.md).

<MigrationAgentPrompt id="turso" />

### Convex

Convex is a reactive backend for TypeScript apps. Queries and mutations are TypeScript functions that run on the server, and clients subscribe to queries over a WebSocket. Convex is online-first: the client caches query results in memory and, according to Convex, it "doesn't currently provide a full offline sync mechanism". RxDB can replace Convex for local-first apps, or sit next to it as the offline layer by replicating through Convex queries and mutations.

[Read more about why RxDB is a good alternative to Convex](./articles/alternatives/convex-alternative.md).

<MigrationAgentPrompt id="convex" />

# Read further

- [Offline First Database Comparison](https://github.com/pubkey/client-side-databases)
