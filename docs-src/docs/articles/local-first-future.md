---
title: Why Local-First Software Is the Future and its Limitations
slug: local-first-future.html
description: Local-first software stores the primary copy of the data on the device of the user and syncs it in the background. What local-first means, why it is now practical, its benefits, and its limitations.
image: /headers/local-first-future.jpg
---

import {Tabs} from '@site/src/components/tabs';
import {Steps} from '@site/src/components/steps';
import {QuoteBlock} from '@site/src/components/quoteblock';
import {VideoBox} from '@site/src/components/video-box';
import {Faq, FaqItem} from '@site/src/components/faq';

# Why Local-First Software Is the Future and what are its Limitations

**Local-first** software stores the primary copy of its data on the device of the user, in a [local database](./local-database.md), and not on a server. The app reads and writes that local data, so it responds without a network request and keeps working with no internet access. A sync engine replicates the changes with a server or with other devices in the background. The approach is also known as [offline-first](../offline-first.md).

Local-first has been around for a while. It has become practical because of **maturing browser storage APIs** and new tools that take over the **data synchronization**. The result are apps that are **fast, resilient**, and **privacy-friendly**.

Local-first is no silver bullet. It brings the problems of distributed data, like conflict resolution and schema migrations on client devices, into the frontend. This article covers what local-first means, why it is trending, its benefits and limitations, and how it compares to the cloud-centric approach.

## What is the Local-First Paradigm

In **local-first** software, the primary copy of your data lives on the **client** rather than a remote server. Rather than sending each read or write over the network, you store and manipulate data in a [local database](./local-database.md) on the user’s device. Sync then happens in the background, ensuring all devices eventually converge to a consistent state.

This approach is increasingly popular because it leads to **instant** app responses (no network delay for most operations), genuine **offline capability**, and more direct **data ownership** for users. Local-first apps also sidestep outages and if the server or internet goes down, users can keep working with their local data. When connectivity returns, everything syncs. This makes the user experience **more resilient** and gives them control of their data, which is especially appealing when privacy concerns or limited connectivity are key factors.


<QuoteBlock 
  author="Ink & Switch"
  year="2019"
  sourceLink="https://martin.kleppmann.com/papers/local-first.pdf"
>Local-First software: A set of principles for software that enables both collaboration and ownership for users. Local-first ideals include the ability to work offline and collaborate across multiple devices, while also improving the security, privacy, long-term preservation, and user control of data.</QuoteBlock>


## Why Local-First is Gaining Traction

The push for local-first is driven by a few key new technological capabilities that previously restricted client devices from running heavy local-first computing:

- **Relaxed Browser Storage Limits**: In the past, true local-first web apps were not feasible due to **storage limitations** in browsers. Early web storage options like cookies or [localStorage](./localstorage.md#understanding-the-limitations-of-local-storage) had tiny limits (~5-10MB) and were unsuitable for complex data. Even **IndexedDB**, the structured client storage introduced over a decade ago, had restrictive quotas on many browsers: For example, older Firefox versions would **prompt the user if more than 50MB** was being stored. Mobile browsers often capped IndexedDB to 5MB without user permission. Such limits made it impractical to cache large application datasets on the client. Modern browsers have [increased these limits](./indexeddb-max-storage-limit.md) by orders of magnitude. According to [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) (checked on December 10, 2026), Chrome and Edge allow an origin to store up to **60% of the total disk size**, Firefox allows 10% of the disk with a cap of 10 GiB per site, and Safari, which was historically strict with about 1 GiB, allows up to 60% of the disk since version 17. On a device with a 500 GB disk this is 300 GB in Chrome. The storage quotas of 5-50MB are a thing of the past. This shift in storage capabilities has unlocked **local-first web apps** that were not viable a few years ago.

- **New Storage APIs (OPFS)**: The new Browser API [Origin Private File System](../rx-storage-opfs.md) (OPFS), part of the File System Access API, enables near-native file I/O from within a browser. It allows web apps to manage file handles securely and perform fast, synchronous reads/writes in Web Workers. This matters for local-first computing because it makes it feasible to embed full database engines directly in the browser, persisting data to real files on a virtual filesystem. With OPFS, you can avoid some of the performance overhead that comes with [IndexedDB-based workarounds](../slow-indexeddb.md), providing a near-native [speed experience](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md#big-bulk-writes) for file-structured data.

<div style={{textAlign: 'justify'}}>
  <img src="/files/latency-london-san-franzisco.png" alt="latency london san franzisco" width="300" className="img-in-text-right" />
  - **Bandwidth Has Grown, But Latency Is Capped**: Internet infrastructure has rapidly expanded to provide higher throughput making it possible to transfer large amounts of data more quickly. However, latency (i.e., round-trip delay) is constrained by the **speed of light** and other physical limitations in fiber, satellite links, and routing. We can always build out bigger "pipes" to stream or send bulk data, but we can't significantly reduce the base round-trip time for each request. This is a physical limit, not a technological one. Local-first strategies mitigate this fundamental latency limit by avoiding excessive client-server calls in interactive workflows, once data is on the client, it's instantly available for reads and writes without waiting on a network round-trip. Imagine, transferring **around 100,000** "average" JSON documents might only consume **about the same bandwidth as two frames of a 4K YouTube video** which can be transferred in milliseconds. This shows how far raw data throughput has come. Yet each request still has a 100-200ms latency or more, which becomes noticeable in user interactions. Local-first mitigates this by minimizing round-trip calls during active use and using the available bandwidth to directly transfer most of the data on the first app start.
</div>

- **WebAssembly**: Another advancement is **WebAssembly (WASM)**, which allows developers to compile low-level languages (C, C++, Rust) for execution in the browser at near-native speed. This means database engines, search algorithms, [vector databases](./javascript-vector-database.md),  and other performance-heavy tasks can run right on the client. A key limitation is that **WASM cannot directly access persistent storage APIs** in the browser. Instead, all data must be sent from WASM to JavaScript (or the main thread) and then go through something like IndexedDB or OPFS. This extra indirection [is slower](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md) compared to plain JavaScript->storage calls, which is one of the tradeoffs when you compare [RxDB with SQLite-Wasm and PGlite](./rxdb-vs-sqlite-wasm-vs-pglite.md). Looking ahead, there might come up future APIs that allow WASM to interface with persistent storage directly, and if those land, local-first systems could see another major boost in [performance](../rx-storage-performance.md).

- **Improvements in Local-First Tooling**: A major factor fueling the rise of local-first architectures is the **dramatic leap in client-side tooling and performance**. For instance, consider a local-first **email client** that stores **one million messages**. In 2014, searching through that many documents, especially with something like early PouchDB, could take **minutes** in a browser. Today, with advanced offline databases like **RxDB**, you can use the [OPFS storage](../rx-storage-opfs.md) with [sharding](../rx-storage-sharding.md) across multiple [web workers](../rx-storage-worker.md) (one per CPU) and use [memory-mapped](../rx-storage-memory-mapped.md) techniques. The result is a **regex search** of one million of these email documents in around **120 milliseconds** - all in JavaScript, running inside a standard web browser, on a mobile phone.

  Better yet, this performance ceiling is likely to keep rising. Newer browser features and **WebAssembly** optimizations could enable even faster indexing and query operations, closing the gap with native desktop clients. I even experimented with GPU-accelarated queries (using **WebGPU**) which, while still in experimental stage, might deliver client-side performance that outperforms servers which do not have a graphics card.
  These transformations highlight why local-first has become practical: not only can you sync and work offline, but you can handle **serious data loads** with performance that would have been unthinkable just a few years ago.

## What you can expect from a Local First App

[Jevons' Paradox](https://en.wikipedia.org/wiki/Jevons_paradox) says that making a _resource cheaper or more efficient to use often leads to greater overall consumption_. Originally about coal, it applies to the local-first paradigm in a way where we require apps to have more features because it is technically possible, the app users and developers start to expect them:

### User Experience Benefits

<div style={{textAlign: 'justify'}}>
  <img src="/files/loading-spinner-not-needed.gif" alt="loading spinner not needed" width="160" className="img-in-text-right" />
- **Performance & UX:** Running from local storage means **low latency** and instantaneous interactions. There's no round-trip delay for most operations. Local-first apps aim to provide [near-zero latency](./zero-latency-local-first.md) responses by querying a [local database](./local-database.md) instead of waiting for a server response​. This results in a snappy UX (often no need for loading spinners) because data reads/writes happen immediately on-device. Modern users expect real-time feedback, and local-first delivers that by default.
</div>

- **User Control & Privacy:** Storing data locally can limit how much sensitive information is sent off to remote servers. End users have greater control over their data, and the app can implement [client-side encryption](../encryption.md), thereby reducing the risk of mass data breaches. Its even possible to only replicated encrypted data with a server so that the backend does not know about the data at all and just acts as a backup/replication endpoint.

<div style={{textAlign: 'justify'}}>
  <img src="/files/offline-ready.png" alt="offline ready" width="110" className="img-in-text-right" />
  - **Offline Resilience:** Obviously, being able to work offline is a major benefit. Users can continue using the app with no internet (or flaky connectivity), and their changes sync up once online. This is increasingly important not only for remote areas, but for any app that needs to be available 24/7. Even though mobile networks have improved, connectivity can still drop; local-first ensures the app doesn't grind to a halt. The app _"stores data locally at the client so that it can still access it when the internet goes away."_
</div>


- **Realtime Apps**: Today's users expect data to stay in sync across browser tabs and devices without constant page reloads. In a typical cloud app, if you want real-time updates (say to show that a friend edited a document), you'd need to implement a [websocket or polling](./websockets-sse-polling-webrtc-webtransport.md) system for the server to push changes to clients, which is complex. Local-first architectures naturally lend themselves to realtime-by-default updates because the application state lives in a local database that can be observed for changes. Any edits (local or incoming from the server) immediately trigger [UI updates](./optimistic-ui.md). Similarly, background sync mechanisms ensure that new server-side data flows into the local store and into the user interface right away, no need to hit F5 to fetch the latest changes like on a traditional webpage.

  <p align="center">
    <img src="/files/animations/realtime.gif" alt="realtime ui updates" width="700" className="img-radius" />
  </p>


### Developer Experience Benefits

- **Reduced Server Load**: Because local-first architectures typically **transfer large chunks of data once** (e.g., during an initial sync) and then sync only small diffs (delta changes) afterward, the server does not have to handle repeated requests for the same dataset. This bulk-first, diff-later approach drastically decreases the total number of round-trip requests to the backend. In scenarios where hundreds of simultaneous users each require continuous data access, an offline-ready client that only periodically sends or receives changes can scale more efficiently, freeing your servers to handle more users or other tasks. Instead of being bombarded with frequent small queries and updates, the server focuses on periodic sync operations, which can be more easily optimized or batched. It **Scales with Data, Not Load**. For most types of apps, most of the data itself rarely changes. Imagine a CRM system. How often does the data of a customer change compared to how often a user opens the customer-overview page which would load data from a server in traditional systems?

- **Less Need for Custom API Endpoints**: A local-first architecture often simplifies backend design. Instead of writing extensive REST routes for each client operation (create, read, update, delete, etc.), you can build a **single replication endpoint** or a small set of endpoints to handle data synchronization for each entity. The client manages local data, merges edits, and pushes/pulls changes with the server automatically. This not only **reduces boilerplate code** on the backend but also **frees developers** to focus on business logic and domain-specific concerns rather than spending time creating and maintaining dozens of narrowly scoped endpoints. As a result, the overall system can be easier to scale and maintain, delivering a **smoother developer experience**.

- **Simplified State Management in Frontend**: Because the local database holds the authoritative state, you might rely less on complex state management libraries (Redux, MobX, etc.). The DB becomes a single source of truth for your UI. In an offline-first app, your global state is already there in a single place stored inside of the local database, so you don't need as many in-memory state layers to synchronize​. The UI can directly bind to the database (using queries or reactive subscriptions). All sources of changes (user input, remote updates, other tabs) funnel through the database. This can significantly reduce the "glue code" to keep UI state in sync with server state because the local DB does that for you. With Local-First tools, "you might not need Redux" because the reactive DB fulfills that role​ of state management already.

- **Observable Queries**: One of the big advantages of storing data locally is the ability to **subscribe** to data changes in real time, often called **observable queries**. When the data changes - either from the user's actions or from a remote sync - the local database automatically updates the subscribed query results, and the UI can redraw without a manual refresh. This reactive pattern can make apps feel much more live and responsive.

  In the beginnings this was mostly done by watching a changes feed (like in PouchDB) and **re-running queries** whenever data changed. This early approach was **slow and didn't scale well**, because the entire query had to be recalculated each time. Later, RxDB introduced the [EventReduce Algorithm](https://github.com/pubkey/event-reduce), which merges incoming document changes into an existing query result by using a big [binary decision tree](https://github.com/pubkey/binary-decision-diagram). With this, updated query results can be "calculated" on the CPU instead of re-running them over the database. This makes query updates almost instantaneous and scales better as your data grows. Nowadays, many local databases have added similar features: for example, **dexie.js** introduced `liveQuery`, letting developers build real-time UIs without repeatedly scanning the entire dataset.


- **Better Multi-Tab and Multi-Device Consistency**: Because the source of truth is on the client, if the user has the app open in multiple tabs or even multiple devices, each has a full copy of the data. In browsers, many offline databases use a storage like IndexedDB that is shared across tabs of the same origin. This means all tabs see the same up-to-date local state. For example, if a user logs in or adds data in one tab, the other tab can automatically reflect that change via the shared local DB and events​. This solves a common issue in web apps where one tab doesn't know that something changed in another tab. With local-first, **multi-tab just works** by default because there's "exactly one state of the data across all tabs". Similarly, on multiple devices, once sync runs, each device eventually converges to the same state.

  > If your users have to press F5 all the time, your app is broken!

- **Potential for P2P and Decentralization**: While most current local-first apps still use a central backend for syncing, the paradigm opens the door to [peer-to-peer data syncing](../replication-webrtc.md). Because each device has the full data, devices could sync directly via LAN or other P2P channels for collaboration, reducing reliance on central servers. There are experimental frameworks that allow fully decentralized sync. This is a more advanced benefit, but it aligns with the ethos of giving users more control and reducing dependence on any one cloud provider.


These advantages show why developers are excited about local-first. You get happier users thanks to a fast, offline-capable app, and you can differentiate your product by working in scenarios where others fail (e.g. poor connectivity). Companies like Google, Amazon, etc., invest heavily in reducing latency and adding offline modes for a reason: it improves retention and usability. Local-first design takes that to the extreme by default.

## Challenges and Limitations of Local-First

This approach is not without significant challenges. It's important to understand the drawbacks and trade-offs before deciding to go all-in on local-first. Let's examine the flip side.

<QuoteBlock 
  author="Daniel"
  year="2024"
  sourceLink="https://github.com/pubkey"
>You fully understood a technology when you know when <b>not</b> to use it</QuoteBlock>


Critics of local-first approaches often point out these challenges. Here's a comprehensive list of cons, criticisms, and obstacles associated with local-first development and proposed solutions on how to solve these obstacles:

- **Data Synchronization**: Data synchronization is arguably the hardest part of local-first development, because when every user's device can be offline for extended periods, data inevitably diverges. Ensuring those changes propagate and reconcile with minimal user headaches is a major challenge in distributed systems. Two main approaches have emerged:
  - **Use a bundled frontend+backend solution** where the backend is tightly coupled to the client SDK and knows exactly how to handle sync. A common example is Firestore (part of the Firebase ecosystem) where Google's servers and client libraries collectively manage storage, change detection, conflict resolution, and syncing. The upside is you have a turnkey solution, developers can focus on features rather than writing sync logic. The downside is lock-in, because the sync protocol is proprietary and tailored to that vendor. In many organizations, this is a non-starter: existing company infrastructure can't be uprooted or replaced just for a single offline-capable app. This lock-in issue can arise even if the backend is not strictly a third-party vendor but another technology like PostgreSQL, because it still forces you to consolidate all your data into a single system that you might not use otherwise.

  - **Custom Replication with Your Own Endpoints**: Alternatively, tools like RxDB allow you to implement your own replication endpoints on top of your existing infrastructure. This is the approach relies on a lightweight, git-like [Sync Engine](../replication.md). The server remains relatively "dumb," focusing on storing revisions, tracking changes, and marking conflicts, while the client library does the actual [conflict resolution](../transactions-conflicts-revisions.md). During sync, if the server detects a conflict (e.g., two offline edits to the same document), it notifies the client, which then decides how to merge them, whether via last-write-wins, a custom merge function, or a [CRDT](../crdt.md). Setting up custom endpoints does require more development effort, but you avoid vendor lock-in and can integrate with your existing database(s). Your system only needs to support incrementally fetching changes (pull) and accepting local modifications (push), which can be layered on top of nearly any data store or architecture. 
   
    Tools which support "any backend" are of course harder to monetize because they cannot sell SaaS services or a Cloud Subscription which is why most tools use a fixed backend instead of an open Sync Engine.

<div style={{textAlign: 'justify'}}>
  <img src="/files/document-replication-conflict.svg" alt="Conflict Handling" width="170" className="img-in-text-right" />
- **Conflict Resolution**: When multiple offline edits happen on the same data, you inevitably get **merge conflicts**. For example, if two users (or the same user on two devices) both edit the same document offline, when both sync, whose changes win? Local-first systems need a conflict resolution strategy. Some systems use **last-write-wins** (firestore) or deterministic revision hashing to pick a "winner" (as in CouchDB/PouchDB)​. This is simple but may drop one user's changes. Other approaches keep both versions and merge them either via an implement ["merge-function"](../transactions-conflicts-revisions.md#custom-conflict-handler) or require a **manual merge** step (e.g., like git conflicts or showing the user a diff UI). More advanced solutions involve **CRDTs (Conflict-free Replicated Data Types)** which mathematically merge changes (used for rich text collaboration, for instance). Libraries like Automerge or Yjs implement CRDTs to "magically solve conflicts". But in practice, using CRDTs is also complex and has its own trade-offs and sometimes not even possible like when you need additional data from another instance for a "correct" merge. No matter which route, handling conflicts adds complexity to your app logic or infrastructure. In cloud-based (online-first) apps, you avoid this because everyone is always editing the single up-to-date copy on the server. Local-first shifts that burden to the client side. 
  
  Here is an example on how a client-side merge functions works in RxDB:

  ```ts
  import { deepEqual } from 'rxdb/plugins/utils';
  export const myConflictHandler = {
      /**
       * isEqual() is used to detect if two documents are
       * equal. This is used internally to detect conflicts.
       */
      isEqual(a, b) {
          /**
           * isEqual() is used to detect conflicts or to detect if a
           * document has to be pushed to the remote.
           * If the documents are deep equal,
           * we have no conflict.
           * Because deepEqual is CPU expensive,
           * on your custom conflict handler you might only
           * check some properties, like the updatedAt time or revision-strings
           * for better performance.
           */
          return deepEqual(a, b);
      },
      /**
       * resolve() a conflict. This can be async so
       * you could even show an UI element to let your user
       * resolve the conflict manually.
       */
      async resolve(i) {
          /**
           * In this example we drop the local state and use the server-state.
           * This basically implements a "first-on-server-wins" strategy.
           * 
           * In your custom conflict handler you could want to merge properties
           * of the i.realMasterState, i.assumedMasterState and i.newDocumentState
           * or return i.newDocumentState to have a "last-write-wins" strategy.
           */
          return i.realMasterState;
      }
  };
  ```
</div>

- **Eventual Consistency (No Single Source of Truth):** A local-first system is **eventually consistent** by nature. There is no single authoritative copy of the data at all times. Instead you have one per device (and maybe one on the server), and they sync to become consistent eventually. This means at any given moment, two users might not see the same data if one hasn't synced recently. Users could even make decisions based on stale data. In many applications this is acceptable (the data will catch up), but for some scenarios it's problematic. For instance, an offline-first banking app that lets you initiate a money transfer offline could be dangerous if the account balance was out-of-date or if the transfer needs immediate consistency. Essentially, **not all apps can tolerate eventual consistency**. If your use case demands strong consistency (e.g., inventory systems where overselling is a big issue, or real-time collaborative editing where every keystroke must be seen by others instantly), a purely local-first approach might need augmentation or may not fit.

- **Initial Data Load and Data Size Limits:** Local-first requires pulling data **down to the client**. If your dataset is huge (gigabytes), it is not feasible to download everything to every client. For example, syncing every tweet on Twitter to every user's phone is impossible. Local-first works best when the data set per user is reasonably sized (up to 2 Gigabytes). In practice, you often **limit the data** to that user's own data or a subset relevant to them. Even then, on first use the app might need to download a significant chunk of data to initialize the local database. There is a **upper bound on dataset size** beyond which the initial sync or storage needs become impractical. You cannot assume unlimited local storage. If your data is too large, local-first will either fail or you'll need to only sync partial data (and then handle what happens if the needed data isn't present locally). In short, **local-first is unsuitable for massive datasets** or data that cannot be partitioned per user.

<div style={{textAlign: 'justify'}}>
  <img src="/files/safari-database.png" alt="safari database" width="160" className="img-in-text-right" />
- **Storage Persistence (Browser Limitations):** Storing data in the browser (via IndexedDB or similar) is not as durable as on a server disk. Browsers may **evict data** to save space (especially on mobile devices). For instance, Safari deletes all script-written data of a site, including IndexedDB, after seven days of browser use without an interaction with that site. Web apps that were added to the home screen are exempt from this. Other browsers have their own eviction policies for offline data. Also, users can at any time clear their browser storage (intentionally or via something like "Clear site data"). This means the local data **cannot be 100% trusted to stay forever**. A well-behaved local-first app needs to be able to recover if local data is lost, usually by pulling from the server again​. Essentially, the server still often serves as a backup. But if your app had any purely local data (not intended to sync), that's at risk. **Mobile apps** (with SQLite or filesystem storage) are a bit more stable than web browsers, but even there, uninstalls or certain OS actions can remove local data. This is a challenge: How to cache data offline for speed while ensuring if it's wiped, the user doesn't lose everything important. Cloud-only apps by contrast keep data in the cloud so it's typically safe unless the server fails (and servers are easier to backup reliably).
</div>



- **Complex Client-Side Logic & Increased App Size**: A local-first app tends to be more complex on the client side. You're essentially putting what used to be server responsibilities (storage, query engine, sync logic) into the frontend. This can increase the size of your frontend bundle (including a database library, possibly CRDT or sync code, etc.). It also increases memory and CPU usage on the client, as the browser/phone is doing more work. Low-end devices or older phones might struggle if the app is not optimized. Developers need to consider performance tuning for the local database (indexing, query efficiency) like they would on a server. So while the user gains benefits, the app developer has to manage this complexity.

- **Performance Constraints in JavaScript:** Even though devices are fast, a local JS database is generally **slower than a server DB** on server hardware. There are many layers (JS -> IndexedDB -> possibly SQLite under the hood) that add overhead​. For example, inserting a record might go through the DB library, the storage engine, the browser's implementation, down to disk. For most UI uses this is fine (you don't need 10k writes/sec in a to-do app, you need maybe a few writes per second at most). But if your app does heavy data processing, the browser might become a bottleneck.
  
  The key question is _"Is it fast enough?"_. Often the answer is yes for typical usage, but developers must be mindful of not doing something on the client that requires big iron servers. For instance, full-text indexing of a million documents might be too slow in a client-side DB. **Unpredictable performance** is also a factor: Different users have different devices. A query that takes 50ms on a high-end desktop might take 500ms on a low-end phone in battery saving mode. So performance tuning and testing across devices is needed, and some heavy tasks might still belong on the server side​. For example if you build a [local vector database](./javascript-vector-database.md) you might want to create the embeddings on the server and sync them instead of creating them on the client, or pick a small on-device model like [EmbeddingGemma 2 for browser vector search](./embeddinggemma-2-vector-search.md).

- **Client Database Migrations:** As your app evolves, you'll change data models or add new fields. In a cloud-first app, you'd typically run a migration on the server database. In a local-first app, you have not only the server DB (if any) but also every client's local database to consider. Upgrading the schema means you need to write migration logic that runs on each client, perhaps the next time they launch the app after an update. Clients may be offline or not upgrade the app immediately, so you could have different versions of the schema in the wild. This complicates data handling (the sync protocol might need to handle multiple schema versions until everyone is updated). Providing a smooth migration path for local data is doable (many libraries provide [migration facilities](../migration-schema.md)), but it requires careful testing. In a worst case, a failed migration on a client could brick the app for that user or force a full resync. This is a **much bigger headache** than migrating a centralized DB at midnight while your service is in maintenance mode.

- **Security and Access Control:** In cloud-based apps, enforcing data security (who can see what) is done on the server. The client only gets the data it's authorized to get. In a local-first scenario, you often need to **partition data per user** on the backend as well, to ensure users only sync down their own data (or data they have permission for). One simple strategy is to give each user their own database or dataset on the server and only replicate that. For example, CouchDB allows creating one database per user and replication can be scoped to that DB which makes permission handling easy. But if you ever need to query across users (say an admin view or aggregate analytics), having data split into many small DBs becomes a pain. The alternative is a single backend database with a **fine-grained access control**, and the client asks to sync only certain documents/fields. That usually means writing a custom sync server or using something like GraphQL with resolvers that respect permissions. In short, **implementing auth and permissions in sync** adds complexity. Also, any data stored on the client is theoretically vulnerable to extraction (if someone compromises the device or uses dev tools). You can [encrypt local databases](../encryption.md) to prevent extraction after the server "revokes" the decryption password to mitigate the data extraction risk.

<div style={{textAlign: 'justify'}}>
  <img src="/files/no-sql.png" alt="NoSQL Document" width="100" className="img-in-text-right" />
- **Relational Data and Complex Queries:** Most client-side/offline databases are [NoSQL/document oriented](../why-nosql.md) for flexibility in syncing and easy conflict handling. They may not support complex join queries or ACID transactions across multiple tables like a full SQL database would. This is partly because replicating a full relational model is much harder (maintaining referential integrity, etc., when data is partial on a client) or not even logically possible. For example if you have two offline clients running a complex `UPDATE X WHERE Y FROM Z INNER JOIN Alice INNER JOIN Bob` query and then they go online, you have no easy way of handling these conflicts.
  
  If your app has heavy relational data requirements or relies on complex server-side queries (aggregations, multi-join reports), you might find the local database either cannot do it or is too slow to do it client-side. The lack of relational querying is something to plan for and you might need to adjust your data model to be more document-oriented or use client-side libraries to run [joins in memory](../why-nosql.md#relational-queries-in-nosql). Most tools use NoSQL because it makes replication easy and implementing true relational sync would require extremely sophisticated solutions and even needing an atomic clock for full consistency across nodes (like google spanner). So, **if your app needs SQL power on the client**, local-first might complicate things.

  > In Local-First, most tools use NoSQL because it makes replication and conflict handling easy.
</div>


That's a long list of challenges! In summary, local-first approaches introduce distributed data issues on the client side that web developers usually didn't have to deal with. Despite these challenges, the local-first movement is steadily growing because the **benefits to user experience and data control are compelling** and modern tools are emerging to mitigate a lot of these difficulties. All of these are solved or solvable for your specific use-case. Keep them in mind before you start architecting your local-first app.

## Local-First vs. Traditional Online-First Approaches

So now that you know the pros and cons about Local-First. Lets directly compare it to your previous "online-first" stack:

### Connectivity and Offline Usage
- **Local-first**: Apps like WhatsApp store messages locally on your device, letting you read past messages and even compose new ones without a stable network connection. Once online, the messages sync with the server and other participants.
- **Online-first**: Purely cloud-based apps typically stop functioning (beyond simple caching) when the network or server goes down. They rely on a constant connection to fetch or store user data.

### Latency and Performance
- **Local-first**: Because data operations happen on the device, you see near-instant interactions (e.g., typing and reading chats feels responsive, as the messages are on your phone). Syncing occurs in the background without delaying the user.
- **Online-first**: Most interactions involve a round-trip to the server, adding network latency and potentially requiring loading states or fallback UIs. If the network is slow or unreliable, users can experience delays when sending or receiving updates.

### Complexity and Conflict Resolution
- **Local-first**: Much of the complexity like storing data or handling conflicts, shifts to the client. WhatsApp, for instance, caches all messages locally and queues unsent messages offline. Once reconnected, it must reconcile with the server and other devices, especially if the same account is used on multiple platforms.
- **Online-first**: A single central server manages data and concurrency, so clients remain thinner. The downside is that the app becomes unusable if connectivity is lost, and any server downtime directly impacts all users.

### Data Ownership and Storage Limits
- **Local-first**: Users hold a complete copy of data on their own device, retaining control and quick access. This can raise challenges when data sets are large: phone storage might be insufficient, or backups may be harder to guarantee.
- **Online-first**: Storing all data in the cloud scales more easily, and providers often manage backups automatically. On the downside, users depend on the service and must trust it to protect their data.

### When to Choose Which
- **Local-first**: Particularly helpful for scenarios where offline operation and immediate responsiveness matter, such as chat apps (like WhatsApp), field tools in low-connectivity environments, or any use case where users can't rely on being online 24/7.
- **Online-first**: Well-suited for systems that demand real-time central control or massive data aggregation with minimal offline needs, such as large-scale analytics platforms or services where guaranteed immediate global consistency is essential.
- **Hybrid**: In reality, most modern apps often blend these approaches, giving users partial offline capabilities (caching, queued updates) alongside a central service. This hybrid method offers the benefits of local speed and resilience, while still using cloud infrastructure for collaboration and global reach. But a true local-first app is way more than just a cache.

---


## How to Build a Local-First App

The guide [How to Build a Local-First App with Sync](./how-to-build-local-first-app.md) shows this architecture in code: a local database, live queries, three sync endpoints on the server, and conflict handling.

{/*
## Local-First in Practice with RxDB

To concretely understand how local-first development works, let's walk through an example using RxDB, a database for building local-first [realtime app](./realtime-database.md) in JavaScript. RxDB runs inside your app, storing data in IndexedDB (or SQLite, etc.) and supports real-time sync with a backend.


:::note
Because you read this on the RxDB website, in the following a local-first setup with RxDB is shown. If you only care about Local-First in general, you can [skip](#partial-sync) this part.
:::

<RxdbLogo alt="RxDB" />


### Setting up a Local Database

With RxDB, you first create a database and define a schema for your collections. For example, suppose we're building a simple to-do list app that we want to work offline. We can define a "todos" collection with fields like `id`, `name`, `done`, `dueAt`, etc. In code, it looks like:


<Steps>

#### Imports

```ts
import { createRxDatabase, addRxPlugin } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import { wrappedValidateAjvStorage } from 'rxdb/plugins/validate-ajv';
import { RxDBDevModePlugin } from 'rxdb/plugins/dev-mode';
// Enable dev mode (for helpful warnings in development)
addRxPlugin(RxDBDevModePlugin);
```

#### Create a Database

Here we use the [localstorage](../rx-storage-localstorage.md) based storage for RxDB which stores data inside of localstorage in a **browser**. There is a wide range of other [storages](../rx-storage.md) for example in **[React Native](../react-native-database.md)** you would use the [SQLite storage](../rx-storage-sqlite.md) instead.

```ts
const db = await createRxDatabase({
    name: 'myappdb',
    storage: wrappedValidateAjvStorage({           
        storage: getRxStorageLocalstorage()
    })
});
```

#### Add a Collection

```ts
await db.addCollections({
  todos: {
    schema: {
      version: 0,
      primaryKey: 'id',
      type: 'object',
      properties: {
        id:    { type: 'string', maxLength: 100 },
        name:  { type: 'string' },
        done:  { type: 'boolean', default: false },
        dueAt: { type: 'string', format: 'date-time', maxLength: 30 }
      },
      required: ['id', 'name', 'done', 'dueAt']
    }
  }
});
```
</Steps>

Here, we've created a local database and a todos collection with a JSON schema. 


### Run local CRUD operations

Now, our frontend app can use this local collection just like a normal database: insert todos, query them, etc., **without any network calls**. For example:

<Steps>

#### Insert a new todo (this happens locally, instantly)
```ts
await db.todos.insert({
  id: 'todo1',
  name: 'Learn RxDB',
  done: false,
  dueAt: '2026-01-01T10:00:00.000Z'
});
```

#### Query todos that are not done yet
```ts
const remaining = await db.todos.find({
  selector: { done: { $eq: false } }
}).exec();
console.log(`Remaining todos: ${remaining.length}`);
```

#### Update a document
```ts
const firstTodo = remaining[0];
await firstTodo.patch({ done: true });  // mark as done
```

#### Remove a document

```ts
await firstTodo.remove();
```
</Steps>

All these operations are interacting with the **IndexedDB in the browser**. They will succeed and modify the local persistent state even if the app is completely offline. From the user's perspective, the app just works and adding or checking off a todo is instantaneous. The local database writes are [very fast](../rx-storage-performance.md) (usually on the order of milliseconds) and don't depend on any server.

### Reactive UI Updates

One powerful feature of RxDB is that **queries are observable**. You can subscribe to a query to get real-time updates whenever the underlying data changes (including changes coming from other tabs or from sync). For instance, with RxJS-based subscriptions:

```ts
// Set up a real-time subscription to all todos that are not done
db.todos.find({ selector: { done: false } }).$.subscribe(todoList => {
    console.log('Currently have ' + todoList.length + ' todos left');
    // Here you would update your UI to display the latest todos
});
```

The `.$` on a query gives an RxJS observable. This subscription will trigger every time the result set changes. If, for instance, in another part of the app (or another browser tab) a todo is marked done or added, this callback will fire with the updated list. This is incredibly useful for building UIs that automatically reflect the current state of the local DB. RxDB allows you to subscribe to changes even if they happen in "another part of your application, another browser tab, or during database replication/synchronization"​. This is incredibly useful for building UIs that update automatically without manual refreshes or polling.

<details>
    <summary>Learn also: Using **Signals** instead of **RxJS** for Reactivity</summary>
<div>
While RxJS observables are a well-established approach in the RxDB ecosystem, RxDB 14 introduced an alternative reactivity API [based on signals](../reactivity.md). Signals are a simpler reactive primitive, commonly seen in frameworks like _Vue (reactive refs)_ or _SolidJS (signals)_ or _Angular (signals)_. Signals are more intuitive alternative to RxJS and do not require developers to learn about all these RxJS operators. Here's a quick look at how you might use signals with RxDB with react:

<Steps>

#### Create a Query
```ts
const todosQuery = db.todos.find({ selector: { done: false } });
```

#### Get a Signal from the Query
```ts
const todosSignal = todosQuery.$$;
```

#### Use the Signal in a React Component
```tsx
function TodosComponent() {
  const todoList = todosSignal();
  return (
    <ul>
      {todoList.map(todo => (
        <li key={todo.id}>{todo.name}</li>
      ))}
    </ul>
  );
}
```
</Steps>

([Learn more about using Signals](../reactivity.md))

</div>
</details>

At this stage, we've achieved a functional offline app: the user can do all CRUD operations on todos, even offline, and the data is saved locally (persistently in [IndexedDB](../rx-storage-indexeddb.md)). But right now, if they open the app on another device or in another browser, they wouldn't see the same data because we haven't implemented sync yet. The next step is enabling synchronization with a backend, so that multiple clients and a server can share data.


:::note
You can find a full implementation of this example at the [Quickstart Repository](https://github.com/pubkey/rxdb-quickstart).

<center>
    <a href="https://pubkey.github.io/rxdb-quickstart/">
        <img src="https://github.com/pubkey/rxdb-quickstart/raw/master/files/p2p-todo-demo.gif" width="500" className="img-radius" />
    </a>
</center>
:::

### Syncing with a Backend

RxDB provides plugins for syncing with various backends: you can sync to [CouchDB](../replication-couchdb.md), use a [GraphQL endpoint](../replication-graphql.md), use your [firebase backend](../replication-firestore.md), or even do [P2P sync via WebRTC](../replication-webrtc.md) and more. But most people do not use these plugins. Instead they use the replication-primtives and build their own [compatible HTTP Endpoints](../replication-http.md) on their existing infrastructure.

<center>
  <img src="/files/database-replication.png" width="100" className="img-radius" alt="Backend Sync" />
</center>
<br />
For our example, lets assume you already have a backend server with the **pull and push endpoints** for synchronizing "to-do" data. One endpoint (GET `/api/todos/pull?checkpoint=X&limit=Y`) returns an array of documents changed since a particular checkpoint value. The other endpoint (POST `/api/todos/push`) accepts an array of changed documents and writes them to the server, then returns any that are detected as being conflicts. Also we have a [Server-Send-Events](./websockets-sse-polling-webrtc-webtransport.md#what-are-server-sent-events) (GET `/api/todos/pull-stream`) endpoint that pings the client whenever something on the server changes.

Using RxDB's HTTP replication functionality, you can sync the to-do application with these routes:

<Steps>

#### Import the Replication Plugin
```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';
```

#### Start the Replication
```ts
const replicationState = await replicateRxCollection({
  collection: db.todos,
  replicationIdentifier: 'my-todos-replication',
  live: true,
  push: {
    async handler(changedDocs) {
      const response = await fetch('/api/todos/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changedDocs)
      });
      const { errorDocuments } = await response.json();
      return errorDocuments; 
    }
  },
  pull: {
    async handler(lastCheckpoint, batchSize) {
      const url = '/api/todos/pull?checkpoint=' +
        encodeURIComponent(JSON.stringify(lastCheckpoint)) +
        '&limit=' + batchSize;
      const response = await fetch(url);
      const { documents, checkpoint } = await response.json();
      return {
        documents,
        checkpoint
      };
    },
    stream$: async function () {
      const eventSource = new EventSource('/api/todos/pull-stream');
      return new Observable(subscriber => {
        eventSource.onmessage = (msg) => {
          const data = JSON.parse(msg.data);
          subscriber.next({
            documents: data.documents,
            checkpoint: data.checkpoint
          });
        };
        return () => eventSource.close();
      });
    }
  },
});
```

</Steps>


With just this configuration, RxDB will begin to **pull** any new or changed documents from the Server and apply them to the local store, and **push** any local changes up to the server. Because `live: true` and our `pullStream$`, it will keep doing this continuously (it's not a one-time sync). Under the hood, it uses an iterating checkpoint so it doesn't fetch everything every time since it will fetch in batches of changes (you can set `batchSize`) and use the `pull.stream$` to get new updates. Conflict handling is also integrated: if a conflict is detected during replication, by default RxDB will use a `first-on-server-wins` strategy. But any other conflict handler can be used instead.


## Partial Sync

RxDB supports [partial sync](../partial-sync.md) patterns where you dynamically manage multiple replication states for different data scopes. This keeps local storage lean and reduces network overhead while still giving users the offline, instant-feedback experience that local-first apps are known for.
*/}

## Offline-First vs. Local-First

In the early days of offline-capable web apps (around 2014), the common phrase was **"Offline-First"**. Tools like **PouchDB** popularized the notion that developers should assume devices are often offline or have flaky connections, so apps must continue to work without a network. The guiding principle was *"apps should treat being online as optional."* If a user has no internet access, the application's core features still function, saving or queuing data locally, and automatically synchronizing once connectivity is restored.


<center>
    <VideoBox videoId="bWXAZboHZN8" uploadDate="2017-10-12" title="What is Offline First?" duration="4:18" />
</center>
<br />

Over time, this focus on offline support evolved into the broader concept of **"Local-First Software,"** (see [Ink & Switch](https://martin.kleppmann.com/papers/local-first.pdf)) emphasizing not only offline operation but also the technical underpinnings of **storing data locally** in the client application. While offline-first is primarily about resilience to network loss, local-first highlights ownership, privacy, and performance benefits of keeping the primary data on the user's device. Most tools these days extended the original offline-first concepts, adding real-time reactivity, custom sync, and more nuances like conflict resolution or encryption.

<div style={{textAlign: 'justify'}}>
  <img src="/files/no-map-tag.png" alt="no map t ag" width="100" className="img-in-text-right" />
The term **"local-first"** can be **confusing** to non-technical audiences because many people (especially in the US) associate "local first" with *community-oriented movements* that encourage buying from nearby businesses or supporting local initiatives. To reduce ambiguity, it may be clearer to use **"local first software"** or **"local first development"** in your documentation and marketing materials. When creating branding or logos around local-first software, **avoid using the "Google Maps Pin"** as a symbol. This icon typically implies geolocation or physical locality further mixing up the notion of "location-based services" with "on-device data storage."
</div>

## How Many People Use Local-First {#do-people-actually-use-local-first-or-is-it-just-a-trend}

If we look at the **npm download statistics** of the week from December 3 to December 9, 2026, we see that [PouchDB](https://www.npmjs.com/package/pouchdb), one of the oldest libraries for local-first apps, has about **75k** downloads, and [RxDB](https://www.npmjs.com/package/rxdb) has about **129k** downloads. In comparison, [@tanstack/react-query](https://www.npmjs.com/package/@tanstack/react-query), a library that fetches and caches server data and does not focus on local storage, was downloaded about **98 million** times in the same week. These numbers show that local-first libraries, while used, are not as common as the tools of the online-first approach.

One reason is that **local-first** is still a new idea. Many developers are used to traditional "online-first" approaches, so switching to a local database and then syncing changes later can feel unfamiliar. Developers must learn different patterns, deal with offline synchronization, and handle possible conflicts. That extra work can be a barrier to adoption which might change in the future as tooling improves.

While most of RxDB is open source, there are also **premium plugins** that help sustain RxDB as a long-term project. Because people purchase these plugins, we gain insights into how developers are using local-first features:
- About **half** of these users mainly want **offline functionality** for cases such as farming equipment, mining, construction, or even a shrimp farm app. 
- The **other half** focus on **faster, real-time UIs** for to-do or reading apps, a space launch planning tool, and various dashboard apps. This range of use cases highlights both the resilience offline mode can offer and the performance boost that local databases can provide when synced in the background.


## Why Local-First Is the Future

Early in the history of the web, users **expected** static pages. If you wanted to see new content, you **reloaded** the page. That was normal at the time, and nobody found it strange because everything worked that way.

Then, as more sites added **real-time** features - auto-updating feeds, live notifications, single-page apps - suddenly those older "reload-only" sites began to feel **slow** or **outdated**. Why wait for a manual refresh when real-time data was possible and readily available?

The same pattern is happening with **local-first** apps. Right now, most sites are still built around network availability. We see loading spinners whenever data is fetched, and we wait for the server response. As local-first experiences become **commonplace** - removing spinners, letting users keep working when offline, and syncing in the background - everything else will start to feel **frustratingly behind**. Users won't tolerate slow or blocked interactions if they've seen apps that respond instantly and remain usable offline. They'll expect that as the default and we'll likely see growing pressure on developers to eliminate those extra loading steps. For many users, the experience of **immediate local writes will become not just a perk, but an expectation!**

## FAQ

<Faq>
<FaqItem question="What is local-first software?">

Local-first software stores the primary copy of its data on the device of the user and syncs it with a server or other devices in the background. The app reads and writes the local data, so it responds without a network request and works offline. The term was coined in 2019 by the research lab Ink & Switch in the essay ["Local-first software: You own your data, in spite of the cloud"](https://www.inkandswitch.com/essay/local-first/).

</FaqItem>
<FaqItem question="What is a local-first architecture?">

In a local-first architecture, the UI talks to a database on the device and not to an API. A sync engine runs next to it and replicates the changes between the local database and the backend. The backend stores the data of all users, checks permissions, and passes changes on to the other devices. Conflicts that appear when two devices changed the same data while offline are resolved by a conflict handler or by CRDTs.

</FaqItem>
<FaqItem question="What is a local-first database?">

A local-first database is a database that runs inside of the app on the device of the user and has a sync with a backend built in. It stores the data in IndexedDB or OPFS in browsers and in SQLite or the file system in mobile and desktop apps. [RxDB](/) is a local-first database for JavaScript. Others are listed on the [alternatives](../alternatives.md) page.

</FaqItem>
<FaqItem question="What are the differences between an offline-first database and a cloud-first database for remote areas?">

An offline-first database stores data locally on the user device. A cloud-first database stores data on a remote server. Field workers in remote areas often face poor network connectivity. An offline-first database allows users to read and write data without an internet connection. A cloud-first database requires continuous internet access to function. An offline-first approach synchronizes data automatically when a connection becomes available. A cloud-first approach blocks users from working during offline periods. You choose an offline-first database to ensure continuous productivity in remote locations.

</FaqItem>
<FaqItem question="What are the core advantages of local-first data storage?">

Local-first data storage provides **Zero Latency** because data is read and written directly to the local device without waiting for network requests. It guarantees extreme **Reliability** since the application remains fully functional regardless of internet connectivity (offline support). Furthermore, it improves user **Privacy** by keeping sensitive data on the native client rather than a centralized server, and significantly reduces cloud infrastructure costs by offloading database compute to the user's hardware.

</FaqItem>
<FaqItem question="Why does local-first architecture matter for JavaScript applications?">

JavaScript applications, particularly Single Page Applications (SPAs) built with React, Vue, or Angular, are heavily state-driven. A local-first architecture aligns perfectly with this paradigm by using client-side databases like **[RxDB](../rx-database.md)** to instantly manage the application state locally. This eliminates loading spinners, provides instant visual feedback, and bridges the gap between web applications and native desktop/mobile app performance.

</FaqItem>
<FaqItem question="What does offline-first and local-first mean for web apps?">

**Offline-First** means designing an application to function properly without an internet connection, often caching resources and queueing actions to sync later. **[Local-First](./local-first-future.md)** takes this further: it means the *primary* source of truth for the application is the local database on the device, rather than a remote cloud server. The cloud merely acts as an eventual [syncing mechanism](../replication.md) (or backup) in the background, rather than the primary endpoint for every user interaction.

</FaqItem>
<FaqItem question="Are applications like WorkFlowy or Capacities considered local-first?">

It depends on the app. The vendors describe their own products like this (checked on December 10, 2026):

- **Linear** calls itself a local-first application in which each client maintains a local database ([Linear engineering blog](https://linear.app/now/rebuilding-delta-sync-read-path)).
- **Capacities** calls itself an offline-first application. It downloads all notes to the device after login and syncs changes when the device is back online ([Capacities docs](https://docs.capacities.io/misc/offline-support)).
- **Notion** uses SQLite on the client as a cache and has an offline mode for pages that were marked as available offline ([Notion blog](https://www.notion.com/blog/how-we-made-notion-available-offline)). This is a cache with offline support and not a local-first architecture.
- **WorkFlowy** remembers changes that are made offline and syncs them when the device is online again ([WorkFlowy blog](https://blog.workflowy.com/workflowy-goes-offline/)).

Linear and Capacities are the closest to the local-first model from this article. Notion and WorkFlowy are cloud apps with offline support.

</FaqItem>
</Faq>

## See also

<RxdbLogo alt="JavaScript Angular Database" />
<br />
<br />

- Discuss [this topic on HackerNews](https://news.ycombinator.com/item?id=43289885)
- [Local-First Technologies](../alternatives.md): A list of databases and technologies (besides [RxDB](/)) that support offline-first or local-first use cases.
- [Discord](/chat/): Join our Discord server to talk with people and share ideas about this topic.
- [Ink & Switch](https://martin.kleppmann.com/papers/local-first.pdf): The "original" paper about Local-First from 2019 where the naming of local-first Software was first used and described.
- [Learn how to build a local-first Application with RxDB](../quickstart.md).


