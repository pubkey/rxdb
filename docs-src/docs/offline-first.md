---
title: Local First / Offline First
slug: offline-first.html
description: Offline-first (local-first) software stores its data on the client device and syncs with the server in the background. How it works, its benefits and risks, and best practices.
image: /headers/offline-first.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Local First / Offline First

Offline-first, also called local-first, is a software architecture where the app stores its data on the device of the user and reads and writes to that local copy first. The server is synced in the background. The app therefore works the same with a fast connection, a slow connection, or no connection.

To build it, the data has to be stored on the client. You can do that with your own caching logic, or with an [offline database](./articles/offline-database.md) like [RxDB](https://rxdb.info) that stores the data in a local storage like [IndexedDB](./rx-storage-indexeddb.md) and replicates it from and to the backend. This makes the local database, not the server, the gateway for all persistent changes in application state. In [DDIL environments](./articles/ddil-database.md), where the connection is denied, disrupted, intermittent, or limited most of the time, this is the only architecture that works.

> **Offline first is not about having no internet connection**

Mobile networks have become better, and having no internet is less common than it was, even in remote locations. The reasons on this page are therefore not about offline usage. Offline-first applications are better because of what happens when the data is already on the device.

:::note
I wrote a follow-up version of this page: [Why Local-First Is the Future and what are Its Limitations](./articles/local-first-future.md)
:::

<RxdbLogo alt="RxDB" />

## Offline-First and Local-First

Both terms describe the same architecture. "Offline-first" is the older term from web and mobile development. "Local-first" was coined in the essay [Local-first software](https://www.inkandswitch.com/essay/local-first/) by Martin Kleppmann, Adam Wiggins, Peter van Hardenberg, and Mark McGranaghan from April 2019. The essay proposes "a set of principles for software that enables both collaboration and ownership for users" and lists seven ideals:

1. No spinners: your work at your fingertips
2. Your work is not trapped on one device
3. The network is optional
4. Seamless collaboration with your colleagues
5. The Long Now
6. Security and privacy by default
7. You retain ultimate ownership and control

The essay puts more weight on data ownership. In practice both terms are used for apps that keep the primary copy of the data on the device, and this page uses them as synonyms.

## How Offline-First Software Works

An offline-first app has three parts:

1. **A local database on the device.** All reads and writes of the UI go to this database. In the browser it stores the data in IndexedDB or [OPFS](./rx-storage-opfs.md), on mobile and desktop mostly in [SQLite](./rx-storage-sqlite.md).
2. **A replication with the backend.** A background process pushes local changes to the server and pulls the changes of other devices. When the device is offline, the changes wait in the local database and are sent after the connection is back. In RxDB this is the [Sync Engine](./replication.md).
3. **A conflict strategy.** Two devices can change the same document while both are offline. The app needs a rule for which state wins or how the states are merged. See [conflict handling](./transactions-conflicts-revisions.md).

The essay describes the same model: "Since local-first applications store the primary copy of their data in each device's local filesystem, the user can read and write this data anytime, even while offline."

## Benefits and Risks of Local-First Software

| Benefits | Risks |
| --- | --- |
| No loading spinners, each read and write is local | The dataset has to fit on the device |
| The app keeps working without a connection | Two offline devices can create conflicts |
| The UI updates in realtime on each change | The data is eventually consistent, not strongly consistent |
| The server load depends on the data size, not on the number of interactions | Browsers can delete local data |
| Less backend and state management code | Schema changes have to be migrated on each client |
| The same state in all browser tabs | Permissions have to be enforced in the replication |

The benefits are explained in the sections below. Each risk is described on the page [Downsides of Offline First](./downsides-of-offline-first.md).

## UX is better without loading spinners

In most web applications, each user interaction like fetching, saving, or deleting data is a request to the backend. The user waits for the unknown latency to and from a remote server while looking at a loading spinner.

In offline-first apps, the operations go directly against the local storage. There is no perceptible loading time, so a loading spinner is not needed at all. As soon as the user clicks, the UI shows the new state.

<CenteredImage src="./files/loading-spinner-not-needed.gif" alt="loading spinner not needed" width={300} height={198} />

## Multi-tab usage works {#multi-tab-usage-just-works}

Many websites, even big ones, do not handle multiple tabs correctly. When a user has several tabs of the website open and logs in on one of them, the state does not change on the other tabs.

In offline-first applications there is exactly one state of the data across all tabs. Offline-first databases like RxDB store the data in IndexedDB and **share the state** between all tabs of the same origin.

<CenteredImage src="./files/multiwindow.gif" alt="RxDB multi tab" width={450} height={284} />

## Latency is more important than bandwidth

In the past, the bandwidth was the limiting factor for the loading time of an application. Bandwidth has improved over the years, and now latency is the limiting factor. You can increase the bandwidth with more cables or more satellites. Reducing the latency is not possible in the same way, because it is defined by the speed of light and the distance to the server.

London and San Francisco are about 8,600 km apart. Light in a glass fibre travels at about 200,000 km per second, so one request and its response need at least 86 ms, before any routing or server time is added.

Offline-first applications benefit from this trade. More bandwidth makes the initial sync of the data faster. Once the data is on the device, the latency to the backend no longer matters because the queries run locally with [zero latency](./articles/zero-latency-local-first.md).

<CenteredImage src="./files/latency-london-san-franzisco.png" alt="latency London San Francisco" width={300} height={145} />

## Realtime comes for free

Most websites show **old data**. They display the state that was loaded from the backend when the user opened the site.

To fix this, you can build a realtime website with a websocket that streams updates from the backend to the client. This means work. The client has to tell the server which page is open and which updates it is interested in. Then the server pushes updates over the websocket and the client updates the UI.

With offline-first applications, you already have a realtime [replication](./replication.md) with the backend. Most offline-first databases have a changestream or data subscriptions. With [RxDB](https://github.com/pubkey/rxdb) you can subscribe to query results or to single fields of documents, so the UI updates when the data on the backend changes.

<CenteredImage src="./files/animations/realtime.gif" alt="realtime ui updates" width={700} height={257} />

## Scales with data size, not with the amount of user interaction

In a normal application, each user interaction can result in several requests to the backend. The more the users interact with the application, the more backend resources you have to provide.

Offline-first applications do not scale with the number of user actions. They scale with the amount of data. Once the data is on the client, the user can do as many interactions as required without a request to the server.

## Modern apps have longer runtimes

In the past, websites were used for a short time. You opened a page, did one action, and closed it. This made the first load time the important metric for page speed.

Today single page applications are opened once and used over the whole day: chat apps, email clients, [PWAs](./articles/progressive-web-app-database.md), and hybrid apps. This makes the time per user interaction more important than the initial loading time. Offline-first applications benefit from that, because there is no loading time on user actions, and the time to load the initial state matters less.

## You might not need REST

In a normal web application, you make a different request for each kind of data interaction. For each one you define a route, implement a route handler on the backend, and write client code to send or fetch the data. The more complex the application becomes, the more REST routes you have to maintain.

With offline-first apps, you can skip most of that work. You replicate the state from the server to the client. The replication does not run once, it is a **realtime replication**, and changes on one side arrive on the other side. On the client, each piece of state is one database query away.

This only works for amounts of data that the client can load and store. Within that limit, it makes prototypes and small apps much faster to build.

## You might not need Redux

Data is hard, especially in UI applications where many things happen at the same time. The user clicks around. Data is loaded from the server. All of it changes the global state of the app. To manage this, it is common to use state management libraries like Redux or MobX, and to wrap each mutation of data so that the UI can react to it.

In offline-first apps, the global state is already in one place, the [local database](./articles/local-database.md). It does not matter if a change came from the UI, another tab, the backend, or another device of the same user. You write to the database and you subscribe to queries.

## Best Practices for Local-First Software

1. **Sync a bounded part of the data.** Replicate what the current user needs, not the whole backend. See [partial sync](./partial-sync.md).
2. **Decide the conflict rule before the first release.** "Last write wins" is a decision. Make it on purpose, or write a [conflict handler](./transactions-conflicts-revisions.md) that merges.
3. **Treat the local data as a cache that can be deleted.** Browsers evict data, see the [IndexedDB storage limits](./articles/indexeddb-max-storage-limit.md). Keep a copy on the server and request persistent storage.
4. **Plan schema migrations from the start.** Each client has its own copy of the data and runs the [migration](./migration-schema.md) at its own time.
5. **Enforce permissions on the server.** The client can be modified by its user, so the replication endpoint has to check what each user may read and write.
6. **Test with the network turned off.** Write data, reload the app, turn the network back on, and check that the data arrives on a second device.

## FAQ

<Faq>
<FaqItem question="What is offline-first?">

Offline-first is an architecture where the app stores its data on the device and reads and writes to that local copy first. A background replication syncs the data with the server. The app works with or without a connection.

</FaqItem>
<FaqItem question="What is the difference between offline-first and local-first?">

They describe the same architecture. "Offline-first" is the older term from web and mobile development. "Local-first" comes from an essay by Kleppmann, Wiggins, van Hardenberg, and McGranaghan from April 2019 that adds data ownership and long-term access to the data as goals.

</FaqItem>
<FaqItem question="How does local-first software work?">

The app has a local database on the device. The UI reads and writes only to this database. A replication process pushes local changes to a server and pulls the changes of other devices. When two devices changed the same data while offline, a conflict rule decides the final state.

</FaqItem>
<FaqItem question="What are the benefits and risks of local-first software?">

The benefits are an instant UI without loading spinners, offline support, realtime updates, and less load on the server. The risks are that the dataset has to fit on the device, that offline devices can create conflicts, that the data is only eventually consistent, and that schema migrations run on each client. The [downsides page](./downsides-of-offline-first.md) describes each risk.

</FaqItem>
<FaqItem question="When is offline-first the wrong choice?">

When the data of one user is too large for the device, when the app needs strong consistency like a bank transfer, or when the data must never be stored on the client.

</FaqItem>
<FaqItem question="Which database can I use for an offline-first app?">

In JavaScript apps, [RxDB](./rx-database.md) is a local database with a replication protocol for your own backend and plugins for [CouchDB](./replication-couchdb.md), [GraphQL](./replication-graphql.md), [Firestore](./replication-firestore.md), and [Supabase](./replication-supabase.md). It runs in the browser, in [React Native](./react-native-database.md), in [Capacitor](./capacitor-database.md), and in [Electron](./electron-database.md). Other options are listed on the [alternatives page](./alternatives.md).

</FaqItem>
</Faq>

## Follow up

- Learn how to store and query data with RxDB in the [RxDB Quickstart](./quickstart.md)
- [Downsides of Offline First](./downsides-of-offline-first.md)
- Build an app step by step: [How to Build a Local-First App with Sync](./articles/how-to-build-local-first-app.md) and [How to Build an Offline-First React Native App with Sync](./articles/offline-first-react-native-app.md)
- [Why Local-First Is the Future and what are Its Limitations](./articles/local-first-future.md)
