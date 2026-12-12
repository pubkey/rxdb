# Decisions to be made

This list contains findings of the bug hunts where the expected behavior is not defined by the docs or the tests. Each item needs a decision of the maintainer before a fix is written. When an item is decided, remove it from this list. A breaking fix goes to `before-next-major.md`.

## Data loss

### Replication with encrypted attachments

The encryption storage wrapper stores the length of the cipher text. The replication meta rows and the push rows carry the length of the plain data. So `masterWrite()` reports a conflict on every push of a document with an encrypted attachment. This happens with `encryption-crypto-js` and `encryption-web-crypto` on any storage.

- Plain local storage and encrypted master: a local `remove()` or `putAttachment()` on a pulled document is replaced by the master state. The deletion is lost.
- Encryption on both sides: after a local `putAttachment()` the push and conflict loop never ends (about 11,800 pushes in 15 seconds), `awaitInSync()` never resolves, and other clients starve.

The cause is the item "Storage wrappers must not transform inline attachment data twice" in `before-next-major.md`, but these symptoms are not listed there.

Options:
- Add the symptoms to that item.
- Compare attachments only by their digest in the master conflict check. This is not breaking, but it changes the conflict semantics.

### Migration strategy that returns `null` for a document with an unpushed change

When a migration strategy returns `null` for a document that has a local change which was not pushed yet, the document is deleted locally. The server keeps it and it is never pulled again (server has `[m1]`, client has `[]`). Is this intended?

## Behavior

### Event order inside one bulk of the MongoDB RxStorage

The MongoDB RxStorage runs the writes of one `bulkWrite()` in parallel (`Promise.all` in `rx-storage-instance-mongodb.ts`) and emits the events in the order the writes complete. All other storages emit them in the order of the write rows. Is the order inside one bulk part of the RxStorage contract?

### `RxDocument.$` after the collection is closed

After `collection.close()` or `collection.remove()`, `RxDocument.$`, `$$`, `get$()`/`get$$()` and the `$`/`$$` of local documents do not complete. When a collection with the same name is added again, they emit the data of the new collection as documents of the closed collection. [#9658](https://github.com/pubkey/rxdb/pull/9658) left `doc.$` open on purpose. Should these observables complete, or stop emitting?

### Queries without `sort` do not use the best index

`rx-query.md` says that a query without `sort` is sorted by the best fitting index. `normalizeMangoQuery()` runs before `_deleted` is added to the selector (`src/rx-query.ts`), and every index starts with `_deleted`, so the scoring in `rx-query-helper.ts` scores 0 and always falls back to the first index. The results are correct, only the order and the speed differ.

Options:
- Fix the code. This changes the order of unsorted results (breaking).
- Change the docs.

### Document ids with characters below the space character

`getIndexableStringMonad` pads with `' '`, so an id that contains a character below space (for example `'todo\t1'` or `'a\u0001'`) sorts before its prefix (`'todo'`, `'a'`) in the index, while JavaScript compares the other way. `getChangedDocumentsSince()` then skips documents with the same `lwt`, and a replication with a small `batchSize` never pushes them (memory, localStorage, memory-mapped, premium IndexedDB, sharding returns duplicates). Also `{ name: 'a' }` on an indexed field matches `'a '` on memory and localStorage.

Options:
- Such ids are invalid: reject them in dev-mode.
- Such ids are valid: change the index strings (breaking, changes stored data).

### Cleanup index of DenoKV and FoundationDB has no primary key

The cleanup index `['_deleted', '_meta.lwt']` of the DenoKV and FoundationDB RxStorages does not contain the primary key. Documents that are deleted in one `bulkWrite()` share one index key, so only 1 of N deleted documents is ever purged by `cleanup()` (150 removed documents, 149 stay).

Options:
- Add the primary key to the index (changes the stored layout, goes to `before-next-major.md`).
- Re-index on startup.

### Field names like `constructor` or `toString`

`getProperty()` in `utils-object-dot-prop.ts` returns inherited `Object.prototype` members for top level paths and blocks `constructor` for nested paths. Dev-mode also deep-freezes documents. So fields named like `Object.prototype` members (`constructor`, `toString`, `valueOf`) do not work in all places, also inside free form objects and as RxState fields. Support them with an own property check, or reject them in dev-mode with a clear error?

### Shape and code of validation errors

- The type `RxValidationError` is `{ field, message }`, but no validator returns `field` (ajv returns `instancePath`/`keyword`, z-schema returns `path`/`title`). What is the shared shape?
- The same validation error throws `VD2` on `insert()` but `COL20` on `incrementalPatch()`. Intended?

### Remote RxStorage

- Messages that contain Blobs can overtake later messages over WebSocket and Electron, so the commit order on the server can differ from the call order. Must the call order be kept?
- The server reuses storage instances by `database|collection|version` and ignores the options. Intended?
- What should a client `remove()` do to an open collection of the server database in database mode?

### WebSocket replication client ignores server errors

The WebSocket server sends `{ id, error }` when a request fails, but the client ignores `msg.error` and resolves with `undefined`. This leads to a misleading `TypeError` inside `RC_PULL`/`RC_PUSH` and an endless retry. Should the client reject with the error of the server?

## Fix the code or fix the docs

### `migrateStorage()`

- It does not migrate local documents (database and collection level) and not the replication meta and checkpoints, so a replication starts from scratch after a storage migration. The docs say "all data". Migrate them, or document it?
- Every migrated document gets a new `_rev` (`1-<token>`) and a new `_meta.lwt`, because the write goes through the wrapped storage instance. Keep the old values?
- The docs only mention wrapping the `oldStorage` with encryption. With key-compression or attachments-compression the old storage has to be wrapped the same way, else `UT5` is thrown. Add this to the docs?

### flexsearch `initialization: 'lazy'`

The option is typed and documented, but the code never reads it. Implement it, or remove it from the types and docs?

### query-optimizer ignores errors of `testData`

The query-optimizer ignores errors when it writes its `testData`. With a composite primary key the writes fail and the measurements are silently wrong. Throw, or fill in the primary key like `insert()` does?

### Premium worker storage with `mode: 'one'`

`getRxStorageWorker({ mode: 'one', workerInput: <function> })` uses the source text of the function as identifier. Two storages that are created by a helper function with different paths share the first worker. A fix can be breaking, because identical inline functions would then get two workers.

### Leader election

- `start()` with `autoStart: false` and `waitForLeadership: true` starts at once on a tab that is not leader. Intended?
- `await replicateWebRTC()` never resolves on a tab that is not leader, because it waits for leadership. This is not documented and the docs example awaits it.
- Cleanup: a delete that happens while a cleanup run is going on is not purged until the next write, because `eventBulks$` is subscribed only after the run. `cleanup.md` says a new cleanup starts after `runEach`. Fix the code or the docs? With the defaults it makes no practical difference.
- The "Handle Duplicate Leaders" example in `leader-election.md` uses an undefined `broadcastChannel`. The correct form is `myDatabase.leaderElector().onduplicate = ...`.

### WebMCP tools and replications that never start

The WebMCP tools wait for the replications to be in sync. With `autoStart: false` or on a tab that is not leader, the replication never starts and the tools wait forever. Skip such replications? Also: should the docs mention that `rxdb_count` throws `QU14` without `allowSlowCount`?

### Migration to a new composite primary key

When schema version 1 adds a composite primary key, the migration strategy has to set it, else `DM4`/`COL20` is thrown. Fill it like `insert()` does, or add a note to the docs?

### Replication `setCheckpoint()` with a primary key other than `id`

`setCheckpoint()` uses the primary path of the collection on the replication meta instance (whose primary key is `id`) to detect a `409`. When the primary key of the collection is not `id`, a checkpoint `409` counts as success. This only matters with two writers and `waitForLeadership: false`. Pass the primary path of the meta instance?

## Docs and samples

- **Flutter**: `articles/flutter-database.md` and `examples/flutter/javascript/src/index.js` import `getRxStorageLoki` from `rxdb/plugins/storage-lokijs`, which was removed in v16. Which storage should the Flutter integration use?
- **AWS AppSync sample**: the sample in `aws-amplify-datastore-alternative.md` is broken (pull path, validation, push). The push sends the full `newDocumentState` including `_deleted` to `createTodo`. A correct push needs `updateTodo`/`deleteTodo` and the `_version` mapping. Rewrite it, or drop the sample?
- **validate-ajv-standalone**: the flow in `schema-validation.md` creates `.mjs` validators that contain `require()` calls (`ajv/dist/runtime/ucs2length`, `ajv-formats`) even with `code: { esm: true }`, so they throw "require is not defined" in Node ESM. Every schema with `maxLength` is affected. This looks like an ajv bug, which needs an upstream PR.
- **Query builder `$or`**: `.or([B])` appends to an existing `$or` while `.where({ $or })` replaces it, as in mquery. Document it?
- **Key-compression limits**: key-compression also compresses data keys of `patternProperties`/`additionalProperties` maps that are equal to a schema property name, so a validator inside key-compression rejects valid documents. Document as a limitation?
- **RxState field names**: state fields named like RxState members (`prefix`, `collection`, `set`, `get`, `$`) can only be read with `get('field')`. Document the reserved names?
