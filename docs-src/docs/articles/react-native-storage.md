---
title: React Native Storage - How to Store Data in React Native
slug: react-native-storage.html
description: How to store data in a React Native app. Compare SecureStore, AsyncStorage, MMKV, SQLite and RxDB with code samples, documented limits, and a rule for which one to use.
image: /headers/react-native-storage.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';

# React Native Storage - How to Store Data in React Native

To store data in a React Native app, you pick a storage library, because React Native does not ship one. Small secrets go into the keychain of the device, settings go into a key-value store like AsyncStorage or MMKV, relational data goes into SQLite, and data that has to be queried, observed, and synced goes into a database like [RxDB](https://rxdb.info/). This page shows each option with a code sample and its documented limits. The statements about the libraries were checked against their documentation on December 10, 2026.

<RxdbLogo alt="React Native Storage" />

## React Native Storage Options

| Storage | Type | API | Encrypted | Queries | Use it for |
|:--- |:--- |:--- |:--- |:--- |:--- |
| **Expo SecureStore, Keychain** | Key-value | Async | ✅ By the operating system | ❌ | Tokens and other small secrets |
| **AsyncStorage** | Key-value | Async | ❌ | ❌ | Settings and flags |
| **MMKV** | Key-value | Sync | ⚠️ Optional | ❌ | Settings that are read often |
| **SQLite** | Relational | Async | ⚠️ With SQLCipher | ✅ SQL | Relational data on one device |
| **RxDB** | JSON documents | Async, observable | ⚠️ Per field, with a [plugin](../encryption.md) | ✅ [Mango queries](../rx-query.md) | App data that is observed and synced |

## Secure Storage for Tokens

A login token or an API key belongs into the secure storage of the operating system. In an Expo app this is [`expo-secure-store`](https://docs.expo.dev/versions/latest/sdk/securestore/). On Android the "values are stored in `SharedPreferences`, encrypted with Android's Keystore system", and on iOS they are stored "using the keychain services".

```ts
import * as SecureStore from 'expo-secure-store';

await SecureStore.setItemAsync('session-token', token);
const storedToken = await SecureStore.getItemAsync('session-token');
```

It is made for small values. The Expo docs warn that "large payloads can be rejected by the underlying platform" and that some iOS releases "refused values above roughly 2048 bytes". Do not store app data in it.

## AsyncStorage

[AsyncStorage](https://react-native-async-storage.github.io/async-storage/) is the storage that most React Native tutorials start with. It stores strings under string keys, so objects have to be serialized to JSON.

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';

await AsyncStorage.setItem('settings', JSON.stringify({ theme: 'dark' }));

const raw = await AsyncStorage.getItem('settings');
const settings = raw ? JSON.parse(raw) : { theme: 'light' };
```

Its limits:

- It is not encrypted.
- It has no queries and no indexes. To find one item in a list, you load and parse the whole list.
- On Android its "total storage size is capped at 6 MB by default" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)).
- A component is not told when a value changes. You load the value into the state by hand.

## MMKV

[react-native-mmkv](https://github.com/mrousavy/react-native-mmkv) is a key-value store on top of the MMKV library of WeChat. Its calls are synchronous, and it comes with React hooks that update a component when a key changes. Its README claims that it is "~30x faster than AsyncStorage".

```ts
import { createMMKV, useMMKVString } from 'react-native-mmkv';

export const storage = createMMKV();

storage.set('theme', 'dark');
const theme = storage.getString('theme');

// in a component
const [username, setUsername] = useMMKVString('user.name');
```

This is the API of version 4, which is a Nitro Module. MMKV has its own native code, so in an Expo project it needs a development build and does not run in Expo Go. Like AsyncStorage it has no queries: it is a place for settings, not for lists of documents.

## SQLite

When the data has relations and has to be filtered and sorted, use SQLite. In an Expo app the standard module is [`expo-sqlite`](https://docs.expo.dev/versions/latest/sdk/sqlite/). Bare React Native projects often use `op-sqlite` or `react-native-nitro-sqlite`.

```ts
import * as SQLite from 'expo-sqlite';

const db = await SQLite.openDatabaseAsync('app.db');

await db.execAsync(
    'CREATE TABLE IF NOT EXISTS todos (id TEXT PRIMARY KEY, name TEXT, done INTEGER)'
);
await db.runAsync(
    'INSERT INTO todos (id, name, done) VALUES (?, ?, ?)',
    ['todo-1', 'Buy milk', 0]
);
const openTodos = await db.getAllAsync('SELECT * FROM todos WHERE done = ?', [0]);
```

SQLite gives you queries, indexes, and transactions. What it does not give you:

- **No sync.** The data stays on the device until you build a sync yourself.
- **No UI updates.** A query runs once. After a write, your code has to run the query again and set the state.
- **Migrations by hand.** Each schema change is a SQL script that has to run on each installed app.

## RxDB: Storage with Queries, Live Updates, and Sync

[RxDB](https://rxdb.info/) is a [local database](./local-database.md) for JavaScript apps. In React Native it stores JSON documents in SQLite or in the file system and adds the parts that the options above leave to you: a schema, [observable queries](../rx-query.md), and a [replication](../replication.md) with your backend.

```ts
import { createRxDatabase } from 'rxdb';
import {
    getRxStorageSQLiteTrial,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const db = await createRxDatabase({
    name: 'mydatabase',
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
                done: { type: 'boolean' }
            },
            required: ['id', 'name', 'done']
        }
    }
});

await db.todos.insert({ id: 'todo-1', name: 'Buy milk', done: false });
```

A component reads the data with a hook and renders again when the result of the query changes. It does not matter if the change comes from this component, from another screen, or from the sync.

```tsx
import { FlatList, Text } from 'react-native';
import { useLiveRxQuery } from 'rxdb/plugins/react';

function TodoList() {
    const { results: todos } = useLiveRxQuery({
        collection: 'todos',
        query: { selector: { done: false } }
    });

    return (
        <FlatList
            data={todos}
            keyExtractor={todo => todo.id}
            renderItem={({ item }) => <Text>{item.name}</Text>}
        />
    );
}
```

The trial storage in this sample is part of the open source RxDB core. It is limited to `500` non-deleted documents and `500` operations per collection instance and is made for evaluation. Production apps use the [SQLite storage](../rx-storage-sqlite.md) or the [Expo Filesystem storage](../rx-storage-filesystem-expo.md) from [RxDB Premium <PremiumIcon />](/premium/). The [React Native database](../react-native-database.md) page has the setup for both, and the guide on [how to build an offline-first React Native app](./offline-first-react-native-app.md) adds the sync.

## Which Storage to Use

- **A token or a password**: SecureStore or the keychain.
- **Settings, flags, the last opened tab**: AsyncStorage, or MMKV when the value is read during rendering.
- **Relational data that stays on one device**: SQLite.
- **Lists of documents that are shown in the UI and synced with a backend**: RxDB.
- **Files like images and PDFs**: the file system, with the path stored in one of the options above.

Many apps combine them: the token in SecureStore, the settings in MMKV, and the app data in a database.

## When RxDB Is Not the Right Choice

- **You only store settings.** A key-value store is enough.
- **You want to write SQL with joins.** Use SQLite directly.
- **You need a fully free production storage.** The free trial storage is limited to `500` documents and `500` operations per collection instance.

## FAQ

<Faq>
<FaqItem question="How do I store data in React Native?">

Install a storage library, because React Native has none built in. Use SecureStore or the keychain for secrets, AsyncStorage or MMKV for settings, SQLite for relational data, and a database like **[RxDB](https://rxdb.info/)** for app data that has to be queried, shown live in the UI, and synced with a backend.

</FaqItem>
<FaqItem question="What is the best storage for React Native?">

There is no single best one. For key-value data MMKV is fast and synchronous, and AsyncStorage runs in Expo Go without a development build. For structured data SQLite is the standard engine. When the data also has to sync and the UI has to update from live queries, RxDB on top of SQLite covers that.

</FaqItem>
<FaqItem question="Is AsyncStorage secure?">

No. AsyncStorage is not encrypted. Do not store tokens or passwords in it. Use `expo-secure-store` or the keychain for secrets.

</FaqItem>
<FaqItem question="How much data can AsyncStorage store?">

On Android its "total storage size is capped at 6 MB by default" ([known limits](https://react-native-async-storage.github.io/2.0/advanced/Limits/)). It is made for small values like settings.

</FaqItem>
<FaqItem question="Can I use localStorage in React Native?">

No. React Native does not run in a browser, so `localStorage` and IndexedDB do not exist. AsyncStorage is the closest replacement for `localStorage`. The [browser storage](./browser-storage.md) page covers the web side.

</FaqItem>
<FaqItem question="Does data in React Native storage survive an app update?">

Yes. AsyncStorage, MMKV, and SQLite store their data in the data directory of the app, which is kept on an update and removed when the app is uninstalled. On iOS, values in the keychain can stay after an uninstall, which the [Expo docs](https://docs.expo.dev/versions/latest/sdk/securestore/) describe as not guaranteed.

</FaqItem>
</Faq>

## Follow Up

- Compare the databases in the [React Native database](../react-native-database.md) guide.
- Expo projects: see the [Expo database](./expo-database.md) guide.
- Add sync with the guide on [how to build an offline-first React Native app](./offline-first-react-native-app.md).
- Encrypt fields with the [React Native encryption](./react-native-encryption.md) guide.
