/**
 * Code snippets shown on the SEM templates.
 * They use the shared `todos` example schema of the docs.
 */

export const SNIPPET_CREATE = `import { createRxDatabase } from 'rxdb/plugins/core';
import {
    getRxStorageLocalstorage
} from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageLocalstorage()
});

await myDatabase.addCollections({
    todos: { schema: todoSchema }
});`;

export const SNIPPET_QUERY = `// Reactive query: emits a new result
// whenever a matching document changes.
myDatabase.todos.find({
    selector: { done: false },
    sort: [{ priority: 'desc' }]
}).$.subscribe(todos => {
    renderList(todos);
});

await myDatabase.todos.insert({
    id: 'todo1',
    name: 'Learn RxDB',
    done: false
});`;

export const SNIPPET_SYNC = `import {
    replicateRxCollection
} from 'rxdb/plugins/replication';

// Sync with your own backend over HTTP.
const replicationState = replicateRxCollection({
    collection: myDatabase.todos,
    replicationIdentifier: 'todos-sync',
    live: true,
    pull: { handler: pullFromServer },
    push: { handler: pushToServer }
});`;

export const SNIPPET_FIRESTORE_BEFORE = `import { getFirestore, collection,
    query, where, onSnapshot } from 'firebase/firestore';

const db = getFirestore(app);
const q = query(
    collection(db, 'todos'),
    where('done', '==', false)
);
// Every matching document is a billed read.
onSnapshot(q, snapshot => {
    renderList(snapshot.docs.map(d => d.data()));
});`;

export const SNIPPET_FIRESTORE_AFTER = `import {
    replicateFirestore
} from 'rxdb/plugins/replication-firestore';

// Keep Firestore as the backend while the client
// reads from the local RxDB database.
replicateFirestore({
    replicationIdentifier: 'todos-firestore',
    collection: myDatabase.todos,
    firestore: {
        projectId,
        database,
        collection: todosRef
    },
    pull: {},
    push: {},
    live: true
});

myDatabase.todos.find({ selector: { done: false } })
    .$.subscribe(todos => renderList(todos));`;

export const SNIPPET_REACT_NATIVE = `import { createRxDatabase } from 'rxdb/plugins/core';
import {
    getRxStorageSQLiteTrial,
    getSQLiteBasicsExpoSQLiteAsync
} from 'rxdb/plugins/storage-sqlite';
import * as SQLite from 'expo-sqlite';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageSQLiteTrial({
        sqliteBasics: getSQLiteBasicsExpoSQLiteAsync(
            SQLite.openDatabaseAsync
        )
    })
});`;

export const SNIPPET_REACT_HOOK = `import { useLiveRxQuery } from 'rxdb/plugins/react';

function TodoList() {
    // Re-renders when a todo changes,
    // also when the change came from the server.
    const { results } = useLiveRxQuery({
        collection: 'todos',
        query: { selector: { done: false } }
    });
    return results.map(t => <Todo key={t.id} todo={t} />);
}`;
