---
title: Optimistic UI - What It Is, How It Works, and How to Build One
slug: optimistic-ui.html
description: An optimistic UI shows the result of a user action before the server has confirmed it. How the pattern works, how to build it by hand or with a local database like RxDB, and when not to use it.
image: /headers/optimistic-ui.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# Building an Optimistic UI with RxDB

An **optimistic UI** is a pattern where the interface shows the result of a user action at once, before the server has confirmed it. The app assumes that the request will succeed. When the server answers, the app keeps the change, or it reverts the change and shows an error. The user does not wait for a loading spinner, because the network request runs after the UI has already updated.

Other names for the same pattern are optimistic updates and optimistic rendering.

## How an Optimistic UI Works

Each optimistic update has three steps:

1. **Apply.** The user clicks, and the app changes its local state and renders the new state.
2. **Send.** The app sends the change to the server in the background.
3. **Reconcile.** When the server confirms, nothing visible happens. When the server rejects the change, or another user changed the same data, the app corrects the local state.

A pessimistic UI does the steps in a different order: send, wait, then apply. The difference for the user is the waiting time of one network round trip per action.

## Two Ways to Build an Optimistic UI

| | Optimistic updates by hand | Local database with sync |
| --- | --- | --- |
| Where the change is applied first | In component state or a query cache | In a database on the device |
| Rollback | You write it per action | Not needed, the write is real and local |
| Survives a page reload | No, unless you persist the pending changes | Yes |
| Works offline | No | Yes |
| Other tabs see the change | No | Yes |
| Conflicts with other users | You handle them per endpoint | One conflict handler per collection |
| Backend | Any API, no changes needed | Needs an endpoint for the replication |

### Optimistic Updates by Hand

Without a library, you keep a copy of the old state, apply the change, and restore the old state when the request fails:

```ts
async function toggleLike(post) {
  const previous = { ...post };

  // 1. apply
  post.liked = !post.liked;
  render(post);

  try {
    // 2. send
    const response = await fetch('/api/posts/' + post.id + '/like', {
      method: 'POST',
      body: JSON.stringify({ liked: post.liked })
    });
    if (!response.ok) {
      throw new Error('request failed');
    }
  } catch (err) {
    // 3. reconcile: roll back
    Object.assign(post, previous);
    render(post);
    showError('Could not save your like');
  }
}
```

Frameworks have helpers for this. React 19 ships the [useOptimistic](https://react.dev/reference/react/useOptimistic) hook, which its documentation describes as "a React Hook that lets you optimistically update the UI". Query libraries let you write to their cache before the request and restore it in an error callback.

This works for single actions like a "like" button. It gets hard when several pending actions depend on each other, when the user reloads the page before the request has finished, or when the device is offline. The rollback code has to be written for each action.

### A Local Database with Sync

The other way is to move the state into a [local database](./local-database.md). The user action is a write to that database. The UI subscribes to queries and renders what the database contains. A [replication](../replication.md) process sends the writes to the server in the background and applies the changes of other users.

With this setup there is no optimistic state that differs from the real state. The local write is the state. This is the [local-first](../offline-first.md) architecture, and it is what [RxDB](/) is built for.

<CenteredImage src="/files/loading-spinner-not-needed.gif" alt="loading spinner not needed" width={300} height={198} />

## Benefits of an Optimistic UI

- **No loading spinners.** The user sees the result of an action without waiting for a network round trip. See [zero latency local-first](./zero-latency-local-first.md).
- **The app works offline.** With a local database, the user keeps reading and writing without a connection, and the changes are synced when the network is back.
- **Fewer server endpoints.** One replication endpoint replaces a separate route per user action.
- **Less server load.** Local changes are sent in batches, not as one request per interaction.
- **Retries are built in.** When a request fails, the [replication](../replication.md) sends it again. You do not write retry logic per action.

<RxdbLogo alt="RxDB Database" />

## Building Optimistic UI Apps with RxDB

RxDB stores the data on the device, in [IndexedDB](../rx-storage-indexeddb.md), [OPFS](../rx-storage-opfs.md), [SQLite](../rx-storage-sqlite.md), or another [storage](../rx-storage.md). A write goes to the local storage first, and each subscribed query emits the new result.

```ts
// the user action is a local write, there is no request to wait for
async function toggleLike(postDoc) {
  await postDoc.incrementalPatch({ liked: !postDoc.liked });
}

// the UI renders what the query emits
db.posts.find({ selector: { liked: true } }).$.subscribe(likedPosts => {
  renderLikedPosts(likedPosts);
});
```

There is no rollback code in this sample, and no code that tracks pending requests.

### Real-Time UI Changes on Updates

RxDB is built around observables that emit when the state changes, from a local write or from the replication.

- **The UI refreshes on each change.** A subscription to a [query](../rx-query.md) or a document notifies the UI. There is no polling and no manual refetch.
- **Other tabs update too.** When the same database is open in several [browser](./browser-database.md) tabs, a change in one tab arrives in the others.

<CenteredImage src="/files/multiwindow.gif" alt="RxDB multi tab" width={450} height={284} />

- **Queries are not re-run on each write.** RxDB uses the [EventReduce algorithm](https://github.com/pubkey/event-reduce) to calculate the new query result from the old result and the change event.

### Replication with a Server

The [Sync Engine](../replication.md) connects the local database with your backend:

- **Incremental and live.** RxDB pushes local changes when a network is available and pulls the changes of the server as they happen.
- **Offline changes are kept.** Writes made offline stay in the local database and are pushed after the connection is back.
- **Conflicts are detected.** When two clients changed the same document, the push is rejected with the current server state, and a conflict handler on the client resolves it.
- **The transport is your choice.** The server can notify the clients over WebSockets, Server-Sent Events, or long-polling. See the [comparison of these protocols](./websockets-sse-polling-webrtc-webtransport.md).

<CenteredImage src="/files/animations/realtime.gif" alt="realtime ui updates" width={700} height={257} />

## Optimistic UI in Various Frameworks

### React Example
<CenteredImage src="../files/icons/react.svg" alt="React" width={80} height={71} />

In [React](./react-database.md), the `useLiveRxQuery` hook of the [RxDB React integration](../react.md) re-renders the component when the query result changes:

```tsx
import { useLiveRxQuery } from 'rxdb/plugins/react';
import type { UseRxQueryOptions } from 'rxdb/plugins/react';

const query: UseRxQueryOptions = {
  collection: 'posts',
  query: {
    selector: {},
    sort: [{ createdAt: 'desc' }]
  }
};

function PostList() {
  const { results } = useLiveRxQuery(query);

  return (
    <ul>
      {results.map(post => (
        <li key={post.id}>
          {post.title}
          <button onClick={() => post.incrementalPatch({ liked: !post.liked })}>
            {post.liked ? 'Unlike' : 'Like'}
          </button>
        </li>
      ))}
    </ul>
  );
}
```

The click handler writes to the local database. The hook emits the new result and React renders it.

### Angular Example
<CenteredImage src="../files/icons/angular.svg" alt="Angular" width={80} height={80} />

In [Angular](./angular-database.md), the `async` pipe subscribes to the observable of a query in the template:

```html
<ul *ngIf="(myCollection.find().$ | async) as docs">
  <li *ngFor="let doc of docs">
    {{ doc.name }}
  </li>
</ul>
```

`myCollection.find().$` emits a new array of [documents](../rx-document.md) when the data in the [collection](../rx-collection.md) changes, and Angular renders the list again.

## Downsides of Optimistic UI Apps

- **The user sees unconfirmed changes.** When the server rejects a change later, the UI has to correct itself, and the user needs a message that explains what happened.
- **Conflicts.** Several devices can edit the same data before they sync. RxDB uses [revisions](../transactions-conflicts-revisions.md) to detect these conflicts, and your conflict handler decides the result.
- **The server has to support it.** For a replication, the backend must return documents with a revision or an update time, and it must detect conflicting writes. See the [replication docs](../replication.md).
- **Storage limits.** Data on the client is bound by the [storage quota](./indexeddb-max-storage-limit.md) of the browser, which is 10% to 60% of the disk depending on the browser.

## Conflict Resolution Strategies

- **Last write wins.** The update that reaches the server last overwrites the earlier ones. This fits data where a lost update does not matter, like a "like" flag.
- **First write wins (RxDB default).** The first push defines the new state. A later push that was based on an outdated state is a conflict, and the client resolves it. See [conflict handling](../transactions-conflicts-revisions.md).
- **Merge by field.** The conflict handler combines both states, for example by taking each field from the side that changed it. This fits collaborative apps where whole documents should not be overwritten.
- **Ask the user.** In workflows like a checkout or a form with legal weight, show both versions and let the user choose.

## When (and When Not) to Use Optimistic UI

Use it when:

- Most writes succeed, like in chat apps, feeds, todo lists, and [realtime interactions](./realtime-database.md).
- The app has to work with a slow or missing connection.
- The action is easy to correct later.

Do not use it when:

- The server often rejects the action, for example because of complex validation.
- The action cannot be undone, like a payment or a booking of a limited resource.
- Showing success early would mislead the user about the outcome.

Many apps mix both. They update the UI optimistically for most actions and wait for the server on the few critical ones.

## FAQ

<Faq>
<FaqItem question="What is an optimistic UI?">

An optimistic UI shows the result of a user action at once and sends the request to the server afterwards. The app assumes that the request will succeed. When the server rejects it, the app reverts the change and tells the user.

</FaqItem>
<FaqItem question="How is an optimistic UI implemented?">

There are two ways. You can apply the change to the component state or a query cache, send the request, and roll back on an error. Or you can write the change to a local database like [RxDB](../rx-database.md), render the UI from that database, and let a background replication sync with the server.

</FaqItem>
<FaqItem question="What is the difference between optimistic and pessimistic UI updates?">

A pessimistic UI sends the request, waits for the answer of the server, and then updates the screen. An optimistic UI updates the screen first and sends the request afterwards. The optimistic version saves the user one network round trip of waiting per action.

</FaqItem>
<FaqItem question="What happens when an optimistic update fails?">

The app has to bring the UI back in line with the server. With hand-written optimistic updates, you restore the previous state in an error handler. With a synced local database, the replication retries the request, and when the server has a different state, the conflict handler decides the result.

</FaqItem>
<FaqItem question="Does React have built-in support for optimistic UI?">

Yes. React 19 has the [useOptimistic](https://react.dev/reference/react/useOptimistic) hook. It shows a temporary state while an async action is running. It does not persist the pending change and it does not work offline, so apps that need those use a local database.

</FaqItem>
<FaqItem question="When should I not use an optimistic UI?">

When the action often fails on the server, when it cannot be undone, or when showing success too early would mislead the user. Payments and bookings of limited resources are the common examples.

</FaqItem>
</Faq>

## Follow Up

- Do the [RxDB Quickstart](../quickstart.md) to set up a database with a reactive query.
- Try the [RxDB Quickstart Demo](https://pubkey.github.io/rxdb-quickstart/), which updates the UI from local writes and syncs in realtime.
- Build an app where each write shows up at once and syncs later: [How to Build a Local-First App with Sync](./how-to-build-local-first-app.md).
- Read how the [replication](../replication.md) and the [conflict handling](../transactions-conflicts-revisions.md) work.
- The source code is on [GitHub](/code/).
