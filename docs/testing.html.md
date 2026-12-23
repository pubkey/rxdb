# Testing

> Strategies and patterns for testing RxDB applications, including using the memory RxStorage, resource management with the using keyword, and test helpers.

Writing tests for your RxDB application is crucial to ensure reliability. Because RxDB runs in many different environments (Browser, [Node.js](https://rxdb.info/nodejs-database.html.md), [React Native](https://rxdb.info/react-native-database.html.md), [Electron](https://rxdb.info/electron-database.html.md), ...), testing strategies might vary. However, there are some common patterns that make testing easier and faster.

## Use the `memory` RxStorage

For unit tests, you should generally use the [`memory` RxStorage](https://rxdb.info/rx-storage-memory.html.md). It keeps data only in memory, which has several advantages:
- **Speed**: It is much faster than writing to disc.
- **Isolation**: Each test run starts with a clean state; you don't have to delete database files between tests.

```ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

const db = await createRxDatabase({
    name: 'test-db',
    storage: getRxStorageMemory()
});
```

## The `using` Keyword

RxDB supports the [Explicit Resource Management](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-2.html#using-declarations-and-explicit-resource-management) `using` keyword (available in TypeScript 5.2+). This automatically closes the database when the variable goes out of scope, which is perfect for tests.

Instead of manually calling `await db.close()`, you can do:

```ts
describe('my test suite', () => {
    it('should insert a document', async () => {
        // Did you know? 
        // using 'using' ensures db.close() is called automatically 
        // at the end of the test function.
        await using db = await createRxDatabase({
            name: 'test-db',
            storage: getRxStorageMemory()
        });
        
        await db.addCollections({ ... });
        // ... run your tests
    });
});
```

## Cleanup

When running many tests, it is important to ensure that all databases are cleaned up after your tests run. Having non-closed `RxDatabase` instances after some tests can significantly decrease performance because background tasks and event listeners are still active.

A good practice is to verify that no database instances or connections are left open. You can check internal RxDB states to ensure everything is closed.

```ts
import { dbCount } from 'rxdb/plugins/core';
import assert from 'assert';

describe('cleanup', () => {
    it('ensure every db is cleaned up', () => {
        assert.strictEqual(dbCount(), 0);
    });
});
```

## Multi-Tab Simulation

To test multi-tab behavior (like [Leader Election](https://rxdb.info/leader-election.html.md) or [Replication](https://rxdb.info/replication.html.md)) within a single Node.js process or test runner, you can create multiple [`RxDatabase`](https://rxdb.info/rx-database.html.md) instances with the **same name** and storage. RxDB will treat them as if they were running in different tabs or processes. Notice that for this, [ignoreDuplicate](https://rxdb.info/rx-database.html.md#ignoreduplicate) must be set to `true` because otherwise it will not allow to create multiple databases with the same name in a single JavaScript process.

```ts
import { createRxDatabase } from 'rxdb';
import { getRxStorageMemory } from 'rxdb/plugins/storage-memory';

// Simulate Tab 1
const db1 = await createRxDatabase({
    name: 'test-db', // same name
    storage: getRxStorageMemory(),
    ignoreDuplicate: true // must be set to true
});
await db1.addCollections({ ... });

// Simulate Tab 2
const db2 = await createRxDatabase({
    name: 'test-db', // same name
    storage: getRxStorageMemory(),
    ignoreDuplicate: true // must be set to true
});
await db2.addCollections({ ... });

// insert at "tab one"
await db1.todos.insert({ id: "foobar"});

// read at "tab two"
const doc = await db2.todos.findOne("foobar").exec(true);
assert.ok(doc);
```

This works because the `memory` storage (and others) are shared within the same JavaScript process.

## Testing a Replication Endpoint

When your app syncs with a custom backend, the backend has to be tested too. The [replication endpoint tester](https://rxdb.info/replication-endpoint-tester.html.md) runs a suite of checks against your push and pull handlers and reports each case where the endpoint does not follow the [replication protocol](https://rxdb.info/replication.html.md).

```ts
import { testReplicationEndpoint } from 'rxdb/plugins/replication-endpoint-tester';

const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    schema: todoSchema,
    createDocument: () => ({
        id: crypto.randomUUID(),
        name: 'Learn RxDB',
        done: false,
        priority: 1
    }),
    modifyDocument: doc => ({ ...doc, priority: doc.priority + 1 }),
    pull: { handler: myPullHandler },
    push: { handler: myPushHandler }
});
assert.ok(report.ok);
```
