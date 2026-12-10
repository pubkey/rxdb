---
title: React Storage - How to Store Data in localStorage, IndexedDB, and RxDB
slug: reactjs-storage.html
description: How to store data in a React app. A useLocalStorage hook with useSyncExternalStore, the limits of localStorage, when to move to IndexedDB, and how RxDB adds queries, live updates, encryption, and sync.
image: /headers/reactjs-storage.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';
import {CenteredImage} from '@site/src/components/centered-image';

# ReactJS Storage - From Basic LocalStorage to Advanced Offline Apps with RxDB

A React app has three places to store data on the device of the user. `localStorage` holds small values like settings, [IndexedDB](./react-indexeddb.md) holds larger and structured data, and a database like [RxDB](/) runs on top of these and adds queries, live updates, and sync. React state alone is lost on each page reload, so anything that has to survive a reload must go into one of the three.

This guide starts with localStorage in React, shows where it stops being enough, and then moves on to IndexedDB and RxDB.

| | localStorage | IndexedDB | RxDB |
| --- | --- | --- | --- |
| Data model | Key-value pairs of strings | Objects in object stores with indexes | JSON documents with a schema |
| Size limit | 5 MiB per origin | Up to 60% of the disk | The limit of the storage it runs on |
| API | Synchronous | Asynchronous, event based | Asynchronous, promises and observables |
| Queries | By key only | By key and index ranges | JSON queries with indexes |
| Re-render on change | Manual | Manual | Built in with hooks, observables, or signals |
| Sync with a server | None | None | Built in |
| Use it for | Settings, flags, a theme | Large data when you write the access layer yourself | Application data of offline capable apps |

The size limits are from the MDN page [Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), checked on December 10, 2026. Firefox allows 10% of the disk with a cap of 10 GiB for IndexedDB.

## How to Store Data in localStorage in React

[localStorage](./localstorage.md) is built into the browser and stores key-value pairs of strings. The shortest way to use it in React is to read the value in the initializer of `useState` and to write it in an effect.

```tsx
import { useState, useEffect } from 'react';

function UsernameInput() {
  const [username, setUsername] = useState(() => {
    const saved = localStorage.getItem('username');
    return saved ? JSON.parse(saved) : '';
  });

  useEffect(() => {
    localStorage.setItem('username', JSON.stringify(username));
  }, [username]);

  return (
    <input
      type="text"
      value={username}
      onChange={e => setUsername(e.target.value)}
      placeholder="Enter your username"
    />
  );
}
```

The function passed to `useState` runs only on the first render, so localStorage is read once and not on each render. `JSON.stringify()` and `JSON.parse()` are needed because localStorage stores strings only.

This version has two gaps. Two components that use the same key do not see the changes of each other, and it throws during server-side rendering, because `localStorage` does not exist on the server.

### A useLocalStorage Hook with useSyncExternalStore

React has a hook for state that lives outside of React. The React documentation describes [useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore) as "a React Hook that lets you subscribe to an external store". localStorage is such a store.

```tsx
import { useCallback, useMemo, useSyncExternalStore } from 'react';

function subscribe(callback: () => void) {
  // fires when another tab changes the storage
  window.addEventListener('storage', callback);
  // fires when this tab changes the storage
  window.addEventListener('local-storage', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('local-storage', callback);
  };
}

export function useLocalStorage<T>(key: string, initialValue: T) {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null // used during server-side rendering
  );

  const value = useMemo<T>(
    () => (raw === null ? initialValue : JSON.parse(raw)),
    [raw]
  );

  const setValue = useCallback((newValue: T) => {
    localStorage.setItem(key, JSON.stringify(newValue));
    window.dispatchEvent(new Event('local-storage'));
  }, [key]);

  return [value, setValue] as const;
}
```

```tsx
function ThemeSwitch() {
  const [theme, setTheme] = useLocalStorage('theme', 'light');
  return (
    <button onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
      Current theme: {theme}
    </button>
  );
}
```

This hook solves the gaps of the first version:

- **All components update.** Each component that uses the same key re-renders when the value changes.
- **Other tabs update.** The browser fires the `storage` event in all other tabs of the same origin. It does not fire in the tab that made the change, which is why the hook dispatches its own `local-storage` event.
- **Server-side rendering works.** The third argument of `useSyncExternalStore` returns the value for the server render, so frameworks like Next.js do not access `localStorage` on the server.

### What to Store in localStorage and What Not

Good fits are a theme, a language, the state of a sidebar, the draft of a form, and a flag that a hint was dismissed.

Do not store these:

- **Session ids and tokens.** Each script on the page can read localStorage. The [OWASP HTML5 Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#local-storage) says: "Do not store session identifiers in local storage as the data is always accessible by JavaScript." Use a cookie with the `HttpOnly` flag.
- **Lists that grow.** The limit is 5 MiB per origin, and a write above it throws a `QuotaExceededError`.
- **Data that you have to search.** There are no indexes. Finding one item means parsing the whole value.

### The Limits of localStorage in React

- **It is synchronous.** Each read and write blocks the main thread, which is the thread that renders your components.
- **It stores strings only.** Each write serializes the whole value and each read parses it again.
- **It has no queries and no indexes.**
- **It does not work in workers.**
- **It has no sync.** The `storage` event tells other tabs about a change. It does not send anything to a server or to another device.

For settings, localStorage is the right tool. When the app stores lists of items, searches them, or has to work offline with a backend, it needs a different storage.

## LocalStorage vs. IndexedDB in React

[IndexedDB](../rx-storage-indexeddb.md) is the database of the browser. It stores JavaScript objects without serializing them to strings, has indexes and transactions, works in workers, and its [storage limit](./indexeddb-max-storage-limit.md) is a share of the disk and not a few megabytes.

The cost is the API. IndexedDB is based on requests and events and not on promises, it has no query language, and it does not tell a React component when data has changed. An app that uses it directly has to write the access layer, the re-rendering, and the handling of multiple tabs itself. The article about [IndexedDB in React](./react-indexeddb.md) shows this in detail.

<RxdbLogo alt="RxDB" width={250} />

## RxDB as Storage for React

[RxDB](/) is a database that runs inside of the React app. It stores [JSON documents](./json-database.md) in a [storage](../rx-storage.md) that you pick, for example localStorage, IndexedDB, or OPFS, and adds queries, live updates, and sync on top.

### Creating the Database

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

export async function getDatabase() {
  const db = await createRxDatabase({
    name: 'tododb',
    storage: getRxStorageLocalstorage()
  });

  await db.addCollections({
    todos: {
      schema: {
        title: 'todo schema',
        version: 0,
        type: 'object',
        primaryKey: 'id',
        properties: {
          id: { type: 'string', maxLength: 100 },
          name: { type: 'string' },
          done: { type: 'boolean', default: false }
        },
        required: ['id', 'name', 'done']
      }
    }
  });

  // upsert and not insert, because the document is still there after a reload
  await db.todos.upsert({ id: 'todo1', name: 'Learn RxDB', done: false });

  return db;
}
```

### Live Queries with React Hooks

The [React plugin](../react.md) of RxDB has hooks for queries. The database is passed to the components with the `RxDatabaseProvider`, and `useLiveRxQuery` returns the results of a query and re-renders the component when they change.

```tsx
import { useLiveRxQuery } from 'rxdb/plugins/react';
import type { UseRxQueryOptions } from 'rxdb/plugins/react';

const query: UseRxQueryOptions = {
  collection: 'todos',
  query: {
    selector: { done: false },
    sort: [{ name: 'asc' }]
  }
};

function TodoList() {
  const { results, loading } = useLiveRxQuery(query);

  if (loading) {
    return <span>Loading...</span>;
  }

  return (
    <ul>
      {results.map(todo => (
        <li key={todo.id}>{todo.name}</li>
      ))}
    </ul>
  );
}
```

<CenteredImage src="../files/animations/realtime.gif" alt="realtime ui updates" width={700} height={257} />

The component re-renders when a todo is written in the same component, in another component, in another browser tab, or when it arrives from the server through the sync. There is no event wiring like in the `useLocalStorage` hook above.

### Observables without the Hooks

Each query also has an [RxJS](../rx-query.md) observable at `query.$`. You can subscribe to it in an effect when you do not use the React plugin.

```tsx
import { useEffect, useState } from 'react';

function TodoList({ collection }) {
  const [todos, setTodos] = useState([]);

  useEffect(() => {
    // query.$ emits each time the result of the query changes
    const sub = collection.find().$.subscribe(setTodos);
    return () => sub.unsubscribe();
  }, [collection]);

  return (
    <ul>
      {todos.map(todo => (
        <li key={todo.id}>{todo.name}</li>
      ))}
    </ul>
  );
}
```

### Signals Instead of Observables

RxDB can return signals in place of observables. With the [reactivity factory](../reactivity.md) for Preact Signals, each query and each document field has a `$$` property that returns a signal.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';
import {
  PreactSignalsRxReactivityFactory
} from 'rxdb/plugins/reactivity-preact-signals';

const db = await createRxDatabase({
  name: 'tododb_signals',
  storage: getRxStorageLocalstorage(),
  reactivity: PreactSignalsRxReactivityFactory
});

// a signal with the results of the query
const todosSignal = db.todos.find().$$;
```

### Encrypting the Stored Data

Data in localStorage and IndexedDB is stored unencrypted on the disk. The [encryption plugin](../encryption.md) of RxDB encrypts the fields that are marked as `encrypted` in the schema before they are written.

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import {
  wrappedKeyEncryptionCryptoJsStorage
} from 'rxdb/plugins/encryption-crypto-js';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const db = await createRxDatabase({
  name: 'secure_react_storage',
  storage: wrappedKeyEncryptionCryptoJsStorage({
    storage: getRxStorageLocalstorage()
  }),
  password: 'MyStrongPassword123'
});

await db.addCollections({
  todos: {
    schema: {
      title: 'todo schema',
      version: 0,
      type: 'object',
      primaryKey: 'id',
      properties: {
        id: { type: 'string', maxLength: 100 },
        name: { type: 'string' },
        note: { type: 'string' }
      },
      required: ['id', 'name'],
      encrypted: ['note'] // this field is encrypted at rest
    }
  }
});
```

### Offline Sync

The [Sync Engine](../replication.md) of RxDB replicates a collection with a backend. There are plugins for HTTP, [GraphQL](../replication-graphql.md), [CouchDB](../replication-couchdb.md), [Firestore](../replication-firestore.md), and more. The app reads and writes the local data, also while the device is [offline](../offline-first.md), and the changes are synced when the connection is back.

## Which Storage to Use in a React App

- **A few settings:** localStorage with the `useLocalStorage` hook from above.
- **State of one tab that should end with the tab:** sessionStorage, which has the same API.
- **The session of a logged-in user:** a cookie with the `HttpOnly` flag, set by the server.
- **Data from the server that is only cached:** a fetching library with a cache, for example TanStack Query.
- **Application data that is queried, has to work offline, or is synced:** a [local database](./local-database.md) like RxDB on top of IndexedDB or OPFS.

A comparison of the [browser storage](./browser-storage.md) APIs with measured read and write times is in [LocalStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md).

## FAQ

<Faq>
<FaqItem question="How do you store data in localStorage in React?">

Read the value in the initializer function of `useState` with `localStorage.getItem()` and write it in a `useEffect` with `localStorage.setItem()`. Objects have to be converted with `JSON.stringify()` and `JSON.parse()`, because localStorage stores strings only.

</FaqItem>
<FaqItem question="What is the best way to store data in localStorage in React?">

Use a `useLocalStorage` hook that is built on `useSyncExternalStore`. It keeps all components that use the same key in sync, updates when another tab changes the value, and works with server-side rendering. The code is in this article.

</FaqItem>
<FaqItem question="Why does localStorage not work with Next.js or server-side rendering?">

`localStorage` is part of the browser and does not exist on the server, so accessing it during the server render throws a `ReferenceError`. Read it in an effect, or use `useSyncExternalStore` with a third argument that returns the value for the server render.

</FaqItem>
<FaqItem question="Does React re-render when localStorage changes?">

No. localStorage is not React state. A component only re-renders when you connect the two, for example with `useSyncExternalStore` and the `storage` event. The `storage` event fires in other tabs only, not in the tab that made the change.

</FaqItem>
<FaqItem question="Should I store a JWT or session token in localStorage?">

No. Each script that runs on the page can read localStorage, so a cross-site scripting bug exposes the token. OWASP recommends not storing session identifiers there. Use a cookie with the `HttpOnly` and `Secure` flags.

</FaqItem>
<FaqItem question="When should a React app use IndexedDB instead of localStorage?">

When the data is larger than a few megabytes, when it has to be searched by a field, or when it is used inside of a worker. localStorage is limited to 5 MiB per origin and blocks the main thread on each access.

</FaqItem>
</Faq>

## Follow Up

- Read the guide on [using RxDB with React](../react.md) and the article about [IndexedDB in React](./react-indexeddb.md).
- Learn more about [localStorage](./localstorage.md) and its limits.
- Start with the [RxDB Quickstart](../quickstart.md).
- The [React example](https://github.com/pubkey/rxdb/tree/master/examples/react) in the RxDB repository shows a full app.
- The source code is on [GitHub](/code/).
