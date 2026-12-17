# JSON Import and Export

> Export an RxDB database or collection into a plain JSON dump and import it back with the json-dump plugin, including attachments as base64.

import {Faq, FaqItem} from '@site/src/components/faq';

# 📤 JSON Import and Export

With the `json-dump` plugin you can export the data of a [RxDatabase](https://rxdb.info/rx-database.html.md) or a single [RxCollection](https://rxdb.info/rx-collection.html.md) into a plain JSON object and import that object back later.

The dump is a normal JavaScript object, so you can store it in a file, send it to a server, or keep it in [localStorage](https://rxdb.info/rx-storage-localstorage.html.md). It contains the documents in their decrypted form and, when you ask for it, the [attachments](https://rxdb.info/rx-attachment.html.md) data as base64 strings.

This is useful to:

- **Seed a database** with a fixed set of documents in tests or demos.
- **Move data between two databases**, for example when a user switches devices and you have no [replication](https://rxdb.info/replication.html.md) backend.
- **Let users download their own data** and load it back into the app.

The plugin runs in every runtime that RxDB supports. For server side backups that stream to disk instead of building one big object in memory, use the [backup plugin](https://rxdb.info/backup.html.md).

## Installation

```ts
import { addRxPlugin } from 'rxdb';
import { RxDBJsonDumpPlugin } from 'rxdb/plugins/json-dump';
addRxPlugin(RxDBJsonDumpPlugin);
```

## Export a collection

`exportJSON()` creates a dump of every document in the collection.

```ts
const json = await myCollection.exportJSON();
console.dir(json);
/* > {
 *     name: 'heroes',
 *     schemaHash: '22b549e064b35a21494eadc441491eeb644bee28aadb0feb9303cb37c0d51b86',
 *     docs: [
 *         {
 *             id: 'alice',
 *             name: 'Alice',
 *             color: 'blue',
 *             _deleted: false,
 *             _meta: { lwt: 1787225698353.01 }
 *         }
 *     ]
 * }
 */
```

The `schemaHash` is the hash of the [schema](https://rxdb.info/rx-schema.html.md) the dump was created from. It tells you which schema version the documents belong to, but `importJSON()` does not compare it with the schema of the target collection. The revision `_rev` is not part of the dump, because the importing database creates its own revisions.

## Import into a collection

`importJSON()` writes the documents of a dump into the collection.

```ts
await myCollection.importJSON(json);
```

The collection has to exist and its schema has to fit the documents of the dump. `importJSON()` does not compare the schema of the dump with the schema of the collection. Use a [schema validator](https://rxdb.info/schema-validation.html.md) so that documents which do not match the schema are rejected.

Notice that importing fires a change event for each written document, so open [queries](https://rxdb.info/rx-query.html.md) and their subscriptions update on their own.

### Conflict Mode

It can happen that a document of the dump has the same primary key as a document that already exists in the collection. The second parameter of `importJSON()` defines what happens with these documents. There are three modes:

- **`skip`** (default): The existing documents are kept as they are and only the other documents of the dump are imported. The skipped documents are not reported as errors.
- **`abort`**: Before anything is written, RxDB checks if any primary key of the dump already exists. When one does, `importJSON()` throws the error [`JD4`](https://rxdb.info/errors.html.md#JD4) and nothing is imported. The error parameters contain the collection name, the id of the first intersecting document as `firstId`, and the number of intersecting documents.
- **`merge`**: The existing documents are overwritten with the documents of the dump and the other documents are inserted. The overwrite behaves like an [upsert](https://rxdb.info/rx-collection.html.md#upsert), so the document gets a new revision on top of its current state and [attachments](https://rxdb.info/rx-attachment.html.md) that are not part of the dump are kept.

```ts
// 'todo1' already exists in the collection, the dump contains 'todo1' and 'todo2'

// keeps the existing 'todo1' and inserts 'todo2' (default)
await myDatabase.todos.importJSON(json);
await myDatabase.todos.importJSON(json, 'skip');

// throws JD4 and writes nothing
await myDatabase.todos.importJSON(json, 'abort');

// overwrites 'todo1' with the state of the dump and inserts 'todo2'
await myDatabase.todos.importJSON(json, 'merge');
```

A deleted document does not count as existing. When the dump contains a document that was deleted in the collection, the document is inserted again in every mode.

## Export a database

On the database level, `exportJSON()` runs the export for every collection and puts the results into one object. You can open such a dump read-only in the [database viewer](https://rxdb.info/db-viewer.html.md#dump-mode) to browse and query it.

```ts
const json = await myDatabase.exportJSON();
console.dir(json);
/* > {
 *     name: 'heroesdb',
 *     instanceToken: 'ruxpmzxulz',
 *     collections: [
 *         {
 *             name: 'heroes',
 *             schemaHash: '22b549e064b35a...',
 *             docs: []
 *         }
 *     ]
 * }
 */
```

To export only some of the collections, pass their names as the first argument.

```ts
const json = await myDatabase.exportJSON(['heroes', 'villains']);
```

Collections whose name starts with an underscore are internal and are always left out of the database export.

## Import into a database

```ts
await myDatabase.importJSON(json);
```

The collections must be created before the import, because the dump does not carry the collection settings like the [schema](https://rxdb.info/rx-schema.html.md), the [migration strategies](https://rxdb.info/migration-schema.html.md) or the conflict handler. When the dump contains a collection that does not exist in the database, RxDB throws the error [`JD1`](https://rxdb.info/errors.html.md#JD1) and nothing is written.

`myDatabase.importJSON()` takes the same [conflict mode](#conflict-mode) as second parameter and passes it to every collection of the dump. With `abort`, all collections of the dump are checked before the first collection is written, so one intersecting document in any collection stops the whole import.

```ts
await myDatabase.importJSON(json, 'abort');
```

## Attachments

By default the [attachments](https://rxdb.info/rx-attachment.html.md) of the documents are not part of the dump, because their binary data can be way bigger than the documents itself. Set the `attachments` option to `true` to include them. The data is then stored as a base64 string so that the dump stays JSON friendly.

```ts
const json = await myCollection.exportJSON({ attachments: true });
console.dir(json.docs[0]._attachments);
/* > {
 *     'cat.txt': {
 *         type: 'text/plain',
 *         length: 4,
 *         data: 'bWVvdw=='
 *     }
 * }
 */
```

On the database level you can pass the options either as the first argument or after the list of collection names.

```ts
// export everything, including the attachments
const json = await myDatabase.exportJSON({ attachments: true });

// export only some collections, including the attachments
const partialJson = await myDatabase.exportJSON(['heroes'], { attachments: true });
```

`importJSON()` turns the base64 strings back into `Blob`s and writes them together with the documents, so no extra option is needed on the import side. The attachment digest is calculated again with the hash function of the importing database, so a dump can be imported into a database that uses a different `hashFunction`.

Base64 needs about **33%** more space than the raw bytes. When your documents carry big images or videos, the dump grows accordingly and you might want to keep `attachments: false` and move the files with something else.

## Limitations

Keep these in mind before you use a dump as your backup strategy:

- **Encrypted fields are exported in plain text.** The export reads the documents through the collection, so the [encryption](https://rxdb.info/encryption.html.md) is already undone at that point. Treat the dump as sensitive data and never write it to a place where the plain values must not appear.
- **Deleted documents are not part of the dump.** The export runs a normal query, and queries skip deleted documents. Because of that, a dump cannot be used to replicate deletions to another database.
- **Revisions are not part of the dump.** On import, every document is written with a new revision and a new `_meta.lwt`. A dump is a snapshot of the current state, not a history.
- **The whole dump is built in memory.** For a few thousand documents this is fine. For a large dataset, use the [backup plugin](https://rxdb.info/backup.html.md) or one of the [replication](https://rxdb.info/replication.html.md) plugins instead.
- **The schema is not compared.** The dump contains the `schemaHash` of the exported collection, but `importJSON()` does not check it. To move data across a schema change, import it into a collection with the old schema version and let the [schema migration](https://rxdb.info/migration-schema.html.md) run.

## FAQ

Call `exportJSON()` on the [RxDatabase](https://rxdb.info/rx-database.html.md) and write the result with `JSON.stringify()`. The dump is a plain object without class instances, so it survives the round trip through a string. In Node.js you can write it with `fs.writeFileSync()`, in the browser you can offer it to the user as a download.

Only when you ask for it. The `attachments` option defaults to `false` so that dumps stay small. Call `exportJSON({ attachments: true })` to get the [attachments](https://rxdb.info/rx-attachment.html.md) data as base64 strings, which `importJSON()` writes back together with the documents.

Yes, but RxDB does not convert the documents for you. `importJSON()` writes the documents of the dump as they are and does not compare the schema of the dump with the [schema](https://rxdb.info/rx-schema.html.md) of the collection. With a [schema validator](https://rxdb.info/schema-validation.html.md), documents that do not match the schema are rejected. To move data to a new schema version, import the dump into a collection with the old schema and let the [schema migration](https://rxdb.info/migration-schema.html.md) run.

Use the json-dump plugin when you need one JSON object that you can move around, for example to seed a database or to hand a user their data. Use the [backup plugin](https://rxdb.info/backup.html.md) when you run on the server and want the state written to disk continuously. The backup plugin writes each document as its own file and continues from the last checkpoint, so it also works for datasets that do not fit into memory.

No. A dump has no revisions and no deletions, so `importJSON()` cannot detect which side has the newer state of a document. By default, importing a dump a second time skips every document that already exists in the target and only adds the missing ones. With the [conflict mode](#conflict-mode) `merge` the documents of the dump overwrite the existing ones, no matter which state is newer, and documents that were deleted on the source are never removed from the target. For two databases that both accept writes, use the [RxDB replication](https://rxdb.info/replication.html.md), which handles conflicts, deletions, and checkpoints.

## Follow Up

- Learn how to [back up a database to the filesystem](https://rxdb.info/backup.html.md) on the server side.
- Learn how to [replicate](https://rxdb.info/replication.html.md) your data with a backend instead of moving dumps around.
- Read the [attachments](https://rxdb.info/rx-attachment.html.md) docs to learn how binary data is stored.
- Start with the [RxDB Quickstart](https://rxdb.info/quickstart.html.md).
