# How to Build an Offline-First React Native App with Sync

> Build an offline-first React Native app in six steps. Store data in a local database, render lists from live queries, and sync with your backend when the device is online.

import {Steps} from '@site/src/components/steps';
import {Faq, FaqItem} from '@site/src/components/faq';



An offline-first React Native app stores its data in a database on the phone, renders each screen from that local database, and syncs with the backend in the background. The app works the same in airplane mode, in a tunnel, and on a slow connection, because no screen waits for a network request. This guide builds a to-do app with that architecture in six steps, with [RxDB](https://rxdb.info/) as the local database on top of `expo-sqlite`.

The sync part of this guide uses the same server as the web guide on [how to build a local-first app with sync](https://rxdb.info/articles/how-to-build-local-first-app.html.md). The replication code was run on December 10, 2026 in a test with two clients against that server. The test ran in a browser, so the React Native specific lines (the storage setup and the network listener) were not part of it.

## What Is Different in React Native

The architecture is the same as on the web. Three details are specific to React Native:

- **Storage.** There is no IndexedDB. The local database stores its data in SQLite or in the file system of the app. Unlike [browser storage](https://rxdb.info/articles/browser-storage.html.md), this storage is not evicted by a quota.
- **Network events.** React Native does not ship `EventSource`, so the server-sent events stream of the web guide is not available without a polyfill. This guide asks the server for changes on an interval and when the connection comes back.
- **App lifecycle.** The operating system stops the app in the background. Writes have to be on disk when they return, and the sync has to continue from a checkpoint after the next start. RxDB stores the checkpoint in the local database.

## Build the App

### Install the Packages

This guide uses Expo. The `expo-sqlite` module is part of Expo Go, so you do not need a development build to follow it.

```bash
npx expo install expo-sqlite @react-native-community/netinfo
npm install rxdb rxjs
```

### Create the Local Database

Create the database in its own file. The schema has an `updatedAt` field, which the server uses to detect conflicts.

```ts
// database.ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLiteTrial,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

export async function getDatabase() {
    const db = await createRxDatabase({
        name: 'todoapp',
        storage: getRxStorageSQLiteTrial({
            sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(SQLite.openDatabaseAsync)
        }),
        multiInstance: false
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

    return db;
}
```

The trial storage is part of the open source RxDB core and is limited to `500` non-deleted documents and `500` operations per collection instance. For production, change the import to the [SQLite storage](https://rxdb.info/rx-storage-sqlite.html.md) or the [Expo Filesystem storage](https://rxdb.info/rx-storage-filesystem-expo.html.md) of [RxDB Premium ](/premium/). The rest of the code stays the same.

### Provide the Database to the App

Create the database once when the app starts and pass it to the components with the `RxDatabaseProvider` of the [React integration](https://rxdb.info/react.html.md).

```tsx
// App.tsx
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import type { RxDatabase } from 'rxdb';
import { RxDatabaseProvider } from 'rxdb/plugins/react';
import { getDatabase } from './database';
import { TodoList } from './TodoList';

export default function App() {
    const [database, setDatabase] = useState<RxDatabase>();

    useEffect(() => {
        getDatabase().then(setDatabase);
    }, []);

    if (!database) {
        return <Text>Loading...</Text>;
    }

    return (
        <RxDatabaseProvider database={database}>
            <TodoList />
        </RxDatabaseProvider>
    );
}
```

### Render the List from a Live Query

The list does not fetch from the server. It runs a query on the local database with `useLiveRxQuery`, and the component renders again each time the result changes. A write goes to the local database and shows up in the list at once, also without a connection.

```tsx
// TodoList.tsx
import React from 'react';
import { Button, FlatList, Text, View } from 'react-native';
import { useLiveRxQuery, useRxCollection } from 'rxdb/plugins/react';

export function TodoList() {
    const collection = useRxCollection('todos');
    const { results: todos } = useLiveRxQuery({
        collection: 'todos',
        query: { selector: { done: false } }
    });

    const addTodo = () => collection?.insert({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2),
        name: 'New todo',
        done: false,
        updatedAt: Date.now()
    });

    return (
        <View>
            <Button title="Add" onPress={addTodo} />
            <FlatList
                data={todos}
                keyExtractor={todo => todo.id}
                renderItem={({ item }) => (
                    <Text onPress={() => item.patch({
                        done: true,
                        updatedAt: Date.now()
                    })}>
                        {item.name}
                    </Text>
                )}
            />
        </View>
    );
}
```

This is an [optimistic UI](https://rxdb.info/articles/optimistic-ui.html.md) without extra code. There is no loading state for a write and no rollback logic in the component.

### Start the Sync

The server needs two endpoints: one that returns the documents that changed after a checkpoint, and one that accepts changed documents and returns the ones that had a conflict. The guide on [how to build a local-first app](https://rxdb.info/articles/how-to-build-local-first-app.html.md#add-the-sync-endpoints-to-your-server) has a complete server with both. On the client, start the replication after the database is created:

```ts
// replication.ts
import { replicateRxCollection } from 'rxdb/plugins/replication';
import NetInfo from '@react-native-community/netinfo';

const SERVER_URL = 'https://example.com';

export function startReplication(db) {
    const replicationState = replicateRxCollection({
        collection: db.todos,
        replicationIdentifier: 'todos-http',
        live: true,
        retryTime: 5000,
        push: {
            async handler(changeRows) {
                const response = await fetch(SERVER_URL + '/api/todos/push', {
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
                    SERVER_URL + '/api/todos/pull?seq=' + seq + '&limit=' + batchSize
                );
                return await response.json();
            }
        }
    });

    // Ask the server for new changes every 10 seconds.
    const interval = setInterval(() => replicationState.reSync(), 10000);

    // Sync at once when the device is online again.
    const unsubscribe = NetInfo.addEventListener(state => {
        if (state.isConnected) {
            replicationState.reSync();
        }
    });

    return async () => {
        clearInterval(interval);
        unsubscribe();
        await replicationState.cancel();
    };
}
```

Local writes are pushed as soon as they happen. When a push fails because the device is offline, the replication tries again after `retryTime`. The writes stay in the local database in the meantime, and they are also still there when the user closes the app before the connection is back.

`reSync()` tells the replication to pull again. With the interval, changes of other devices arrive after ten seconds at the latest. For changes that have to arrive faster, use a WebSocket and pass its events as `pull.stream$`, as shown in the [HTTP replication tutorial](https://rxdb.info/replication-http.html.md).

### Handle Conflicts

When two phones change the same to-do while one of them is offline, the server rejects the second push and returns its own state. By default RxDB then keeps the state of the server. For another rule, set a [custom conflict handler](https://rxdb.info/transactions-conflicts-revisions.html.md#custom-conflict-handler) on the collection, for example one that merges the `done` flag of one side with the `name` of the other.

## Test It on a Device

1. **Airplane mode.** Turn it on, add a to-do, and mark another one as done. The list has to update at once.
2. **Kill the app while offline.** Close it from the app switcher and open it again. The to-do has to be there.
3. **Reconnect.** Turn airplane mode off. The to-do has to show up on a second device within a few seconds.
4. **Conflict.** Change the same to-do on two devices while one is offline. After the reconnect, both have to show the same state.
5. **Fresh install.** Install the app on a new device. It has to pull the full state from the server.

## What to Add for Production

- **A production storage.** The trial storage is limited to `500` documents and `500` operations per collection instance and runs queries in memory.
- **Authentication.** Send the token of the user in the `headers` of both `fetch()` calls and check it on the server. Store the token in [secure storage](https://rxdb.info/articles/react-native-storage.html.md#secure-storage-for-tokens), not in the database.
- **Partial sync.** Pull only the documents of the current user or team, as described in [partial sync](https://rxdb.info/partial-sync.html.md).
- **Schema migration.** Each installed app migrates its own data after an update with the [migration plugin](https://rxdb.info/migration-schema.html.md). Old app versions stay in use for months, so the server has to accept them for a while.
- **Encryption.** Encrypt sensitive fields on the device with the [encryption plugin](https://rxdb.info/encryption.html.md), as shown in the [React Native encryption](https://rxdb.info/articles/react-native-encryption.html.md) guide.

When your backend is Supabase, Firestore, MongoDB, or a GraphQL server, you do not have to write the handlers. There are replication plugins for [Supabase](https://rxdb.info/replication-supabase.html.md), [Firestore](https://rxdb.info/replication-firestore.html.md), [MongoDB](https://rxdb.info/replication-mongodb.html.md), and [GraphQL](https://rxdb.info/replication-graphql.html.md).

## FAQ

Store the data in a local database on the device and render the screens from it instead of from API responses. Then add a sync that pushes local writes to the server and pulls the changes of other devices when a connection is available. With **[RxDB](https://rxdb.info/)** the local database, the live queries, and the sync protocol are one library.

One that stores data on the device and has a sync. SQLite alone stores the data but does not sync. RxDB runs on top of SQLite and adds observable queries and replication with any backend. The [React Native database](https://rxdb.info/react-native-database.html.md) guide compares the options.

Yes. The setup of this guide uses `expo-sqlite` and NetInfo, which are both part of Expo Go.

They stay in the local database on the disk. When the app is opened again and the replication starts, it continues from its stored checkpoint and pushes the writes that the server does not have yet.

Not for a working offline-first app. The sync runs while the app is open, and it catches up after each start. A background task can shorten the time until other devices see a change, but the operating system decides when such a task runs.

## Follow Up

- The web version of this guide: [How to Build a Local-First App with Sync](https://rxdb.info/articles/how-to-build-local-first-app.html.md).
- All storage options: [React Native Storage](https://rxdb.info/articles/react-native-storage.html.md).
- The database comparison: [React Native Database](https://rxdb.info/react-native-database.html.md) and [Expo Database](https://rxdb.info/articles/expo-database.html.md).
- The protocol in detail: [HTTP replication](https://rxdb.info/replication-http.html.md).
