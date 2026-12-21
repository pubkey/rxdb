---
title: Replication Endpoint Tester - Verify a Custom Sync Backend
slug: replication-endpoint-tester.html
description: Learn how to test the push handler, pull handler and pull stream of a custom RxDB replication endpoint and get a fix recommendation for each failed check.
image: /headers/replication-endpoint-tester.jpg
---

import {Steps} from '@site/src/components/steps';
import {BetaBlock} from '@site/src/components/beta-block';

# Replication Endpoint Tester

With the `replication-endpoint-tester` plugin you can verify that a custom backend implements the [RxDB replication protocol](./replication.md) correctly. You give it the same `pull.handler`, `push.handler` and `pull.stream$` that you pass to [replicateRxCollection()](./replicate-rx-collection.md). The **replication endpoint tester** then calls these handlers with a suite of edge cases, reports each case where the endpoint behaves wrong and recommends how to fix it.

<BetaBlock since="17.8.0" />

Bugs in a replication endpoint are hard to find by hand because most of them only show up under specific conditions, like two clients that write at the same time or two documents with the same `updatedAt` value. The tester triggers these conditions on purpose.

```ts
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString
} from 'rxdb/plugins/replication-endpoint-tester';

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

console.log(replicationEndpointTestReportToString(report));
```

`todoSchema` is the [schema](./rx-schema.md) of the collection that you replicate, `TodoDocType` is its document type and `CheckpointType` is the type of your [checkpoint](./replication.md#checkpoint-iteration).

The tester does not need an [RxDatabase](./rx-database.md). It only calls the handlers, so you can run it in a unit test, in a Node.js script or in the browser.

:::warning Run it against a test backend
The tester writes documents to the endpoint. After each check, the documents that the check has written are flagged as deleted, so that the checks do not affect each other. They stay on the server because the replication protocol never removes documents. When a delete is rejected, the check fails. Do not run the tester against a production database.
:::

## Usage

<Steps>

### Reuse the handlers of your replication

Put the handlers into variables so that the tester and the replication use the same code. The examples use the handlers from the [HTTP replication tutorial](./replication-http.md).

```ts
const pullHandler = async (checkpoint, batchSize) => {
    const updatedAt = checkpoint ? checkpoint.updatedAt : 0;
    const id = checkpoint ? checkpoint.id : '';
    const response = await fetch(
        `https://localhost/pull?updatedAt=${updatedAt}&id=${id}&limit=${batchSize}`
    );
    const data = await response.json();
    return {
        documents: data.documents,
        checkpoint: data.checkpoint
    };
};

const pushHandler = async (changeRows) => {
    const response = await fetch('https://localhost/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changeRows)
    });
    return await response.json();
};
```

### Describe the test documents

The tester has to write documents that are valid on your server. `createDocument` returns a new document, and each call must return a new unique primary key in the format that your server accepts, like a UUID. `modifyDocument` returns a changed version of a document. Each call must return a state that is different from its input.

Only the checks for primary keys with special characters and for too long primary keys replace the primary key of a `createDocument` result with their own value. They leave out primary keys that the `pattern` or the `maxLength` of the primary key in the schema does not allow. When your server only accepts a specific format like UUIDs, add that `pattern` to the schema.

```ts
type TodoDocType = {
    id: string;
    name: string;
    done: boolean;
    priority: number;
};
type CheckpointType = {
    id: string;
    updatedAt: number;
};

const createDocument = (): TodoDocType => ({
    id: crypto.randomUUID(),
    name: 'Learn RxDB',
    done: false,
    priority: 1
});
const modifyDocument = (doc: TodoDocType): TodoDocType => ({
    ...doc,
    priority: doc.priority + 1
});
```

### Run the tester

```ts
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString
} from 'rxdb/plugins/replication-endpoint-tester';

const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    schema: todoSchema,
    createDocument,
    modifyDocument,
    pull: {
        handler: pullHandler,
        stream$: myPullStream$ // (optional)
    },
    push: {
        handler: pushHandler
    }
});
```

The document type and the checkpoint type must be given as generics. TypeScript then ensures that `createDocument`, `modifyDocument` and the handlers all work with the documents and the checkpoints of your replication. `schema` is the [RxJsonSchema](./rx-schema.md) of the collection that you replicate. The tester reads the primary key from it and validates all documents against it with the [ajv validator](./schema-validation.md): the documents of `createDocument` and `modifyDocument`, the pulled documents, the documents of the pull stream and the conflicts that the push handler returns.

### Read the report

`report.ok` is `true` when no check has failed. Each entry of `report.results` has a `status`, and for each problem a `message` that describes what the endpoint did and a `recommendation` that describes the fix.

```ts
console.log(replicationEndpointTestReportToString(report));

// > PASSED  push-update: An update with the correct assumedMasterState is written
// > FAILED  push-conflict-update: An update with an outdated
// >         assumedMasterState returns the server state as conflict
// >     Problem: The push handler accepted a write with the outdated
// >         assumedMasterState {...} although the server state is {...}.
// >         The server state was overwritten and the change of another
// >         client is lost.
// >     Fix: Before writing a row, read the current server state of the
// >         document and compare it with row.assumedMasterState. When they
// >         are different, do NOT write and put the current server state
// >         into the returned array.
// >
// > 44 passed, 1 failed, 16 skipped
```

In a unit test you can assert on the report:

```ts
import assert from 'assert';

it('endpoint must follow the replication protocol', async () => {
    const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
        /* ... */
    });
    assert.ok(report.ok, replicationEndpointTestReportToString(report));
});
```

</Steps>

## The Report

```ts
type ReplicationEndpointTestReport = {
    // true when no check has failed
    ok: boolean;
    results: {
        // stable identifier of the check like 'push-conflict-update'
        id: string;
        title: string;
        status: 'passed' | 'failed' | 'skipped';
        // what the endpoint did wrong
        message?: string;
        // how the endpoint can be fixed
        recommendation?: string;
    }[];
    // number of results per status
    counts: { passed: number; failed: number; skipped: number; };
};
```

- **passed**: The endpoint behaves as the replication protocol requires.
- **failed**: The endpoint breaks the replication protocol. Clients can lose writes, miss documents, or store different data than the server.
- **skipped**: The check needs a handler or an option that was not given, or it is listed in `skipChecks`, or the schema has nothing that the check can test, like a primary key without `maxLength`. Without `pull.stream$` the stream checks are skipped, and without `attachments: true` the attachment checks are skipped. A push-only endpoint skips the checks that need the pull handler, see [Pull-Only and Push-Only Endpoints](#pull-only-and-push-only-endpoints).

## Checks

### Schema and Security

| Check | What the endpoint has to do |
| --- | --- |
| `test-documents-match-schema` | Nothing. This check ensures that `createDocument` and `modifyDocument` return documents that match the schema, so that the other checks push valid data. |
| `push-reject-unknown-field` | Reject a pushed document that has a top-level field which is not defined in the schema. The push handler can throw or return a conflict. The check fails when the document is written. |
| `push-reject-wrong-type` | Reject a pushed document where a field has a different type than in the schema, for example the number `12345` in a `string` field. The tester takes the first top-level field with a single type and skips the check when the schema has no such field. |
| `push-reject-long-primary-key` | Reject a pushed document with a primary key that is longer than the `maxLength` of the schema. |
| `push-overwrites-server-fields` | Overwrite the `serverFields` with server values when the client sends them. The check runs when `serverFields` is set. |
| `documents-match-schema` | Return documents that match the schema from the pull handler, the pull stream and in the conflicts of the push handler. RxDB stores pulled documents in the local database, which rejects documents that do not match the schema. |

`push-reject-unknown-field` pushes a document with a random field name like `rxdbEndpointTest4kd9xmqa`. When the server stores it, a single client with a wrong or outdated schema can write data that all other clients fail to store. The fix is a schema validation on the server, for example with [ajv](https://ajv.js.org/) and `additionalProperties: false`, a [`$jsonSchema` validator](https://www.mongodb.com/docs/manual/core/schema-validation/) in MongoDB, a `validate_doc_update` function in CouchDB or [security rules](https://firebase.google.com/docs/firestore/security/get-started) in Firestore.

A field with the wrong type is also how NoSQL operator injection works: a value like `{ "$ne": null }` in a `string` field turns into a query operator when the server puts it into a MongoDB query. A primary key that is longer than the `maxLength` is stored by the server, but each client fails to store it on the next pull.

The `push-overwrites-server-fields` check pushes a document where each field of `serverFields` has a value in the future, like `9999-12-31T23:59:59.999Z`. When the server stores that value as `updatedAt`, the document is sorted after all documents that are written later, so the checkpoints of the other clients jump over these documents.

The `documents-match-schema` check runs after all other checks and reports the documents that did not match the schema during these checks. A wrong field then does not make each other check fail.

### Pull handler

| Check | What the endpoint has to do |
| --- | --- |
| `pull-response-format` | Return `{ documents, checkpoint }` where each document has a string primary key and a boolean deleted field. |
| `pull-iteration-ends` | Move the checkpoint forward with each full batch, so that pulling reaches the end of the data. RxDB stops pulling at the first batch that is not full, so a server may send documents again together with the same checkpoint in such a batch, for example when it holds back the checkpoint for recent writes. |
| `pull-deterministic` | Return the same documents in the same order when called twice with the same checkpoint. |
| `pull-no-skipped-documents` | Return all documents that were written at the same time, also when they are pulled with a small `batchSize`. This fails when the [checkpoint](./replication.md#checkpoint-iteration) only contains `updatedAt` and no unique field. |
| `pull-writes-during-iteration` | Return documents that are written or updated between two pulls. This fails when the checkpoint is an offset or a page number. |
| `pull-json-serializable` | Return checkpoints and documents that are plain JSON data without values like `Date` objects. |
| `pull-special-character-ids` | Handle primary keys with characters like `&`, `?`, `/`, quotes and emojis, also when they are part of the checkpoint. This fails when the checkpoint is sent in a URL without `encodeURIComponent()`. Primary keys that the `pattern` or the `maxLength` of the primary key in the schema does not allow are not tested. |
| `pull-batch-size` | Return full batches when pulling with a `batchSize` of 2, and fewer documents only when there are no more documents. Returning more documents than the `batchSize` is allowed. |
| `pull-batch-size-large` | Return full batches with the `pull.batchSize` of your replication. This fails when the server has its own page limit that is smaller than the `batchSize` of the client. |
| `pull-full-batches-with-updates-and-deletes` | Return full batches and the latest state of each document when documents were updated and deleted. This fails when the server filters out deleted or outdated rows after it has applied the limit. |
| `pull-returns-pushed-state` | Return a document with the same field values that were pushed. Additional fields are checked against the schema by `documents-match-schema`. |

### Push handler

| Check | What the endpoint has to do |
| --- | --- |
| `push-response-format` | Return an array that is empty when there is no conflict. |
| `push-insert` | Return an inserted document from the pull handler. |
| `push-update` | Write an update when the `assumedMasterState` is equal to the server state. |
| `push-update-assumed-from-pull` | Accept a write that uses a pulled document as `assumedMasterState`. This fails when the pull handler returns server-only fields that the conflict detection does not expect. |
| `push-update-key-order` | Detect conflicts independent of the order of the object keys. |
| `push-update-removes-field` | Remove a field from the stored document when the pushed update does not contain it. This fails when the server merges the update into the stored document instead of replacing it. |
| `push-update-unknown-document` | Write a document that has an `assumedMasterState` but does not exist on the server. RxDB pushes this when the server data was reset. |
| `push-conflict-update` | Reject an update with an outdated `assumedMasterState`, return the server state and keep it unchanged. |
| `push-conflict-insert` | Reject a row without `assumedMasterState` when the document already exists. |
| `push-conflict-delete` | Reject a delete with an outdated `assumedMasterState`. |
| `push-conflict-deleted` | Reject a write with an outdated `assumedMasterState` when the document is deleted on the server, and return the deleted state. |
| `push-conflict-deleted-insert` | Reject a row without `assumedMasterState` when the document is deleted on the server, and return the deleted state. |
| `push-update-after-conflict` | Accept a write that uses a returned conflict document as `assumedMasterState`, so that the client can resolve the conflict. |
| `push-multiple-conflicts` | Return the server state of each conflicting row of a push. |
| `push-insert-deleted` | Accept a deleted document without `assumedMasterState`. RxDB pushes this when a document was inserted and deleted before the first push. |
| `push-mixed-batch` | Write the rows without a conflict and return only the conflicts. |
| `push-delete` | Keep deleted documents and return them from the pull handler with the deleted flag. |
| `push-insert-after-delete` | Accept a write on a deleted document. |
| `push-many-documents` | Write all rows of a push with 50 documents. |
| `push-retry` | Not throw when the same insert, update or delete is pushed a second time. RxDB does this when the response of the first request got lost. |
| `push-special-character-ids-update` | Update, delete and detect conflicts on documents with primary keys like `a&b`, `a#b` and `a%20b`. This fails when the primary key is sent in a URL without `encodeURIComponent()`. |
| `push-concurrent-update` | Accept exactly one of two updates that arrive at the same time with the same `assumedMasterState`. |
| `push-concurrent-insert` | Accept exactly one of two inserts of the same primary key that arrive at the same time. |

The two `push-concurrent-*` checks detect a conflict detection that is not atomic. When the server reads the current state, compares it and then writes in separate steps, two requests can both pass the comparison and one write is lost. A race condition does not show on each request, so each of these checks runs 4 times and fails as soon as one run has the wrong result. The fix is a transaction with a row lock or a conditional write. [Read more about conflict handling](./transactions-conflicts-revisions.md).

### Pull stream

| Check | What the endpoint has to do |
| --- | --- |
| `stream-emits-writes` | Emit `{ documents, checkpoint }` or `'RESYNC'` after a document was written. |
| `stream-emits-updates` | Emit updated documents with their new state. |
| `stream-emits-deletes` | Emit deleted documents with the deleted flag. |
| `stream-checkpoint` | Emit a checkpoint that the pull handler accepts and continues from. |
| `stream-documents-match-pull` | Emit documents in the same format as the pull handler. |
| `stream-no-rejected-writes` | Not emit the state of a pushed row that was rejected as a conflict. |

### Attachments

The attachment checks run when you set `attachments: true`. Use this when your collection has [attachments](./rx-attachment.md) and your endpoint replicates them. The tester then sends documents in the same format as the [attachment replication](./replicate-rx-collection.md#attachment-replication) of RxDB: Each pushed document has an `_attachments` object, and only the attachments that have been added or changed contain the `data` as a `Blob`. Pulled documents must contain the `data` of all attachments.

```ts
const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    attachments: true,
    /* ... */
});
```

| Check | What the endpoint has to do |
| --- | --- |
| `attachment-insert` | Store a pushed attachment and return it from the pull handler with the same `digest`, `length`, `type` and with its `data` as a `Blob`. |
| `attachment-multiple` | Store multiple attachments of one document, each with its own type, also when the attachment id contains a slash or a space. |
| `attachment-binary` | Return binary data without changed bytes. This fails when the data is converted to a UTF-8 string. |
| `attachment-empty` | Store an attachment with zero bytes. |
| `attachment-large` | Store an attachment with 1 MB of data. A failure mostly comes from a body size limit of the server. |
| `attachment-keep-on-update` | Keep the data of an attachment that is pushed without `data` because it has not changed. |
| `attachment-add` | Add an attachment to a document that already has one. |
| `attachment-replace` | Replace the data of an attachment and keep the other attachments. |
| `attachment-remove` | Remove an attachment that is missing in the pushed `_attachments`. |
| `attachment-after-delete` | Not return the old attachments when a deleted document is written again. |
| `attachment-shared-data` | Keep the attachment data of a document when another document with the same attachment content is deleted. |
| `attachment-same-id` | Store attachments with the same id and different data on two documents. |
| `attachment-conflict-added` | Report a conflict when the server state has an attachment that the `assumedMasterState` does not have. |
| `attachment-conflict` | Report a conflict when only the `digest` of an attachment differs from the `assumedMasterState`, and return the server state with its attachment data. |
| `attachment-stream` | Emit documents with their attachment data on `pull.stream$`. |

## Options

```ts
const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    /**
     * The RxJsonSchema of the replicated collection.
     * The tester reads the primary key from it and validates
     * all pushed and pulled documents against it.
     */
    schema: todoSchema,
    /**
     * Returns a new valid document with a new unique primary key.
     */
    createDocument: () => ({
        id: crypto.randomUUID(),
        name: 'Learn RxDB',
        done: false,
        priority: 1
    }),
    /**
     * Returns a changed version of the document.
     */
    modifyDocument: doc => ({ ...doc, priority: doc.priority + 1 }),
    /**
     * (optional) Same as in replicateRxCollection().
     * pull.batchSize is the batch size that the tester uses
     * when it reads the server state. The pull handler is never
     * called with a larger batchSize, so set it when your server
     * only accepts batch sizes up to a limit. [default=100]
     */
    pull: {
        handler: pullHandler,
        stream$: myPullStream$,
        batchSize: 100,
        // (optional) the pull.modifier of your replication
        modifier: doc => doc
    },
    /**
     * Same as in replicateRxCollection(). The push handler is required,
     * because the checks write their test documents with it.
     */
    push: {
        handler: pushHandler,
        // (optional) the push.modifier of your replication
        modifier: doc => doc
    },
    /**
     * (optional) Fields that the server sets by itself. They are ignored
     * when a pushed document is compared with the server state. [default=[]]
     */
    serverFields: ['updatedAt'],
    /**
     * (optional) Run the attachment checks. [default=false]
     */
    attachments: false,
    /**
     * (optional) Creates the digest of the attachment data. Must be equal
     * to the hashFunction of your RxDatabase. [default=sha256]
     */
    hashFunction: myHashFunction,
    /**
     * (optional) Must be equal to the deletedField of your replication.
     * [default='_deleted']
     */
    deletedField: '_deleted',
    /**
     * (optional) Milliseconds to wait after each push before the state is pulled.
     * Use this for eventually consistent backends. [default=0]
     */
    waitAfterPush: 0,
    /**
     * (optional) Milliseconds to wait for an event on pull.stream$. [default=3000]
     */
    streamTimeout: 3000,
    /**
     * (optional) The tester subscribes to pull.stream$ once for the whole run.
     * Milliseconds to wait after that subscription before the first write,
     * so that the stream can connect. [default=200]
     */
    streamWarmup: 200,
    /**
     * (optional) Ids of checks that are not run. Use this when the endpoint
     * cannot fulfill a check by design. The tester throws the error RET2
     * when an id is not the id of a check. [default=[]]
     */
    skipChecks: ['push-conflict-deleted-insert']
});
```

## Pull-Only and Push-Only Endpoints

Not every replication runs in both directions. A client can only read data from the server, or only send data to it. The tester supports push-only endpoints, but it needs a push handler in any case.

### Push-Only Endpoints

Without `pull`, the tester cannot read the server state. It runs the push checks that only look at the conflicts that the push handler returns, for example `push-conflict-update` and `push-concurrent-update`. Checks that have to read back what was written, like `push-delete` or `push-many-documents`, are skipped.

```ts
const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    schema: todoSchema,
    createDocument,
    modifyDocument,
    push: { handler: myPushHandler }
});
```

### Pull-Only Endpoints

A pull-only endpoint cannot be tested in a meaningful way. Most pull checks have to write test documents first, so that they know which documents the pull handler must return, for example after an update, a delete or many writes with the same `updatedAt` value. Without a push handler, the tester only sees whatever data the server already has, and a check that passes on that data says little about the cases where the replication breaks. Therefore `testReplicationEndpoint()` throws the error [`RET3`](./errors.md#RET3) when the options contain no push handler.

To test a pull-only replication, add a push handler to your server that is only used by the tests, for example an endpoint that is only enabled in the test environment. The clients in production keep using only the pull handler.

## Server-Only Fields

Many backends store a field like `updatedAt` in the document and overwrite it on each write. The tester then pulls a different value than it has pushed. List these fields in `serverFields` so that they are ignored when a pushed document is compared with the server state:

```ts
const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    serverFields: ['updatedAt'],
    /* ... */
});
```

Server-only fields must also be defined in the schema, because the local database of the client rejects documents with fields that are not in the schema. Otherwise the `documents-match-schema` check fails. The `push-update-assumed-from-pull` check still ensures that the conflict detection of your endpoint works when the client sends such a field back in the `assumedMasterState`.

## Modifiers

When your replication has a `pull.modifier` or a `push.modifier`, pass the same functions to the tester. The tester then applies them like the [replication](./replicate-rx-collection.md) does:

- The `push.modifier` runs on the `newDocumentState` and the `assumedMasterState` of each row before the row is sent to the push handler. A row is not sent when the modifier returns `null`.
- The `pull.modifier` runs on the documents of the pull handler, on the events of `pull.stream$` and on the conflicts that the push handler returns.
- The `deletedField` is swapped to `_deleted` before the `pull.modifier` runs and back after the `push.modifier` has run.

So `createDocument()`, `modifyDocument()` and `serverFields` work with documents in the format of your collection, and the checks validate the documents after the `pull.modifier` against the schema.

```ts
const report = await testReplicationEndpoint<TodoDocType, CheckpointType>({
    schema: todoSchema,
    createDocument,
    modifyDocument,
    deletedField: 'removed',
    pull: {
        handler: myPullHandler,
        // the backend stores the name in the field "title"
        modifier: ({ title, ...doc }) => ({ ...doc, name: title })
    },
    push: {
        handler: myPushHandler,
        modifier: ({ name, ...doc }) => ({ ...doc, title: name })
    }
});
```

## Testing a Replication Plugin

The RxDB test suite runs the tester in CI against the replication plugins, for example [GraphQL](./replication-graphql.md#testing-the-graphql-server), [MongoDB](./replication-mongodb.md#testing-the-mongodb-collection) and [WebSocket](./replication-websocket.md). When you already have an [RxReplicationState](./rx-replication-state.md), `ensureReplicationEndpointIsValid()` runs the tester against its handlers. It takes the schema, the `pull.batchSize`, the modifiers and the `deletedField` from the replication state, returns the report and throws the error [`RET1`](./errors.md#RET1) with the report text when a check failed. All other options of the tester can be passed as well.

```ts
import {
    ensureReplicationEndpointIsValid
} from 'rxdb/plugins/replication-endpoint-tester';

const report = await ensureReplicationEndpointIsValid<TodoDocType>(replicationState, {
    createDocument,
    modifyDocument
});
```

## Limitations

- It only finds problems that are visible through the handlers. It does not check authentication, permissions or the performance of the endpoint.
- Other clients must not write to the endpoint while the tester runs, because some checks compare the results of two pulls.
- The two concurrency checks send two requests at the same time, 4 times each. A race condition on the server does not show on each run. When these checks pass, the endpoint can still have a race condition with a smaller time window.
- The schema checks only test an unknown field, the type of one field and the `maxLength` of the primary key. Other schema rules like `minimum` or `enum` are not tested on the server side.
- The tester writes about 200 documents to the endpoint. With `attachments: true` one of them has an attachment with 1 MB of data.
