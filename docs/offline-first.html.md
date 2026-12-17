# Local First / Offline First

> Offline-first (local-first) software stores its data on the client device and syncs with the server in the background. How it works, its benefits and risks, and best practices.

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';



Offline-first, also called local-first, is a software architecture where the app stores its data on the device of the user and reads and writes to that local copy first. The server is synced in the background. The app therefore works the same with a fast connection, a slow connection, or no connection.

To build it, the data has to be stored on the client. You can do that with your own caching logic, or with an [offline database](https://rxdb.info/articles/offline-database.html.md) like [RxDB](https://rxdb.info) that stores the data in a local storage like [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html.md) and replicates it from and to the backend. This makes the local database, not the server, the gateway for all persistent changes in application state. In [DDIL environments](https://rxdb.info/articles/ddil-database.html.md), where the connection is denied, disrupted, intermittent, or limited most of the time, this is the only architecture that works.

> **Offline first is not about having no internet connection**

Mobile networks have become better, and having no internet is less common than it was, even in remote locations. The reasons on this page are therefore not about offline usage. Offline-first applications are better because of what happens when the data is already on the device.

:::note
I wrote a follow-up version of this page: [Why Local-First Is the Future and what are Its Limitations](https://rxdb.info/articles/local-first-future.html.md)
:::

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

1. **A local database on the device.** All reads and writes of the UI go to this database. In the browser it stores the data in IndexedDB or [OPFS](https://rxdb.info/rx-storage-opfs.html.md), on mobile and desktop mostly in [SQLite](https://rxdb.info/rx-storage-sqlite.html.md).
2. **A replication with the backend.** A background process pushes local changes to the server and pulls the changes of other devices. When the device is offline, the changes wait in the local database and are sent after the connection is back. In RxDB this is the [Sync Engine](https://rxdb.info/replication.html.md).
3. **A conflict strategy.** Two devices can change the same document while both are offline. The app needs a rule for which state wins or how the states are merged. See [conflict handling](https://rxdb.info/transactions-conflicts-revisions.html.md).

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

The benefits are explained in the sections below. Each risk is described on the page [Downsides of Offline First](https://rxdb.info/downsides-of-offline-first.html.md).

## UX is better without loading spinners

In most web applications, each user interaction like fetching, saving, or deleting data is a request to the backend. The user waits for the unknown latency to and from a remote server while looking at a loading spinner.

In offline-first apps, the operations go directly against the local storage. There is no perceptible loading time, so a loading spinner is not needed at all. As soon as the user clicks, the UI shows the new state.

## Multi-tab usage works {#multi-tab-usage-just-works}

Many websites, even big ones, do not handle multiple tabs correctly. When a user has several tabs of the website open and logs in on one of them, the state does not change on the other tabs.

In offline-first applications there is exactly one state of the data across all tabs. Offline-first databases like RxDB store the data in IndexedDB and **share the state** between all tabs of the same origin.

## Latency is more important than bandwidth

In the past, the bandwidth was the limiting factor for the loading time of an application. Bandwidth has improved over the years, and now latency is the limiting factor. You can increase the bandwidth with more cables or more satellites. Reducing the latency is not possible in the same way, because it is defined by the speed of light and the distance to the server.

London and San Francisco are about 8,600 km apart. Light in a glass fibre travels at about 200,000 km per second, so one request and its response need at least 86 ms, before any routing or server time is added.

Offline-first applications benefit from this trade. More bandwidth makes the initial sync of the data faster. Once the data is on the device, the latency to the backend no longer matters because the queries run locally with [zero latency](https://rxdb.info/articles/zero-latency-local-first.html.md).

## Realtime comes for free

Most websites show **old data**. They display the state that was loaded from the backend when the user opened the site.

To fix this, you can build a realtime website with a websocket that streams updates from the backend to the client. This means work. The client has to tell the server which page is open and which updates it is interested in. Then the server pushes updates over the websocket and the client updates the UI.

With offline-first applications, you already have a realtime [replication](https://rxdb.info/replication.html.md) with the backend. Most offline-first databases have a changestream or data subscriptions. With [RxDB](https://github.com/pubkey/rxdb) you can subscribe to query results or to single fields of documents, so the UI updates when the data on the backend changes.

## Scales with data size, not with the amount of user interaction

In a normal application, each user interaction can result in several requests to the backend. The more the users interact with the application, the more backend resources you have to provide.

Offline-first applications do not scale with the number of user actions. They scale with the amount of data. Once the data is on the client, the user can do as many interactions as required without a request to the server.

## Modern apps have longer runtimes

In the past, websites were used for a short time. You opened a page, did one action, and closed it. This made the first load time the important metric for page speed.

Today single page applications are opened once and used over the whole day: chat apps, email clients, [PWAs](https://rxdb.info/articles/progressive-web-app-database.html.md), and hybrid apps. This makes the time per user interaction more important than the initial loading time. Offline-first applications benefit from that, because there is no loading time on user actions, and the time to load the initial state matters less.

## You might not need REST

In a normal web application, you make a different request for each kind of data interaction. For each one you define a route, implement a route handler on the backend, and write client code to send or fetch the data. The more complex the application becomes, the more REST routes you have to maintain.

With offline-first apps, you can skip most of that work. You replicate the state from the server to the client. The replication does not run once, it is a **realtime replication**, and changes on one side arrive on the other side. On the client, each piece of state is one database query away.

This only works for amounts of data that the client can load and store. Within that limit, it makes prototypes and small apps much faster to build.

## You might not need Redux

Data is hard, especially in UI applications where many things happen at the same time. The user clicks around. Data is loaded from the server. All of it changes the global state of the app. To manage this, it is common to use state management libraries like Redux or MobX, and to wrap each mutation of data so that the UI can react to it.

In offline-first apps, the global state is already in one place, the [local database](https://rxdb.info/articles/local-database.html.md). It does not matter if a change came from the UI, another tab, the backend, or another device of the same user. You write to the database and you subscribe to queries.

## Best Practices for Local-First Software

1. **Sync a bounded part of the data.** Replicate what the current user needs, not the whole backend. See [partial sync](https://rxdb.info/partial-sync.html.md).
2. **Decide the conflict rule before the first release.** "Last write wins" is a decision. Make it on purpose, or write a [conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md) that merges.
3. **Treat the local data as a cache that can be deleted.** Browsers evict data, see the [IndexedDB storage limits](https://rxdb.info/articles/indexeddb-max-storage-limit.html.md). Keep a copy on the server and request persistent storage.
4. **Plan schema migrations from the start.** Each client has its own copy of the data and runs the [migration](https://rxdb.info/migration-schema.html.md) at its own time.
5. **Enforce permissions on the server.** The client can be modified by its user, so the replication endpoint has to check what each user may read and write.
6. **Test with the network turned off.** Write data, reload the app, turn the network back on, and check that the data arrives on a second device.

## FAQ

Offline-first is an architecture where the app stores its data on the device and reads and writes to that local copy first. A background replication syncs the data with the server. The app works with or without a connection.

They describe the same architecture. "Offline-first" is the older term from web and mobile development. "Local-first" comes from an essay by Kleppmann, Wiggins, van Hardenberg, and McGranaghan from April 2019 that adds data ownership and long-term access to the data as goals.

The app has a local database on the device. The UI reads and writes only to this database. A replication process pushes local changes to a server and pulls the changes of other devices. When two devices changed the same data while offline, a conflict rule decides the final state.

The benefits are an instant UI without loading spinners, offline support, realtime updates, and less load on the server. The risks are that the dataset has to fit on the device, that offline devices can create conflicts, that the data is only eventually consistent, and that schema migrations run on each client. The [downsides page](https://rxdb.info/downsides-of-offline-first.html.md) describes each risk.

When the data of one user is too large for the device, when the app needs strong consistency like a bank transfer, or when the data must never be stored on the client.

In JavaScript apps, [RxDB](https://rxdb.info/rx-database.html.md) is a local database with a replication protocol for your own backend and plugins for [CouchDB](https://rxdb.info/replication-couchdb.html.md), [GraphQL](https://rxdb.info/replication-graphql.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), and [Supabase](https://rxdb.info/replication-supabase.html.md). It runs in the browser, in [React Native](https://rxdb.info/react-native-database.html.md), in [Capacitor](https://rxdb.info/capacitor-database.html.md), and in [Electron](https://rxdb.info/electron-database.html.md). Other options are listed on the [alternatives page](https://rxdb.info/alternatives.html.md).

## Follow up

- Learn how to store and query data with RxDB in the [RxDB Quickstart](https://rxdb.info/quickstart.html.md)
- [Downsides of Offline First](https://rxdb.info/downsides-of-offline-first.html.md)
- Build an app step by step: [How to Build a Local-First App with Sync](https://rxdb.info/articles/how-to-build-local-first-app.html.md) and [How to Build an Offline-First React Native App with Sync](https://rxdb.info/articles/offline-first-react-native-app.html.md)
- [Why Local-First Is the Future and what are Its Limitations](https://rxdb.info/articles/local-first-future.html.md)
