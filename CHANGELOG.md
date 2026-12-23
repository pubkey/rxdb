
# RxDB Changelog

<!-- CHANGELOG NEWEST -->

<!-- ADD new changes to orga/changelog/ as one file per change -->

<!-- /CHANGELOG NEWEST -->

<!-- RELEASE BELOW -->

### 17.8.0 (23 December 2026)

- ADD the `replication-endpoint-tester` plugin which runs a suite of checks against the push handler, the pull handler, the pull stream and the attachment replication of a custom replication endpoint, validates all documents against the schema and returns a report with a fix recommendation for each wrong behavior [#10248](https://github.com/pubkey/rxdb/pull/10248)
- ADD attachments support to the SQLite RxStorage of the core. Attachments are stored as base64 strings in a separate table per collection
- CHANGE remove the limit of 500 documents and the limit of 500 operations from the SQLite RxStorage of the core, and the errors `SQL2` and `SQL3`. The storage prints one message to the console that points to the faster `getRxStoragePremiumSQLite()` of RxDB Premium
- FIX the CouchDB replication pulled the design documents of the CouchDB database, like a `_design/` document with a `validate_doc_update` function, which made the pull fail because they do not match the schema of the collection [CouchDB design documents](https://docs.couchdb.org/en/stable/ddocs/index.html)
- FIX Google Drive replication used the ETag of a file download for If-Match, which the real API answers with 412 and which is missing on a cached 304 response in browsers. Failing search requests now throw instead of being treated as empty results, and the batch response parser skips leading empty lines. Processing a WAL without rows no longer sends an empty search query, which the real API rejects with 400
- FIX Microsoft OneDrive replication did not work with the real Microsoft Graph API: pulling with a checkpoint failed with 400 because $filter on lastModifiedDateTime is not supported, documents whose primary key contains characters like * : ? or only differs in case could not be stored, the transaction lock could not time out in browsers because the Date header is not readable there, updates in the same second as the checkpoint were not pulled, and failed lookups inside of the $batch request were ignored. BREAKING (beta plugin): document files with upper case letters or special characters in the primary key are now stored under an encoded file name
- ADD `deletedField` option to the MongoDB replication to keep deleted documents in the MongoDB collection with a boolean deleted flag (soft deletes) [#10248](https://github.com/pubkey/rxdb/pull/10248)
- CHANGE the Firestore replication now emits the documents that are written on the server on its `pull.stream$` instead of running a `RESYNC` on each change of the collection [#10272](https://github.com/pubkey/rxdb/pull/10272)
- FIX the CouchDB replication push handler did not detect conflicts with a deleted document on the server and threw `Cannot read properties of null` when a delete was pushed a second time [#10272](https://github.com/pubkey/rxdb/pull/10272)
- FIX the Firestore replication push handler did not read and write through its transaction, so two clients that wrote the same document at the same time both got their write accepted instead of one getting a conflict [#10272](https://github.com/pubkey/rxdb/pull/10272)
- FIX the MongoDB replication push handler threw a write conflict error when two clients pushed the same document at the same time. The transaction now runs again and returns the server state as conflict [#10272](https://github.com/pubkey/rxdb/pull/10272)
- FIX the NATS replication push handler accepted two concurrent inserts of the same document instead of returning a conflict for one of them [#10272](https://github.com/pubkey/rxdb/pull/10272)
- CHANGE deprecate `getRxStorageSQLiteTrial()` in favor of `getRxStorageSQLite()`. The old function is still exported and returns the same storage, which is not a trial version and has no limit on documents or write operations. Its doc comment says so. The class `RxStorageSQLiteTrial` is renamed to `RxStorageSQLite`. The docs name the production function of RxDB Premium `getRxStoragePremiumSQLite()`
- FIX the Supabase replication threw on a push of an update when the document did not exist on the server. The update is now written like an insert, because a missing document means that its tombstone has been removed. [#10248](https://github.com/pubkey/rxdb/pull/10248)
- FIX the generated `ERROR-MESSAGES.md` in the npm package: all headings read `## undefined` instead of the error code, and `COL23` stated a collection limit of 16 instead of 13
- FIX GraphQL example server did not detect conflicts on inserts and deletes and kept the `updatedAt` value of the client. It is now tested with the replication endpoint tester in the CI. [#10248](https://github.com/pubkey/rxdb/pull/10248)
- FIX relative links in the markdown versions of the docs pages (`.html.md`) pointed to `.md` files that do not exist on rxdb.info. They now point to the `.html.md` pages
- FIX randomly failing GraphQL replication test for `pause()` and `start()` because the test documents could have an equal `updatedAt` [#10336](https://github.com/pubkey/rxdb/pull/10336)

#
### RxDB Server
- ADD test that checks the replication endpoint with the replication endpoint tester of RxDB

#
### RxDB Premium
- ADD (storage-sqlite) The query operators `$size`, `$type`, `$mod` and `$elemMatch` are now translated to SQL instead of being run in memory. Queries that use them no longer read and parse every pre-filtered row, and `count()` on these queries runs in SQL instead of being a slow count. `$type` is translated for `string`, `number`, `boolean`, `bool`, `null`, `object` and `array`. `$mod` is translated for integer arguments on fields with a `number` or `integer` schema. `$elemMatch` is translated for arrays of objects and arrays of scalar values. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- CHANGE (storage-sqlite) Add `getRxStoragePremiumSQLite()`. `getRxStorageSQLite()` is deprecated and returns the same storage. The core of RxDB exports its own `getRxStorageSQLite()` now.
- FIX OPFS, filesystem-node and Expo filesystem storages failed to store attachments when the `hashFunction` of the database returned a digest that contains a slash, for example a base64 encoded SHA-256 hash.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): a call like `bulkWrite()` on a closed instance resolved and then crashed with the unhandled rejection `BroadcastChannel is closed`. It now rejects.
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) Multiple writes within the same write-run all wrote to `changes.json` at offset 0 instead of appending, which left invalid JSON on disk while the run was in flight. When the process was killed in that window, the database could no longer be opened (`SyntaxError: Expected ',' or ']' after array element in JSON`).
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When the process died during a cleanup after the index files were written but before the `changelog.txt` was emptied, the next start applied the changelog operations a second time on top of the already updated index files. This corrupted the index state (lost documents, duplicated rows with stale byte positions) and the next cleanup or read failed with `SyntaxError: Expected ',' or ']' after array element in JSON at position ...`. The changelog now starts with an epoch header and the index files remember the epoch and the amount of operations they already contain, so operations are never applied twice. Index and changelog files of older versions are still readable.
- FIX abstract-filesystem storages (OPFS, filesystem-node, Expo filesystem): `cleanup()` broke or lost documents when a later write had an older `_meta.lwt`, for example the replication meta documents.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `close()` did not close the `BroadcastChannel` of an instance with `multiInstance: true`, so every closed storage instance stayed in memory
- FIX storage-abstract-filesystem: a document whose primary key contains emojis was not found after reopen, so inserting the same primary key again created a duplicate
- FIX abstract-filesystem: a document that was inserted with `_deleted: true` (for example by the replication) was not stored
- FIX OPFS, Expo filesystem and Node filesystem storages: queries with a sort returned the documents in the wrong order (and wrong `limit`/`skip` pages) when more than 1000 documents had to be checked by the query matcher
- FIX (storage-abstract-filesystem) attachment data was lost when a removed attachment, or the attachment of a deleted document, was added again with the same data
- FIX abstract-filesystem storages (filesystem-node, OPFS, expo): a `bulkWrite()` that rejected (for example with `AT5`) caused an unhandled rejection, dropped the other writes of the same run, and on OPFS stopped all later reads and writes of the storage instance
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `remove()` kept the attachment files of the stored documents on disk
- FIX OPFS, filesystem-node and Expo filesystem storages did not delete the old attachment file from disk when `putAttachment()` replaced an existing attachment with new data.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): each read or write run added a subscriber to the internal task queue that was only removed with the next write or read, so an app that only reads kept adding subscribers until the next write
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When a deleted document was written again as not deleted, the index rows of the deleted state were not removed. After a `cleanup()` and a reopen of the storage, `findDocumentsById()` returned the deleted state instead of the newest one.
- FIX The memory-mapped storage and the filesystem based storages (Node.js filesystem, OPFS and Expo filesystem) replayed the last change event to every later subscriber of `changeStream()`, so for example a client that connected to the pull stream of an [RxServer](https://rxdb.info/rx-server.html) got an event of a write that happened before it connected.
- FIX `count()` of the SQLite, IndexedDB, Filesystem and Sharding RxStorages ignored the `skip` and `limit` of the query. The SQLite RxStorage also threw on `count()` with a `skip` or with `limit: 0`.
- FIX (encryption-web-crypto) With a nested encrypted path like `encrypted: ['assignee.email']`, reading a document wrote the decrypted value into the nested object owned by the underlying storage. On storages that return their own document objects (memory, memory-mapped) the stored encrypted value was replaced by the plain value, so the next read failed with `OperationError: The provided data is too small.` and the change event crashed with an unhandled rejection.
- FIX (encryption-web-crypto) an encrypted attachment with the id `__proto__` was dropped without an error, so `getAttachment().getData()` threw `attachment does not exist`
- FIX (storage-filesystem) A write whose `previous` document state was already purged by `cleanup()` removed the index row of another document.
- FIX flexsearch: after a reopen, an updated document could be found by an older value instead of its latest value
- FIX (flexsearch) `cleanup()` of a fulltext search, which also runs on `collection.cleanup()`, re-applied the old index rows of the removed `append` documents in a random order, so that updated documents were found by an older value and no longer by their latest value.
- FIX flexsearch: `close()` of a fulltext search did not close its internal collection, so the pipeline kept running and the in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3`
- FIX flexsearch: closing or removing the source collection of a fulltext search did not close its internal collection, so the search instance and its in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3` after the source collection was added again
- FIX flexsearch: deleted documents stayed in the fulltext index, so `find()` with a `limit` returned too few or no documents
- FIX flexsearch: a document was still found by its old text after it was updated so that `docToString()` returned an empty string
- FIX (flexsearch) `find()` returned the found documents in the order of the document cache instead of the order of their relevance. When only some of the found documents were in the document cache (for example after a reopen), the cached documents came first.
- FIX typings of `RxFulltextSearch.find()` of the flexsearch plugin: it returns RxDocuments, so methods like `patch()` and `remove()` can be called on the results without a cast
- FIX flexsearch: documents were missing from the fulltext search after reopen when the primary key of the collection had a small `maxLength`
- FIX the JSDoc of the `batchSize` setting of the IndexedDB RxStorage named a wrong default value
- FIX storage-indexeddb: `cleanup()` never finished when `getRxStorageIndexedDB()` was called with `batchSize: undefined`
- FIX storage-indexeddb: the schema of every created storage instance stayed in memory as long as the IndexedDB database was open, so closing and re-creating a collection made the memory grow
- FIX IndexedDB RxStorage: queries on an index of the `internalIndexes` (which has no primary key) skipped documents that had the same index value as the last document of a batch (#689)
- FIX IndexedDB RxStorage: queries and `cleanup()` threw a `NotFoundError` when a collection was reset or re-created with a schema of the same version that has more indexes
- FIX IndexedDB RxStorage ignored the `transactionDurability` setting and always used `relaxed` durability
- FIX (storage-indexeddb) Documents of a big `bulkWrite()` were not found and could be lost permanently when the transaction that moved them from the write-ahead log into the document store was aborted, for example when the page went into the back/forward cache.
- FIX (storage-localstorage-meta-optimizer) The localStorage key of the change stream of a database `foo` was the same key as the internal store data of a database named `changestream-foo`. Writes to `foo` overwrote that data and closing `foo` deleted it, so opening `changestream-foo` afterwards threw `TypeError: parsed.forEach is not a function` or lost its storage token and collection meta data.
- FIX localstorage-meta-optimizer `cleanup()` never removing deleted documents from the internal store
- FIX localstorage-meta-optimizer lost writes to the internal store when several browser tabs wrote at the same time, so collections were not migrated or removed and tabs had different storage tokens
- FIX storage-localstorage-meta-optimizer: each `remove()` of a database kept the removed internal store instance in memory because its subscription to the storage events was never closed
- FIX (storage-localstorage-meta-optimizer) A write to the internal store overwrote the documents that another browser tab had written before its storage event arrived, which could lose the storage token and the collection meta documents when two tabs started at the same time
- FIX tests of the logger and memory-mapped storage wrote a delete with a `previous` document that had another `_meta.lwt` than the stored document, which is a conflict since the storage conflict check also compares `_meta.lwt`
- FIX typings of the `settings` option of `wrappedLoggerStorage()` required all fields even though missing fields default to `true`
- FIX memory-mapped RxStorage: writes failed with a `409` conflict and were not persisted when a `cleanup()` had removed the newest block before the database was reopened
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX memory-mapped RxStorage: `cleanup()` waited for the next idle callback of the browser before it persisted the pending writes, which could delay it by up to 10 seconds. It now persists them directly, same as `close()` and `remove()`.
- FIX memory-mapped RxStorage: `cleanup()` kept the ids of the purged documents in memory, so every inserted and later purged document leaked memory on a long-lived collection
- FIX memory-mapped RxStorage: `close()` of a database instance threw after another instance with the same name was removed with `remove()`
- FIX memory-mapped RxStorage: `close()` and `remove()` waited up to 10 seconds for an idle main thread before persisting pending writes. They now persist pending writes directly.
- FIX memory-mapped RxStorage: `close()` kept the in-memory copy of all documents in the memory storage, so each open and close of a collection leaked memory
- FIX memory-mapped RxStorage: a document that was deleted while a `cleanup()` was running could come back after the database was reopened
- FIX (storage-memory-mapped) `addCollections()` threw `UT5` when the key-compression plugin wrapped the persistent storage of the memory-mapped storage and the schema had `keyCompression: true`. The in-memory instance got the uncompressed schema with `keyCompression: true`. Now the documents are kept uncompressed in memory and the blocks are stored compressed.
- FIX memory-mapped RxStorage: every persisted write kept promises in memory until the next `cleanup()` or `close()`, so a long-lived collection without the cleanup plugin leaked memory with each write
- FIX `findBestIndex()` of the query-optimizer measured no index and returned no `bestIndex` when `runs` was not set. `runs` is now optional with a default of `20`.
- FIX query-optimizer: `findBestIndex()` threw `EN3` for schemas with encrypted fields because the encryption password could not be passed. It now has a `password` input.
- FIX query-optimizer: `findBestIndex()` suggested indexes on optional boolean fields and on strings with a `maxLength` over 2048, which the dev-mode rejects with `SC38` and `SC42`. Without dev-mode, an index on an optional boolean field made queries like `{ done: false }` also return documents without the field.
- FIX query-optimizer: `findBestIndex()` threw `CI1` for queries with `$or`, `$and` or `$nor` in the selector
- FIX `findBestIndex()` of the query optimizer threw the error `SNH` when `testData` contained plain documents without a `_rev`
- FIX query-optimizer: `findBestIndex()` threw when a query had no `selector`
- FIX (query-optimizer) `findBestIndex()` threw a `TypeError` when a query used a field that cannot be indexed, like an array field, a string field without `maxLength`, or a number field without `minimum`, `maximum` and `multipleOf`. These fields are no longer used as candidate index fields. When a query has no indexable field, `bestIndex` is now the primary key index instead of `undefined`.
- FIX `findBestIndex()` of the query optimizer returned wrong indexes that contained `_deleted`, fields of indexes from the schema, duplicates, or empty arrays when multiple queries used the same field
- FIX Fastify and Koa RxServer adapters did not end an open event stream when the auth data of the client became invalid. Fastify threw an unhandled rejection with `ERR_HTTP_HEADERS_SENT` and kept the stream open, Koa emitted a `Premature close` error and aborted the response
- FIX the Fastify and Koa RxServer adapters ignored the `cors` of an endpoint. The Fastify adapter threw when an endpoint had its own `cors`, the Koa adapter used the last `cors` for all endpoints, and the server-sent events of the Fastify adapter allowed every origin.
- FIX Koa RxServer adapter threw when an existing Koa app was passed as `serverApp` to `createRxServer()`
- FIX `RxServerAdapterKoa.listen()` never settled and threw an uncaught `EADDRINUSE` error when the port was already in use. Now `server.start()` rejects with the listen error.
- FIX Koa RxServer adapter emitted a `Premature close` error on the Koa app when the server ended an open event stream, for example when the auth data of the client became invalid
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit could move the checkpoint of a shard over a document that was never returned, when a returned document was updated during the call. The replication then never pushed that document.
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit returned the changes in shard order instead of the oldest changes first. The replication then did not retry a document whose push cycle failed when it was not the newest change.
- FIX sharding RxStorage: getChangedDocumentsSince() skipped documents when the parent storage sorts the primary keys differently than JavaScript, for example SQLite with ids that contain emojis
- FIX sharding RxStorage: `changeStream()` emitted the events of one big `bulkWrite()` over multiple shards in several bulks that were not ordered by their writes. These events are now emitted in the order of their writes. [#10187](https://github.com/pubkey/rxdb/pull/10187)
- FIX storage-sharding: a closed or removed storage instance stayed in memory when the parent storage kept its change stream open, for example the memory RxStorage
- FIX the typings of the [Worker and SharedWorker RxStorage](https://rxdb.info/rx-storage-shared-worker.html) documented wrong defaults for `workerOptions`: `extendedLifetime` was documented with `[default=true]` but defaults to `false`, and `credentials` was documented to default to `omit` but defaults to `same-origin`, like in the browser's `Worker` and `SharedWorker` constructors
- FIX (storage-worker) `getRxStorageSharedWorker()` connected storages with the same `workerInput` but other `workerOptions` (like another `name`) to the shared worker of the first storage
- FIX (storage-sqlite) Queries with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in` or `$nin` on a field that has no `type` or a type list with `array`, like `type: ['array', 'null']`, did not match documents where one item of the array matches
- FIX (storage-sqlite) compared object values of `$eq`, `$ne`, `$in` and `$nin` by their JSON string, so the result depended on the order of the object keys.
- FIX (storage-sqlite) returned wrong results for queries on fields inside of an object without defined properties, for example when the field contains an array.
- FIX storage-indexeddb: `close()` now waits until all write transactions have completed. Before, the writes of the last `bulkWrite()` (like a new attachment) could be lost when the JavaScript context was gone directly after `close()`, which happened with the worker storage because it terminates the worker after closing.
- FIX IndexedDB RxStorage `count()` returned a wrong amount or threw when the query plan used an index on only the primary key, for example from `internalIndexes: [['id']]`.
- FIX (storage-indexeddb) With `multiInstance: false`, parallel `bulkWrite()` calls with more than 16 documents overwrote each other's WAL content, so whole batches were lost without an error. This dropped documents during schema migrations that needed three or more batches. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX (storage-indexeddb) In Safari and on iOS, a page that went into the back/forward cache while an IndexedDB transaction was open blocked the database in the next page, after a reload and in all other tabs, so `createRxDatabase()` and `removeRxDatabase()` hung until the cached page was closed. The storage now aborts its open transactions on `pagehide` with `persisted=true` and retries the aborted operations after the next `pageshow`. See [#7360](https://github.com/pubkey/rxdb/issues/7360)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)
- FIX (storage-localstorage-meta-optimizer) `getChangedDocumentsSince()` of the internal store skipped documents because the results were not sorted by `_meta.lwt` and primary key.
- FIX storage-sharding: `count()` always reported the `'fast'` mode, also when a shard counted slowly, so RxDB did not throw [`QU14`](https://rxdb.info/errors.html#QU14) for slow counts without `allowSlowCount`. It now reports `'slow'` when any shard counts slowly.
- FIX storage-sharding: When the `sharding.mode` of the schema was not set, all shards opened the same parent storage instance and queries returned every document multiple times. The mode now defaults to `'collection'`.
- FIX sharding RxStorage wrote the valid rows of other shards when `bulkWrite()` was rejected with `AT5` because of a new attachment without data. The whole write now rejects and nothing is written.
- FIX (storage-sqlite) Queries with `$eq` (or the `{ field: value }` shortcut), `$ne`, `$gt`, `$gte`, `$lt`, `$lte` and `$nin` on an array field like `{ tags: 'rxdb' }` compared the whole array instead of its items and returned no documents. Now they match when one item of the array matches, the same as the query matcher of the other storages. Queries on paths through an array like `'items.name'` are now run in memory so they return the correct result. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX SQLite RxStorage threw `Cannot read properties of null` when reading an empty attachment that was written with a driver that stores a zero-length BLOB as `NULL`, like wa-sqlite
- FIX (storage-sqlite) A query with an empty sub-selector inside `$or` or `$and`, for example `{ $or: [{ done: true }, {}] }`, threw `near ")": syntax error`. It now matches the same documents as the query matcher and the other storages.
- FIX (storage-sqlite) `$gte` and `$lte` with `null`, for example `{ note: { $gte: null } }`, did not match documents where the field is `null`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX (storage-sqlite) `$in` with `null` in its values did not match documents where the field is missing or `null`, for example `{ note: { $in: [null, 'x'] } }`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX SQLite RxStorage compared values of different types on fields with multiple types like `["string", "number"]` or `["number", "boolean"]`. A query like `{ $gt: 0 }` also matched strings, `true` was equal to `1`, and sorting mixed the types. Now these fields are queried and sorted like on the other storages.
- FIX (storage-sqlite) `$nin` did not match documents where the field is missing or `null`, and `$exists: true` did not match fields with the value `null` (`$exists: false` matched them instead). Both now behave the same as the query matcher and the other storages: `$nin` matches missing and `null` fields unless `null` is one of its values, and `$exists` checks for the field with `JSON_TYPE()` so a `null` value counts as existing. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) Queries with `$nor`, or with `$not` as a field operator, threw `cannot have selector operator on the top level $nor` at the top level of a selector and inside `$and`/`$or`. `$nor` is now translated to SQL as `NOT (a OR b)` and the field-level `$not` as `NOT (...)`, where a condition on a missing field counts as not matching, same as in the query matcher. Other unknown top-level operators no longer throw but fall back to in-memory filtering. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) When a query contained an operator that cannot be translated to SQL (like `$regex`, `$elemMatch`, `$size`, `$all`, `$type` or `$mod`), the whole WHERE clause was dropped and every row of the table was read, parsed and filtered in memory. Now only the untranslatable parts are left out and all other parts of the top-level selector (and of `$and`) still run in SQL, so the in-memory filter only has to check the pre-filtered rows. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) A `query()` or `count()` with an operator that is not translated to SQL (for example `$regex`) read the table in `LIMIT`/`OFFSET` batches. When a write committed between two batches, the offsets shifted, so a matching document was missing from the result and another one was returned twice. The batches are now read inside of one transaction.
- FIX SQLite RxStorage returned documents for queries with a value of another type than the field, like `{ name: { $gt: 1 } }` on a string field. SQL compares values of different types, so these queries now run with the query matcher, like on the other storages.
- FIX SQLite RxStorage sorted documents with a missing field and documents with a `null` value in the same position when sorting by a nullable field. Missing fields are now sorted before `null` values, like on the other storages.
- FIX storage-worker: When the worker crashed, for example because its script could not be loaded, the pending calls never settled. They now reject and the next call starts a new worker.
- FIX (storage-worker) `getRxStorageWorker()` without a `mode` did not use the default mode `storage`, so all storages created with the same `workerInput` shared one worker. When `workerInput` was a function, a second storage whose function had the same source code (for example a closure over a different worker path) used the worker of the first storage and its own function was never called.
- FIX `getRxStorageWorker()` did not terminate the worker when the last storage instance was closed. Each closed storage leaked a running worker with its own thread and memory until the browser tab froze.
- FIX encryption-web-crypto: the `EN2` error for a too short string password did not contain the `passwordLength` parameter
- PERFORMANCE The IndexedDB, OPFS, filesystem and localstorage-meta-optimizer storages now select the first `skip + limit` documents with a bounded heap instead of sorting all matching documents when the query sort order is not covered by the used index.

### 17.7.2 (15 December 2026)

#

### RxDB Premium
- ADD (storage-sqlite) The query operators `$size`, `$type`, `$mod` and `$elemMatch` are now translated to SQL instead of being run in memory. Queries that use them no longer read and parse every pre-filtered row, and `count()` on these queries runs in SQL instead of being a slow count. `$type` is translated for `string`, `number`, `boolean`, `bool`, `null`, `object` and `array`. `$mod` is translated for integer arguments on fields with a `number` or `integer` schema. `$elemMatch` is translated for arrays of objects and arrays of scalar values. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX OPFS, filesystem-node and Expo filesystem storages failed to store attachments when the `hashFunction` of the database returned a digest that contains a slash, for example a base64 encoded SHA-256 hash.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): a call like `bulkWrite()` on a closed instance resolved and then crashed with the unhandled rejection `BroadcastChannel is closed`. It now rejects.
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) Multiple writes within the same write-run all wrote to `changes.json` at offset 0 instead of appending, which left invalid JSON on disk while the run was in flight. When the process was killed in that window, the database could no longer be opened (`SyntaxError: Expected ',' or ']' after array element in JSON`).
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When the process died during a cleanup after the index files were written but before the `changelog.txt` was emptied, the next start applied the changelog operations a second time on top of the already updated index files. This corrupted the index state (lost documents, duplicated rows with stale byte positions) and the next cleanup or read failed with `SyntaxError: Expected ',' or ']' after array element in JSON at position ...`. The changelog now starts with an epoch header and the index files remember the epoch and the amount of operations they already contain, so operations are never applied twice. Index and changelog files of older versions are still readable.
- FIX abstract-filesystem storages (OPFS, filesystem-node, Expo filesystem): `cleanup()` broke or lost documents when a later write had an older `_meta.lwt`, for example the replication meta documents.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `close()` did not close the `BroadcastChannel` of an instance with `multiInstance: true`, so every closed storage instance stayed in memory
- FIX storage-abstract-filesystem: a document whose primary key contains emojis was not found after reopen, so inserting the same primary key again created a duplicate
- FIX abstract-filesystem: a document that was inserted with `_deleted: true` (for example by the replication) was not stored
- FIX OPFS, Expo filesystem and Node filesystem storages: queries with a sort returned the documents in the wrong order (and wrong `limit`/`skip` pages) when more than 1000 documents had to be checked by the query matcher
- FIX (storage-abstract-filesystem) attachment data was lost when a removed attachment, or the attachment of a deleted document, was added again with the same data
- FIX abstract-filesystem storages (filesystem-node, OPFS, expo): a `bulkWrite()` that rejected (for example with `AT5`) caused an unhandled rejection, dropped the other writes of the same run, and on OPFS stopped all later reads and writes of the storage instance
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `remove()` kept the attachment files of the stored documents on disk
- FIX OPFS, filesystem-node and Expo filesystem storages did not delete the old attachment file from disk when `putAttachment()` replaced an existing attachment with new data.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): each read or write run added a subscriber to the internal task queue that was only removed with the next write or read, so an app that only reads kept adding subscribers until the next write
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When a deleted document was written again as not deleted, the index rows of the deleted state were not removed. After a `cleanup()` and a reopen of the storage, `findDocumentsById()` returned the deleted state instead of the newest one.
- FIX The memory-mapped storage and the filesystem based storages (Node.js filesystem, OPFS and Expo filesystem) replayed the last change event to every later subscriber of `changeStream()`, so for example a client that connected to the pull stream of an [RxServer](https://rxdb.info/rx-server.html) got an event of a write that happened before it connected.
- FIX `count()` of the SQLite, IndexedDB, Filesystem and Sharding RxStorages ignored the `skip` and `limit` of the query. The SQLite RxStorage also threw on `count()` with a `skip` or with `limit: 0`.
- FIX (encryption-web-crypto) With a nested encrypted path like `encrypted: ['assignee.email']`, reading a document wrote the decrypted value into the nested object owned by the underlying storage. On storages that return their own document objects (memory, memory-mapped) the stored encrypted value was replaced by the plain value, so the next read failed with `OperationError: The provided data is too small.` and the change event crashed with an unhandled rejection.
- FIX (encryption-web-crypto) an encrypted attachment with the id `__proto__` was dropped without an error, so `getAttachment().getData()` threw `attachment does not exist`
- FIX (storage-filesystem) A write whose `previous` document state was already purged by `cleanup()` removed the index row of another document.
- FIX flexsearch: after a reopen, an updated document could be found by an older value instead of its latest value
- FIX (flexsearch) `cleanup()` of a fulltext search, which also runs on `collection.cleanup()`, re-applied the old index rows of the removed `append` documents in a random order, so that updated documents were found by an older value and no longer by their latest value.
- FIX flexsearch: `close()` of a fulltext search did not close its internal collection, so the pipeline kept running and the in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3`
- FIX flexsearch: closing or removing the source collection of a fulltext search did not close its internal collection, so the search instance and its in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3` after the source collection was added again
- FIX flexsearch: deleted documents stayed in the fulltext index, so `find()` with a `limit` returned too few or no documents
- FIX flexsearch: a document was still found by its old text after it was updated so that `docToString()` returned an empty string
- FIX (flexsearch) `find()` returned the found documents in the order of the document cache instead of the order of their relevance. When only some of the found documents were in the document cache (for example after a reopen), the cached documents came first.
- FIX typings of `RxFulltextSearch.find()` of the flexsearch plugin: it returns RxDocuments, so methods like `patch()` and `remove()` can be called on the results without a cast
- FIX flexsearch: documents were missing from the fulltext search after reopen when the primary key of the collection had a small `maxLength`
- FIX the JSDoc of the `batchSize` setting of the IndexedDB RxStorage named a wrong default value
- FIX storage-indexeddb: `cleanup()` never finished when `getRxStorageIndexedDB()` was called with `batchSize: undefined`
- FIX storage-indexeddb: the schema of every created storage instance stayed in memory as long as the IndexedDB database was open, so closing and re-creating a collection made the memory grow
- FIX IndexedDB RxStorage: queries on an index of the `internalIndexes` (which has no primary key) skipped documents that had the same index value as the last document of a batch (#689)
- FIX IndexedDB RxStorage: queries and `cleanup()` threw a `NotFoundError` when a collection was reset or re-created with a schema of the same version that has more indexes
- FIX IndexedDB RxStorage ignored the `transactionDurability` setting and always used `relaxed` durability
- FIX (storage-indexeddb) Documents of a big `bulkWrite()` were not found and could be lost permanently when the transaction that moved them from the write-ahead log into the document store was aborted, for example when the page went into the back/forward cache.
- FIX (storage-localstorage-meta-optimizer) The localStorage key of the change stream of a database `foo` was the same key as the internal store data of a database named `changestream-foo`. Writes to `foo` overwrote that data and closing `foo` deleted it, so opening `changestream-foo` afterwards threw `TypeError: parsed.forEach is not a function` or lost its storage token and collection meta data.
- FIX localstorage-meta-optimizer `cleanup()` never removing deleted documents from the internal store
- FIX localstorage-meta-optimizer lost writes to the internal store when several browser tabs wrote at the same time, so collections were not migrated or removed and tabs had different storage tokens
- FIX storage-localstorage-meta-optimizer: each `remove()` of a database kept the removed internal store instance in memory because its subscription to the storage events was never closed
- FIX (storage-localstorage-meta-optimizer) A write to the internal store overwrote the documents that another browser tab had written before its storage event arrived, which could lose the storage token and the collection meta documents when two tabs started at the same time
- FIX tests of the logger and memory-mapped storage wrote a delete with a `previous` document that had another `_meta.lwt` than the stored document, which is a conflict since the storage conflict check also compares `_meta.lwt`
- FIX typings of the `settings` option of `wrappedLoggerStorage()` required all fields even though missing fields default to `true`
- FIX memory-mapped RxStorage: writes failed with a `409` conflict and were not persisted when a `cleanup()` had removed the newest block before the database was reopened
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX memory-mapped RxStorage: `cleanup()` waited for the next idle callback of the browser before it persisted the pending writes, which could delay it by up to 10 seconds. It now persists them directly, same as `close()` and `remove()`.
- FIX memory-mapped RxStorage: `cleanup()` kept the ids of the purged documents in memory, so every inserted and later purged document leaked memory on a long-lived collection
- FIX memory-mapped RxStorage: `close()` of a database instance threw after another instance with the same name was removed with `remove()`
- FIX memory-mapped RxStorage: `close()` and `remove()` waited up to 10 seconds for an idle main thread before persisting pending writes. They now persist pending writes directly.
- FIX memory-mapped RxStorage: `close()` kept the in-memory copy of all documents in the memory storage, so each open and close of a collection leaked memory
- FIX memory-mapped RxStorage: a document that was deleted while a `cleanup()` was running could come back after the database was reopened
- FIX (storage-memory-mapped) `addCollections()` threw `UT5` when the key-compression plugin wrapped the persistent storage of the memory-mapped storage and the schema had `keyCompression: true`. The in-memory instance got the uncompressed schema with `keyCompression: true`. Now the documents are kept uncompressed in memory and the blocks are stored compressed.
- FIX memory-mapped RxStorage: every persisted write kept promises in memory until the next `cleanup()` or `close()`, so a long-lived collection without the cleanup plugin leaked memory with each write
- FIX `findBestIndex()` of the query-optimizer measured no index and returned no `bestIndex` when `runs` was not set. `runs` is now optional with a default of `20`.
- FIX query-optimizer: `findBestIndex()` threw `EN3` for schemas with encrypted fields because the encryption password could not be passed. It now has a `password` input.
- FIX query-optimizer: `findBestIndex()` suggested indexes on optional boolean fields and on strings with a `maxLength` over 2048, which the dev-mode rejects with `SC38` and `SC42`. Without dev-mode, an index on an optional boolean field made queries like `{ done: false }` also return documents without the field.
- FIX query-optimizer: `findBestIndex()` threw `CI1` for queries with `$or`, `$and` or `$nor` in the selector
- FIX `findBestIndex()` of the query optimizer threw the error `SNH` when `testData` contained plain documents without a `_rev`
- FIX query-optimizer: `findBestIndex()` threw when a query had no `selector`
- FIX (query-optimizer) `findBestIndex()` threw a `TypeError` when a query used a field that cannot be indexed, like an array field, a string field without `maxLength`, or a number field without `minimum`, `maximum` and `multipleOf`. These fields are no longer used as candidate index fields. When a query has no indexable field, `bestIndex` is now the primary key index instead of `undefined`.
- FIX `findBestIndex()` of the query optimizer returned wrong indexes that contained `_deleted`, fields of indexes from the schema, duplicates, or empty arrays when multiple queries used the same field
- FIX Fastify and Koa RxServer adapters did not end an open event stream when the auth data of the client became invalid. Fastify threw an unhandled rejection with `ERR_HTTP_HEADERS_SENT` and kept the stream open, Koa emitted a `Premature close` error and aborted the response
- FIX the Fastify and Koa RxServer adapters ignored the `cors` of an endpoint. The Fastify adapter threw when an endpoint had its own `cors`, the Koa adapter used the last `cors` for all endpoints, and the server-sent events of the Fastify adapter allowed every origin.
- FIX Koa RxServer adapter threw when an existing Koa app was passed as `serverApp` to `createRxServer()`
- FIX `RxServerAdapterKoa.listen()` never settled and threw an uncaught `EADDRINUSE` error when the port was already in use. Now `server.start()` rejects with the listen error.
- FIX Koa RxServer adapter emitted a `Premature close` error on the Koa app when the server ended an open event stream, for example when the auth data of the client became invalid
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit could move the checkpoint of a shard over a document that was never returned, when a returned document was updated during the call. The replication then never pushed that document.
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit returned the changes in shard order instead of the oldest changes first. The replication then did not retry a document whose push cycle failed when it was not the newest change.
- FIX sharding RxStorage: getChangedDocumentsSince() skipped documents when the parent storage sorts the primary keys differently than JavaScript, for example SQLite with ids that contain emojis
- FIX sharding RxStorage: `changeStream()` emitted the events of one big `bulkWrite()` over multiple shards in several bulks that were not ordered by their writes. These events are now emitted in the order of their writes. [#10187](https://github.com/pubkey/rxdb/pull/10187)
- FIX storage-sharding: a closed or removed storage instance stayed in memory when the parent storage kept its change stream open, for example the memory RxStorage
- FIX the typings of the [Worker and SharedWorker RxStorage](https://rxdb.info/rx-storage-shared-worker.html) documented wrong defaults for `workerOptions`: `extendedLifetime` was documented with `[default=true]` but defaults to `false`, and `credentials` was documented to default to `omit` but defaults to `same-origin`, like in the browser's `Worker` and `SharedWorker` constructors
- FIX (storage-worker) `getRxStorageSharedWorker()` connected storages with the same `workerInput` but other `workerOptions` (like another `name`) to the shared worker of the first storage
- FIX (storage-sqlite) Queries with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in` or `$nin` on a field that has no `type` or a type list with `array`, like `type: ['array', 'null']`, did not match documents where one item of the array matches
- FIX (storage-sqlite) compared object values of `$eq`, `$ne`, `$in` and `$nin` by their JSON string, so the result depended on the order of the object keys.
- FIX (storage-sqlite) returned wrong results for queries on fields inside of an object without defined properties, for example when the field contains an array.
- FIX storage-indexeddb: `close()` now waits until all write transactions have completed. Before, the writes of the last `bulkWrite()` (like a new attachment) could be lost when the JavaScript context was gone directly after `close()`, which happened with the worker storage because it terminates the worker after closing.
- FIX IndexedDB RxStorage `count()` returned a wrong amount or threw when the query plan used an index on only the primary key, for example from `internalIndexes: [['id']]`.
- FIX (storage-indexeddb) With `multiInstance: false`, parallel `bulkWrite()` calls with more than 16 documents overwrote each other's WAL content, so whole batches were lost without an error. This dropped documents during schema migrations that needed three or more batches. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX (storage-indexeddb) In Safari and on iOS, a page that went into the back/forward cache while an IndexedDB transaction was open blocked the database in the next page, after a reload and in all other tabs, so `createRxDatabase()` and `removeRxDatabase()` hung until the cached page was closed. The storage now aborts its open transactions on `pagehide` with `persisted=true` and retries the aborted operations after the next `pageshow`. See [#7360](https://github.com/pubkey/rxdb/issues/7360)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)
- FIX (storage-localstorage-meta-optimizer) `getChangedDocumentsSince()` of the internal store skipped documents because the results were not sorted by `_meta.lwt` and primary key.
- FIX storage-sharding: `count()` always reported the `'fast'` mode, also when a shard counted slowly, so RxDB did not throw [`QU14`](https://rxdb.info/errors.html#QU14) for slow counts without `allowSlowCount`. It now reports `'slow'` when any shard counts slowly.
- FIX storage-sharding: When the `sharding.mode` of the schema was not set, all shards opened the same parent storage instance and queries returned every document multiple times. The mode now defaults to `'collection'`.
- FIX sharding RxStorage wrote the valid rows of other shards when `bulkWrite()` was rejected with `AT5` because of a new attachment without data. The whole write now rejects and nothing is written.
- FIX (storage-sqlite) Queries with `$eq` (or the `{ field: value }` shortcut), `$ne`, `$gt`, `$gte`, `$lt`, `$lte` and `$nin` on an array field like `{ tags: 'rxdb' }` compared the whole array instead of its items and returned no documents. Now they match when one item of the array matches, the same as the query matcher of the other storages. Queries on paths through an array like `'items.name'` are now run in memory so they return the correct result. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX SQLite RxStorage threw `Cannot read properties of null` when reading an empty attachment that was written with a driver that stores a zero-length BLOB as `NULL`, like wa-sqlite
- FIX (storage-sqlite) A query with an empty sub-selector inside `$or` or `$and`, for example `{ $or: [{ done: true }, {}] }`, threw `near ")": syntax error`. It now matches the same documents as the query matcher and the other storages.
- FIX (storage-sqlite) `$gte` and `$lte` with `null`, for example `{ note: { $gte: null } }`, did not match documents where the field is `null`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX (storage-sqlite) `$in` with `null` in its values did not match documents where the field is missing or `null`, for example `{ note: { $in: [null, 'x'] } }`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX SQLite RxStorage compared values of different types on fields with multiple types like `["string", "number"]` or `["number", "boolean"]`. A query like `{ $gt: 0 }` also matched strings, `true` was equal to `1`, and sorting mixed the types. Now these fields are queried and sorted like on the other storages.
- FIX (storage-sqlite) `$nin` did not match documents where the field is missing or `null`, and `$exists: true` did not match fields with the value `null` (`$exists: false` matched them instead). Both now behave the same as the query matcher and the other storages: `$nin` matches missing and `null` fields unless `null` is one of its values, and `$exists` checks for the field with `JSON_TYPE()` so a `null` value counts as existing. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) Queries with `$nor`, or with `$not` as a field operator, threw `cannot have selector operator on the top level $nor` at the top level of a selector and inside `$and`/`$or`. `$nor` is now translated to SQL as `NOT (a OR b)` and the field-level `$not` as `NOT (...)`, where a condition on a missing field counts as not matching, same as in the query matcher. Other unknown top-level operators no longer throw but fall back to in-memory filtering. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) When a query contained an operator that cannot be translated to SQL (like `$regex`, `$elemMatch`, `$size`, `$all`, `$type` or `$mod`), the whole WHERE clause was dropped and every row of the table was read, parsed and filtered in memory. Now only the untranslatable parts are left out and all other parts of the top-level selector (and of `$and`) still run in SQL, so the in-memory filter only has to check the pre-filtered rows. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) A `query()` or `count()` with an operator that is not translated to SQL (for example `$regex`) read the table in `LIMIT`/`OFFSET` batches. When a write committed between two batches, the offsets shifted, so a matching document was missing from the result and another one was returned twice. The batches are now read inside of one transaction.
- FIX SQLite RxStorage returned documents for queries with a value of another type than the field, like `{ name: { $gt: 1 } }` on a string field. SQL compares values of different types, so these queries now run with the query matcher, like on the other storages.
- FIX SQLite RxStorage sorted documents with a missing field and documents with a `null` value in the same position when sorting by a nullable field. Missing fields are now sorted before `null` values, like on the other storages.
- FIX storage-worker: When the worker crashed, for example because its script could not be loaded, the pending calls never settled. They now reject and the next call starts a new worker.
- FIX (storage-worker) `getRxStorageWorker()` without a `mode` did not use the default mode `storage`, so all storages created with the same `workerInput` shared one worker. When `workerInput` was a function, a second storage whose function had the same source code (for example a closure over a different worker path) used the worker of the first storage and its own function was never called.
- FIX `getRxStorageWorker()` did not terminate the worker when the last storage instance was closed. Each closed storage leaked a running worker with its own thread and memory until the browser tab froze.
- FIX encryption-web-crypto: the `EN2` error for a too short string password did not contain the `passwordLength` parameter
- PERFORMANCE The IndexedDB, OPFS, filesystem and localstorage-meta-optimizer storages now select the first `skip + limit` documents with a bounded heap instead of sorting all matching documents when the query sort order is not covered by the used index.

### 17.7.1 (15 December 2026)

- CHANGE rewrite the Flutter plugin: RxDB runs in QuickJS via `fjs` and stores data with the SQLite storage of the core via the Dart `sqlite3` package. Queries, observables, documents, local documents, schema migrations and replication handlers (pull, push, pull stream) are usable directly from Dart. A custom JavaScript bundle can switch the storage to the RxDB Premium SQLite storage with `startRxDBFlutterBridge({ storage })` and `createRxDatabase(jsBundleAsset: ...)`, and the `rxdb` Dart package is published to pub.dev on each release [#9209](https://github.com/pubkey/rxdb/pull/9209)
- FIX the Flutter plugin no longer worked because `flutter_qjs` and the LokiJS storage are not maintained anymore [#9209](https://github.com/pubkey/rxdb/pull/9209)

#

### RxDB Premium
- ADD (storage-sqlite) The query operators `$size`, `$type`, `$mod` and `$elemMatch` are now translated to SQL instead of being run in memory. Queries that use them no longer read and parse every pre-filtered row, and `count()` on these queries runs in SQL instead of being a slow count. `$type` is translated for `string`, `number`, `boolean`, `bool`, `null`, `object` and `array`. `$mod` is translated for integer arguments on fields with a `number` or `integer` schema. `$elemMatch` is translated for arrays of objects and arrays of scalar values. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX OPFS, filesystem-node and Expo filesystem storages failed to store attachments when the `hashFunction` of the database returned a digest that contains a slash, for example a base64 encoded SHA-256 hash.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): a call like `bulkWrite()` on a closed instance resolved and then crashed with the unhandled rejection `BroadcastChannel is closed`. It now rejects.
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) Multiple writes within the same write-run all wrote to `changes.json` at offset 0 instead of appending, which left invalid JSON on disk while the run was in flight. When the process was killed in that window, the database could no longer be opened (`SyntaxError: Expected ',' or ']' after array element in JSON`).
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When the process died during a cleanup after the index files were written but before the `changelog.txt` was emptied, the next start applied the changelog operations a second time on top of the already updated index files. This corrupted the index state (lost documents, duplicated rows with stale byte positions) and the next cleanup or read failed with `SyntaxError: Expected ',' or ']' after array element in JSON at position ...`. The changelog now starts with an epoch header and the index files remember the epoch and the amount of operations they already contain, so operations are never applied twice. Index and changelog files of older versions are still readable.
- FIX abstract-filesystem storages (OPFS, filesystem-node, Expo filesystem): `cleanup()` broke or lost documents when a later write had an older `_meta.lwt`, for example the replication meta documents.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `close()` did not close the `BroadcastChannel` of an instance with `multiInstance: true`, so every closed storage instance stayed in memory
- FIX storage-abstract-filesystem: a document whose primary key contains emojis was not found after reopen, so inserting the same primary key again created a duplicate
- FIX abstract-filesystem: a document that was inserted with `_deleted: true` (for example by the replication) was not stored
- FIX OPFS, Expo filesystem and Node filesystem storages: queries with a sort returned the documents in the wrong order (and wrong `limit`/`skip` pages) when more than 1000 documents had to be checked by the query matcher
- FIX (storage-abstract-filesystem) attachment data was lost when a removed attachment, or the attachment of a deleted document, was added again with the same data
- FIX abstract-filesystem storages (filesystem-node, OPFS, expo): a `bulkWrite()` that rejected (for example with `AT5`) caused an unhandled rejection, dropped the other writes of the same run, and on OPFS stopped all later reads and writes of the storage instance
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `remove()` kept the attachment files of the stored documents on disk
- FIX OPFS, filesystem-node and Expo filesystem storages did not delete the old attachment file from disk when `putAttachment()` replaced an existing attachment with new data.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): each read or write run added a subscriber to the internal task queue that was only removed with the next write or read, so an app that only reads kept adding subscribers until the next write
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When a deleted document was written again as not deleted, the index rows of the deleted state were not removed. After a `cleanup()` and a reopen of the storage, `findDocumentsById()` returned the deleted state instead of the newest one.
- FIX The memory-mapped storage and the filesystem based storages (Node.js filesystem, OPFS and Expo filesystem) replayed the last change event to every later subscriber of `changeStream()`, so for example a client that connected to the pull stream of an [RxServer](https://rxdb.info/rx-server.html) got an event of a write that happened before it connected.
- FIX `count()` of the SQLite, IndexedDB, Filesystem and Sharding RxStorages ignored the `skip` and `limit` of the query. The SQLite RxStorage also threw on `count()` with a `skip` or with `limit: 0`.
- FIX (encryption-web-crypto) With a nested encrypted path like `encrypted: ['assignee.email']`, reading a document wrote the decrypted value into the nested object owned by the underlying storage. On storages that return their own document objects (memory, memory-mapped) the stored encrypted value was replaced by the plain value, so the next read failed with `OperationError: The provided data is too small.` and the change event crashed with an unhandled rejection.
- FIX (encryption-web-crypto) an encrypted attachment with the id `__proto__` was dropped without an error, so `getAttachment().getData()` threw `attachment does not exist`
- FIX (storage-filesystem) A write whose `previous` document state was already purged by `cleanup()` removed the index row of another document.
- FIX flexsearch: after a reopen, an updated document could be found by an older value instead of its latest value
- FIX (flexsearch) `cleanup()` of a fulltext search, which also runs on `collection.cleanup()`, re-applied the old index rows of the removed `append` documents in a random order, so that updated documents were found by an older value and no longer by their latest value.
- FIX flexsearch: `close()` of a fulltext search did not close its internal collection, so the pipeline kept running and the in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3`
- FIX flexsearch: closing or removing the source collection of a fulltext search did not close its internal collection, so the search instance and its in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3` after the source collection was added again
- FIX flexsearch: deleted documents stayed in the fulltext index, so `find()` with a `limit` returned too few or no documents
- FIX flexsearch: a document was still found by its old text after it was updated so that `docToString()` returned an empty string
- FIX (flexsearch) `find()` returned the found documents in the order of the document cache instead of the order of their relevance. When only some of the found documents were in the document cache (for example after a reopen), the cached documents came first.
- FIX typings of `RxFulltextSearch.find()` of the flexsearch plugin: it returns RxDocuments, so methods like `patch()` and `remove()` can be called on the results without a cast
- FIX flexsearch: documents were missing from the fulltext search after reopen when the primary key of the collection had a small `maxLength`
- FIX the JSDoc of the `batchSize` setting of the IndexedDB RxStorage named a wrong default value
- FIX storage-indexeddb: `cleanup()` never finished when `getRxStorageIndexedDB()` was called with `batchSize: undefined`
- FIX storage-indexeddb: the schema of every created storage instance stayed in memory as long as the IndexedDB database was open, so closing and re-creating a collection made the memory grow
- FIX IndexedDB RxStorage: queries on an index of the `internalIndexes` (which has no primary key) skipped documents that had the same index value as the last document of a batch (#689)
- FIX IndexedDB RxStorage: queries and `cleanup()` threw a `NotFoundError` when a collection was reset or re-created with a schema of the same version that has more indexes
- FIX IndexedDB RxStorage ignored the `transactionDurability` setting and always used `relaxed` durability
- FIX (storage-indexeddb) Documents of a big `bulkWrite()` were not found and could be lost permanently when the transaction that moved them from the write-ahead log into the document store was aborted, for example when the page went into the back/forward cache.
- FIX (storage-localstorage-meta-optimizer) The localStorage key of the change stream of a database `foo` was the same key as the internal store data of a database named `changestream-foo`. Writes to `foo` overwrote that data and closing `foo` deleted it, so opening `changestream-foo` afterwards threw `TypeError: parsed.forEach is not a function` or lost its storage token and collection meta data.
- FIX localstorage-meta-optimizer `cleanup()` never removing deleted documents from the internal store
- FIX localstorage-meta-optimizer lost writes to the internal store when several browser tabs wrote at the same time, so collections were not migrated or removed and tabs had different storage tokens
- FIX storage-localstorage-meta-optimizer: each `remove()` of a database kept the removed internal store instance in memory because its subscription to the storage events was never closed
- FIX (storage-localstorage-meta-optimizer) A write to the internal store overwrote the documents that another browser tab had written before its storage event arrived, which could lose the storage token and the collection meta documents when two tabs started at the same time
- FIX tests of the logger and memory-mapped storage wrote a delete with a `previous` document that had another `_meta.lwt` than the stored document, which is a conflict since the storage conflict check also compares `_meta.lwt`
- FIX typings of the `settings` option of `wrappedLoggerStorage()` required all fields even though missing fields default to `true`
- FIX memory-mapped RxStorage: writes failed with a `409` conflict and were not persisted when a `cleanup()` had removed the newest block before the database was reopened
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX memory-mapped RxStorage: `cleanup()` waited for the next idle callback of the browser before it persisted the pending writes, which could delay it by up to 10 seconds. It now persists them directly, same as `close()` and `remove()`.
- FIX memory-mapped RxStorage: `cleanup()` kept the ids of the purged documents in memory, so every inserted and later purged document leaked memory on a long-lived collection
- FIX memory-mapped RxStorage: `close()` of a database instance threw after another instance with the same name was removed with `remove()`
- FIX memory-mapped RxStorage: `close()` and `remove()` waited up to 10 seconds for an idle main thread before persisting pending writes. They now persist pending writes directly.
- FIX memory-mapped RxStorage: `close()` kept the in-memory copy of all documents in the memory storage, so each open and close of a collection leaked memory
- FIX memory-mapped RxStorage: a document that was deleted while a `cleanup()` was running could come back after the database was reopened
- FIX (storage-memory-mapped) `addCollections()` threw `UT5` when the key-compression plugin wrapped the persistent storage of the memory-mapped storage and the schema had `keyCompression: true`. The in-memory instance got the uncompressed schema with `keyCompression: true`. Now the documents are kept uncompressed in memory and the blocks are stored compressed.
- FIX memory-mapped RxStorage: every persisted write kept promises in memory until the next `cleanup()` or `close()`, so a long-lived collection without the cleanup plugin leaked memory with each write
- FIX `findBestIndex()` of the query-optimizer measured no index and returned no `bestIndex` when `runs` was not set. `runs` is now optional with a default of `20`.
- FIX query-optimizer: `findBestIndex()` threw `EN3` for schemas with encrypted fields because the encryption password could not be passed. It now has a `password` input.
- FIX query-optimizer: `findBestIndex()` suggested indexes on optional boolean fields and on strings with a `maxLength` over 2048, which the dev-mode rejects with `SC38` and `SC42`. Without dev-mode, an index on an optional boolean field made queries like `{ done: false }` also return documents without the field.
- FIX query-optimizer: `findBestIndex()` threw `CI1` for queries with `$or`, `$and` or `$nor` in the selector
- FIX `findBestIndex()` of the query optimizer threw the error `SNH` when `testData` contained plain documents without a `_rev`
- FIX query-optimizer: `findBestIndex()` threw when a query had no `selector`
- FIX (query-optimizer) `findBestIndex()` threw a `TypeError` when a query used a field that cannot be indexed, like an array field, a string field without `maxLength`, or a number field without `minimum`, `maximum` and `multipleOf`. These fields are no longer used as candidate index fields. When a query has no indexable field, `bestIndex` is now the primary key index instead of `undefined`.
- FIX `findBestIndex()` of the query optimizer returned wrong indexes that contained `_deleted`, fields of indexes from the schema, duplicates, or empty arrays when multiple queries used the same field
- FIX Fastify and Koa RxServer adapters did not end an open event stream when the auth data of the client became invalid. Fastify threw an unhandled rejection with `ERR_HTTP_HEADERS_SENT` and kept the stream open, Koa emitted a `Premature close` error and aborted the response
- FIX the Fastify and Koa RxServer adapters ignored the `cors` of an endpoint. The Fastify adapter threw when an endpoint had its own `cors`, the Koa adapter used the last `cors` for all endpoints, and the server-sent events of the Fastify adapter allowed every origin.
- FIX Koa RxServer adapter threw when an existing Koa app was passed as `serverApp` to `createRxServer()`
- FIX `RxServerAdapterKoa.listen()` never settled and threw an uncaught `EADDRINUSE` error when the port was already in use. Now `server.start()` rejects with the listen error.
- FIX Koa RxServer adapter emitted a `Premature close` error on the Koa app when the server ended an open event stream, for example when the auth data of the client became invalid
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit could move the checkpoint of a shard over a document that was never returned, when a returned document was updated during the call. The replication then never pushed that document.
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit returned the changes in shard order instead of the oldest changes first. The replication then did not retry a document whose push cycle failed when it was not the newest change.
- FIX sharding RxStorage: getChangedDocumentsSince() skipped documents when the parent storage sorts the primary keys differently than JavaScript, for example SQLite with ids that contain emojis
- FIX sharding RxStorage: `changeStream()` emitted the events of one big `bulkWrite()` over multiple shards in several bulks that were not ordered by their writes. These events are now emitted in the order of their writes. [#10187](https://github.com/pubkey/rxdb/pull/10187)
- FIX storage-sharding: a closed or removed storage instance stayed in memory when the parent storage kept its change stream open, for example the memory RxStorage
- FIX the typings of the [Worker and SharedWorker RxStorage](https://rxdb.info/rx-storage-shared-worker.html) documented wrong defaults for `workerOptions`: `extendedLifetime` was documented with `[default=true]` but defaults to `false`, and `credentials` was documented to default to `omit` but defaults to `same-origin`, like in the browser's `Worker` and `SharedWorker` constructors
- FIX (storage-worker) `getRxStorageSharedWorker()` connected storages with the same `workerInput` but other `workerOptions` (like another `name`) to the shared worker of the first storage
- FIX (storage-sqlite) Queries with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in` or `$nin` on a field that has no `type` or a type list with `array`, like `type: ['array', 'null']`, did not match documents where one item of the array matches
- FIX (storage-sqlite) compared object values of `$eq`, `$ne`, `$in` and `$nin` by their JSON string, so the result depended on the order of the object keys.
- FIX (storage-sqlite) returned wrong results for queries on fields inside of an object without defined properties, for example when the field contains an array.
- FIX storage-indexeddb: `close()` now waits until all write transactions have completed. Before, the writes of the last `bulkWrite()` (like a new attachment) could be lost when the JavaScript context was gone directly after `close()`, which happened with the worker storage because it terminates the worker after closing.
- FIX IndexedDB RxStorage `count()` returned a wrong amount or threw when the query plan used an index on only the primary key, for example from `internalIndexes: [['id']]`.
- FIX (storage-indexeddb) With `multiInstance: false`, parallel `bulkWrite()` calls with more than 16 documents overwrote each other's WAL content, so whole batches were lost without an error. This dropped documents during schema migrations that needed three or more batches. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX (storage-indexeddb) In Safari and on iOS, a page that went into the back/forward cache while an IndexedDB transaction was open blocked the database in the next page, after a reload and in all other tabs, so `createRxDatabase()` and `removeRxDatabase()` hung until the cached page was closed. The storage now aborts its open transactions on `pagehide` with `persisted=true` and retries the aborted operations after the next `pageshow`. See [#7360](https://github.com/pubkey/rxdb/issues/7360)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)
- FIX (storage-localstorage-meta-optimizer) `getChangedDocumentsSince()` of the internal store skipped documents because the results were not sorted by `_meta.lwt` and primary key.
- FIX storage-sharding: `count()` always reported the `'fast'` mode, also when a shard counted slowly, so RxDB did not throw [`QU14`](https://rxdb.info/errors.html#QU14) for slow counts without `allowSlowCount`. It now reports `'slow'` when any shard counts slowly.
- FIX storage-sharding: When the `sharding.mode` of the schema was not set, all shards opened the same parent storage instance and queries returned every document multiple times. The mode now defaults to `'collection'`.
- FIX sharding RxStorage wrote the valid rows of other shards when `bulkWrite()` was rejected with `AT5` because of a new attachment without data. The whole write now rejects and nothing is written.
- FIX (storage-sqlite) Queries with `$eq` (or the `{ field: value }` shortcut), `$ne`, `$gt`, `$gte`, `$lt`, `$lte` and `$nin` on an array field like `{ tags: 'rxdb' }` compared the whole array instead of its items and returned no documents. Now they match when one item of the array matches, the same as the query matcher of the other storages. Queries on paths through an array like `'items.name'` are now run in memory so they return the correct result. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX SQLite RxStorage threw `Cannot read properties of null` when reading an empty attachment that was written with a driver that stores a zero-length BLOB as `NULL`, like wa-sqlite
- FIX (storage-sqlite) A query with an empty sub-selector inside `$or` or `$and`, for example `{ $or: [{ done: true }, {}] }`, threw `near ")": syntax error`. It now matches the same documents as the query matcher and the other storages.
- FIX (storage-sqlite) `$gte` and `$lte` with `null`, for example `{ note: { $gte: null } }`, did not match documents where the field is `null`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX (storage-sqlite) `$in` with `null` in its values did not match documents where the field is missing or `null`, for example `{ note: { $in: [null, 'x'] } }`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX SQLite RxStorage compared values of different types on fields with multiple types like `["string", "number"]` or `["number", "boolean"]`. A query like `{ $gt: 0 }` also matched strings, `true` was equal to `1`, and sorting mixed the types. Now these fields are queried and sorted like on the other storages.
- FIX (storage-sqlite) `$nin` did not match documents where the field is missing or `null`, and `$exists: true` did not match fields with the value `null` (`$exists: false` matched them instead). Both now behave the same as the query matcher and the other storages: `$nin` matches missing and `null` fields unless `null` is one of its values, and `$exists` checks for the field with `JSON_TYPE()` so a `null` value counts as existing. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) Queries with `$nor`, or with `$not` as a field operator, threw `cannot have selector operator on the top level $nor` at the top level of a selector and inside `$and`/`$or`. `$nor` is now translated to SQL as `NOT (a OR b)` and the field-level `$not` as `NOT (...)`, where a condition on a missing field counts as not matching, same as in the query matcher. Other unknown top-level operators no longer throw but fall back to in-memory filtering. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) When a query contained an operator that cannot be translated to SQL (like `$regex`, `$elemMatch`, `$size`, `$all`, `$type` or `$mod`), the whole WHERE clause was dropped and every row of the table was read, parsed and filtered in memory. Now only the untranslatable parts are left out and all other parts of the top-level selector (and of `$and`) still run in SQL, so the in-memory filter only has to check the pre-filtered rows. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) A `query()` or `count()` with an operator that is not translated to SQL (for example `$regex`) read the table in `LIMIT`/`OFFSET` batches. When a write committed between two batches, the offsets shifted, so a matching document was missing from the result and another one was returned twice. The batches are now read inside of one transaction.
- FIX SQLite RxStorage returned documents for queries with a value of another type than the field, like `{ name: { $gt: 1 } }` on a string field. SQL compares values of different types, so these queries now run with the query matcher, like on the other storages.
- FIX SQLite RxStorage sorted documents with a missing field and documents with a `null` value in the same position when sorting by a nullable field. Missing fields are now sorted before `null` values, like on the other storages.
- FIX storage-worker: When the worker crashed, for example because its script could not be loaded, the pending calls never settled. They now reject and the next call starts a new worker.
- FIX (storage-worker) `getRxStorageWorker()` without a `mode` did not use the default mode `storage`, so all storages created with the same `workerInput` shared one worker. When `workerInput` was a function, a second storage whose function had the same source code (for example a closure over a different worker path) used the worker of the first storage and its own function was never called.
- FIX `getRxStorageWorker()` did not terminate the worker when the last storage instance was closed. Each closed storage leaked a running worker with its own thread and memory until the browser tab froze.
- FIX encryption-web-crypto: the `EN2` error for a too short string password did not contain the `passwordLength` parameter
- PERFORMANCE The IndexedDB, OPFS, filesystem and localstorage-meta-optimizer storages now select the first `skip + limit` documents with a bounded heap instead of sorting all matching documents when the query sort order is not covered by the used index.

### 17.7.0 (14 December 2026)

- ADD the dbviewer plugin (beta): a database viewer devtool that mounts into any DOM element and lets you inspect and edit a running RxDatabase or a static `exportJSON()` dump. It ships a data grid with a Mango query bar and document drawer, a JSON view, a live activity map, and schema, explain, replication, changes, storage and cleanup panels. System collections like the internal store, local documents and RxState collections are listed view-only. The hosted viewer page can also pair with a database on another device over WebRTC via `connectRxDBViewer()`. Added testcases for the viewer helpers and the dump data source [docs](https://rxdb.info/db-viewer.html) [#8942](https://github.com/pubkey/rxdb/pull/8942)
- ADD `validate-ajv-standalone` plugin that validates with ajv validators precompiled at build time, so the ajv compiler is no longer part of the production bundle. ADD `createAjv()` to the `validate-ajv` plugin to create an ajv instance with the RxDB schema keywords and formats [#9281](https://github.com/pubkey/rxdb/pull/9281)
- ADD result window buffer for queries with a `skip` or `limit`. RxDB keeps some documents before and after the result window in memory, so documents that move into the window are taken from there instead of running the query again. By default it uses the recommended buffer sizes of event-reduce, set your own sizes with `eventReduce: { resultWindowBuffer: (query) => ({ skip, limit }) }`. `eventReduce: true` still works and uses the default options. The options are at `RxDatabase.eventReduceOptions`. [#9314](https://github.com/pubkey/rxdb/pull/9314) [event-reduce#582](https://github.com/pubkey/event-reduce/pull/582)
- ADD the `resetCollectionOnSchemaChange` setting to `createRxDatabase()`, which is only allowed in dev-mode. When enabled, a collection whose schema was changed without a new version number is no longer rejected with the error `DB6`. Instead the stored state of that collection is deleted and the collection is created empty with the new schema. This helps when switching between git branches that use different schemas [#9822](https://github.com/pubkey/rxdb/pull/9822)
- ADD `euclideanDistanceSquared()` to the vector plugin. It returns the same order as `euclideanDistance()` without computing the square root, so it can be used to sort vector search results
- ADD a second `conflictMode` parameter to `importJSON()` of the json-dump plugin for collections and databases. It defines what happens with documents of the dump that already exist: `skip` (default) keeps the existing documents and imports the others, `abort` throws the new error `JD4` before anything is written, `merge` overwrites the existing documents with the documents of the dump. Added testcases. [#9706](https://github.com/pubkey/rxdb/pull/9706)
- CHANGE (breaking) the WebMCP tool names now join the database name, the collection name and the schema version with a dot instead of an underscore, for example `rxdb_query_mydb.todos.0` instead of `rxdb_query_mydb_todos_0`. A dot cannot be part of a database or collection name, so two different collections no longer get the same tool names (before, database `a_b` with collection `c` and database `a` with collection `b_c` collided and the second registration failed in the middle with the error of the WebMCP registry). Stored or hardcoded tool names must be updated. FIX a second `registerWebMCP()` call for the same collection at the same registry now throws the RxError `WMCP2` before any tool is registered, a failed registration no longer leaves a part of the tools or the reserved names behind, the tools are also removed through `unregisterTool()` at registries that ignore the abort signal, and tools of someone else with the same names are no longer unregistered. [#9698](https://github.com/pubkey/rxdb/pull/9698)
- CHANGE The [DenoKV RxStorage](https://rxdb.info/rx-storage-denokv.html) is deprecated and will be removed in the next major version, because Deno Deploy shuts down and the development of the Deno runtime ends. [#9419](https://github.com/pubkey/rxdb/pull/9419) [Deno is joining Cloudflare](https://deno.com/blog/cloudflare)
- FIX memory leak: every change event that was emitted by `RxCollection.$`, `insert$`, `update$`, `remove$` or `RxDatabase.$` was kept in memory forever, including the full document data [#10029](https://github.com/pubkey/rxdb/pull/10029)
- FIX CouchDB replication stopped pulling when a batch of changes contained tombstones of documents that the client never had, so documents after them were not pulled [#10036](https://github.com/pubkey/rxdb/pull/10036)
- FIX MongoDB storage `findDocumentsById()` not finding documents when the primary key is `_id`, which made updates and removes of these documents fail with a `CONFLICT` error [#9316](https://github.com/pubkey/rxdb/pull/9316)
- FIX MongoDB RxStorage stored two documents with the same primary key and returned no conflict error when two storage instances inserted the same document in parallel. The primary key now has a unique index. A collection that already contains documents with the same primary key now fails to open with a MongoDB `DuplicateKey` (E11000) error until the duplicates are removed [#10205](https://github.com/pubkey/rxdb/pull/10205) [#10188](https://github.com/pubkey/rxdb/pull/10188)
- FIX NATS replication pull dropped the messages of a batch that arrived after the first one, so `awaitInitialReplication()` resolved with missing documents when the documents were large [#10035](https://github.com/pubkey/rxdb/pull/10035)
- PERFORMANCE `cosineSimilarity()` of the vector plugin computes the dot product and both magnitudes in a single loop instead of three `reduce()` passes, which makes it about 35% faster for 384-dimensional vectors
- PERFORMANCE Queries with a `limit` whose sort order is not covered by the used index now select the first `skip + limit` documents with a bounded heap instead of sorting all matching documents. This is used by the memory, localstorage, dexie, denokv, foundationdb and sqlite storages. Added the helpers `sortAndSliceDocuments()` and `createTopKDocumentsCollector()` to the core.
- PERFORMANCE Updated [event-reduce-js](https://github.com/pubkey/event-reduce) from `6.0.0` to `7.0.1`. Calculating and applying the EventReduce step for live queries is about **2.7x faster** (20k change events on 10 sorted queries: 830 to 916 ms before, 308 to 331 ms after) and the minified+gzipped bundle is 934 bytes smaller [#9289](https://github.com/pubkey/rxdb/pull/9289)
- ADD `onCancel` parameter to `RxReplicationState.awaitInSync()` and `awaitInitialReplication()` that defines whether the promise resolves, rejects with `RC_CANCELED` or stays pending when the replication is canceled or removed. Without the parameter both methods behave as before [#10165](https://github.com/pubkey/rxdb/pull/10165)
- FIX Appwrite replication failed on every retry to push a batch with updates of more than 25 documents, because the prefetch of the server state used the default list limit of 25 and, for bigger batches, a query string that was longer than the 4096 character limit of Appwrite [#10011](https://github.com/pubkey/rxdb/pull/10011)
- FIX the Dexie.js RxStorage accepted an index on a nested field like `assignee.name` where the field or one of its parent objects is not required. Documents without that field were missing from the results of queries that use the index, including `find()` and `count()` without a selector. The storage now throws `DXE1` for these schemas, same as for optional top-level index fields. Each part of the path of a nested index field must be in the `required` array of its parent object
- FIX documents whose primary key is the name of an `Object.prototype` member (`constructor`, `toString`, `hasOwnProperty`, `valueOf`, `__proto__`) are now replicated and migrated like any other document. Before, the replication never pushed or pulled such a document and emitted `TypeError: Cannot read properties of undefined (reading 'isResolvedConflict')` on `error$`, a schema migration failed with `DM4`, and a document with the primary key `__proto__` was skipped by the replication and lost in a schema migration without an error. The push of the Firestore, Google Drive, and Microsoft OneDrive replication had the same problem [#9849](https://github.com/pubkey/rxdb/pull/9849)
- FIX Google Drive and OneDrive replication removed the data of unchanged attachments from the stored document when another field of the document was pushed, so other clients could no longer pull the document [#10134](https://github.com/pubkey/rxdb/pull/10134)
- FIX a query with `null` in an `$eq`, `$gt`, `$gte`, `$lt` or `$lte` selector on an indexed field returned documents that do not match, for example `{ name: { $eq: null } }` returned all documents in the memory and localStorage RxStorage [#9895](https://github.com/pubkey/rxdb/pull/9895)
- FIX Google Drive live replication did not sync a write to other clients when the WebRTC connection to them was down, because the resync signal was only sent over WebRTC [#10037](https://github.com/pubkey/rxdb/pull/10037)
- FIX `incrementalModify()` wrote a new revision of the unchanged document after the modifier threw [#9234](https://github.com/pubkey/rxdb/issues/9234)
- FIX `incrementalUpsert()` and the incremental writes of an outdated RxDocument instance never settled when they ran together on a document that was re-inserted after `cleanup()` purged its tombstone. On the memory storage this blocked the JavaScript process. Added testcase. [#9919](https://github.com/pubkey/rxdb/pull/9919)
- FIX the schema migration lost the documents that an interrupted migration had already handled when the collection was then opened with a newer schema version, and `migrationNeeded()` stayed `true`
- FIX a query with `limit: 0` now returns zero documents everywhere, like in SQL databases. Before, `find()` by primary key (also with `$in`) and its live query ignored `limit: 0` and returned documents, and the query-builder dropped `limit(0)` when more building steps were chained. A negative `limit` now throws the new error `QU23` when the query is created, also without dev-mode. Before, it threw a plain `Error` of event-reduce on `exec()`, ended the process with an uncaught exception on live queries, or was ignored for queries by primary key
- FIX localStorage RxStorage `cleanup()` could purge a live document and throw on every later run when several documents were deleted in one bulk write and one of them was inserted again. The cleanup index now contains the primary key and is rebuilt once from the stored documents when data with the previous index layout is found
- FIX NATS replication failing for documents whose primary key contains chars that are not allowed in NATS subject tokens like `.`, `*`, `>` or whitespace, the id is now percent-encoded in the subject. Documents whose subject changes (ids with a `%`, or with a `*` or `>` inside the id like `a*b`) are moved to the new subject on their next write. Update all clients that replicate with the same stream at the same time, because older versions keep writing these documents to the old subject [#9343](https://github.com/pubkey/rxdb/issues/9343)
- FIX preact signals reactivity unsubscribed from the observable on the next garbage collection while the signal was still in use, and kept unused signals alive so they were never cleaned up
- FIX a query with `skip` returned too few documents after an already deleted document was written again, for example by `incrementalRemove()` on an outdated RxDocument [#10000](https://github.com/pubkey/rxdb/pull/10000)
- FIX replication of a collection with attachments could not push a local change of a pulled document with `AT4` when the pull handler returned the document without the `_attachments` field [#10025](https://github.com/pubkey/rxdb/pull/10025)
- FIX a replication `pull.modifier` or `push.modifier` that throws now cancels the replication instead of going on without the failed batch, so that no document is skipped. The error is emitted once on `error$` as `RC_PULL` or `RC_PUSH`, nothing of the failed batch is written or sent and no checkpoint is stored for it. Calling `replicateRxCollection()` again with the same `replicationIdentifier` and a fixed modifier continues from the last checkpoint and replicates the documents of the failed batch. This follows the previous change of the modifier error handling [#9480](https://github.com/pubkey/rxdb/pull/9480)
- FIX a `RxState.set()` call resolved but its value was missing from the state when the cleanup plugin merged the state operations at the same time [#9785](https://github.com/pubkey/rxdb/pull/9785)
- FIX `RxState.set()` was lost when its operation id was deleted by the cleanup of another instance (for example another browser tab) while the write was running [#10129](https://github.com/pubkey/rxdb/pull/10129)
- FIX storage wrappers with an asynchronous transformation of the documents, like the `attachments-compression` plugin, passed a later `bulkWrite()` to the storage before an earlier one, so that `getChangedDocumentsSince()` and an `RxPipeline` skipped the earlier write [#10133](https://github.com/pubkey/rxdb/pull/10133)
- FIX WebRTC replication did not reconnect a broken peer connection when the own peer id had changed on a reconnect to the signaling server, because the initiator role was taken from the time the connection was created [#10010](https://github.com/pubkey/rxdb/pull/10010)
- FIX the WebRTC replication corrupted attachments. The attachment `Blob` data was sent through `JSON.stringify()` and stored as `{}` on the other peer, so that reading the attachment threw `blob.slice is not a function`. The attachment data is now sent as base64 string like in the websocket replication. [#9930](https://github.com/pubkey/rxdb/pull/9930)
- FIX writes hung forever on a wrapped storage like key-compression, encryption or attachments-compression when a subscriber of the change stream unsubscribed while a change event was processed, for example when the live backup was canceled inside of a change event handler [#10033](https://github.com/pubkey/rxdb/pull/10033)
- FIX localStorage RxStorage lost writes and index entries when several browser tabs wrote to the same collection at the same time. Queries missed documents, parallel updates of one document were dropped without a conflict, and `cleanup()` could throw. Writes, `cleanup()`, and `remove()` now run inside a Web Lock when `multiInstance` is used [#10199](https://github.com/pubkey/rxdb/pull/10199)
- FIX `collection.remove()` kept the stored status of a finished schema migration. When the collection was added again with an older schema version and later migrated to the same version, `addCollections()` and `migratePromise()` resolved before any document was migrated, the collection was empty, and writes threw `COL25` until the migration finished in the background [#9998](https://github.com/pubkey/rxdb/pull/9998)
- FIX MongoDB replication reverted a document that was inserted again after its deletion was replicated, instead of pushing it to the server [#9934](https://github.com/pubkey/rxdb/pull/9934)
- FIX MongoDB replication did not remove a field on the server when the field was removed from the document on the client [#9935](https://github.com/pubkey/rxdb/pull/9935)
- FIX The MongoDB RxStorage reported an update as successful and emitted a change event without storing it, when another storage instance had changed the document between the read and the write. It now returns a `409` conflict error [#9929](https://github.com/pubkey/rxdb/pull/9929)
- FIX replication pushed an outdated document state over the master after a push conflict of the same document was resolved, when the replication was paused during a failing push and started again. The write of the other client was lost although the conflict handler had kept it [#10001](https://github.com/pubkey/rxdb/pull/10001)
- ADD a dev-mode check that throws the error `QU22` when a query contains a value that JSON cannot represent, like `NaN`, `Infinity`, `-Infinity`, `bigint`, a function or a `Date`, in its `selector`, `sort`, `skip`, `limit` or `index`. RxDB queries are JSON, so such values are not supported. Before, they were silently written as `null` or dropped, so that for example `{$gt: -Infinity}` and `{$gt: Infinity}` shared one cached `RxQuery` [#9713](https://github.com/pubkey/rxdb/pull/9713)
- FIX the ajv validator (`wrappedValidateAjvStorage`) rejected valid decimal values like `19.99` on fields with a decimal `multipleOf` like `0.01` with a `VD2` error. `createAjv()` now sets the ajv option `multipleOfPrecision` to `6` by default
- FIX re-inserting a removed document with an inline attachment stored the attachment data compressed twice when the attachments-compression plugin was used [#9945](https://github.com/pubkey/rxdb/pull/9945)
- FIX backup plugin wrote the `backup_meta.json` file in parallel when multiple collections were backed up, which could leave the file as invalid JSON so that all later backup runs failed [#9950](https://github.com/pubkey/rxdb/pull/9950)
- FIX reading `success` of a `bulkInsert()` result after another instance or a replication changed the inserted documents made `getLatest()`, `RxDocument.$` and `findOne()` by id return the old document state [#9999](https://github.com/pubkey/rxdb/pull/9999)
- FIX `myDatabase.remove()` did not notify the other instances of a `multiInstance` database. Their collections stayed open, returned the removed documents from the cache, and on some storages wrote them back into a re-created storage. Now the collections of the other instances are closed like after `collection.remove()` and their operations reject with `COL21`
- FIX re-inserting a removed document with an inline attachment stored the cipher text as attachment data when the attachments were encrypted. Storage wrappers like the encryption plugin now return the original write row in the errors of `bulkWrite()` [#9928](https://github.com/pubkey/rxdb/pull/9928)
- FIX `RxDocument.allAttachments$` did not emit when an existing attachment was replaced by `putAttachment()` with the same id and other content, so subscribers kept `RxAttachment` objects with the old digest and length
- FIX `replicateAppwrite()` ignored the push options `batchSize`, `modifier`, `initialCheckpoint` and `waitBeforePersist` [#10179](https://github.com/pubkey/rxdb/pull/10179)
- FIX attachments-compression: a compressed attachment could not be read after a schema migration when the new schema no longer compresses its type [#9974](https://github.com/pubkey/rxdb/pull/9974)
- FIX `replicationState.awaitDocumentPushed()` resolved when an older state of the document was pushed while the given state had not reached the server yet. Also the cancel handler of each call is now removed when the promise settles.
- FIX `database.backup()` with `attachments: true` threw `AT1` and `awaitInitialBackup()` never resolved when a collection has no `attachments` in its schema
- FIX `cancel()` of the backup plugin did not wait for the running persist, so a new backup on the same directory could read a half-written `backup_meta.json` and end the Node.js process with an uncaught `SyntaxError`
- FIX backup plugin: a failed backup run (for example when the backup directory is not accessible) stopped all later runs and caused unhandled promise rejections in live mode. Later runs now continue from the last checkpoint, `awaitInitialBackup()` rejects when the initial run fails instead of never resolving, and the errors are emitted on the new `RxBackupState.error$` observable
- FIX the backup plugin skipped a document that was written again while a backup run was in progress, so its `document.json` stayed outdated forever
- FIX the backup plugin kept every finished and canceled backup state in memory until the database was closed [#10174](https://github.com/pubkey/rxdb/pull/10174)
- FIX `RxStorageInstance.bulkWrite()` emitted an `INSERT` or `UPDATE` change event for a row with a new attachment without `data` and threw `ensureNotFalsy() is falsy` when that row was the only one of the write. `categorizeBulkWriteRows()` now throws the error `AT5` so that the whole `bulkWrite()` call rejects, no document of that write is stored and no event is emitted. No storage returns the per-document write error with status `510` any longer. Also `randomDelayStorage()` no longer rejects all later `bulkWrite()` calls with the error of one rejected `bulkWrite()` call [#9470](https://github.com/pubkey/rxdb/pull/9470)
- FIX `collection.cleanup()` and the automatic cleanup of collections and `RxState` never finished when a replication of the collection was canceled before its first sync cycle was done, because the cleanup kept waiting for `awaitInSync()` of the canceled replication
- FIX the cleanup plugin and the pipeline plugin called `RxDatabase.waitForLeadership()` without adding the leader-election plugin. With only the cleanup plugin added, the automatic cleanup never ran and ended in an unhandled promise rejection. With only the pipeline plugin added, `addPipeline()` rejected and later queries on the destination collection never resolved. Both plugins now add the leader-election plugin by themselves, like the replication plugins do [#9818](https://github.com/pubkey/rxdb/pull/9818)
- FIX a collection that was created by an `addCollections()` call which failed (for example with `DM4` from the `autoMigrate` migration) or which was still running when `database.close()` was called, was never closed, so its timeouts (like the 60 seconds wait of the cleanup plugin) kept the JavaScript process alive
- FIX memory leak where a closed or removed `RxCollection` and its cached documents stayed in memory until the `RxDatabase` was closed, because the document cache never unsubscribed from the database event stream and the collection getter on the database kept a reference to the first created collection instance
- FIX Google Drive and OneDrive replication: writes of a live push-only replication did not notify the other devices via WebRTC, so they were not pulled until the other device restarted [#10190](https://github.com/pubkey/rxdb/pull/10190)
- FIX the first write after `addCollections()` with `autoMigrate: false` could throw `COL25` even when there was nothing to migrate [#10022](https://github.com/pubkey/rxdb/pull/10022)
- FIX CouchDB replication failing with `responseJson.forEach is not a function` when CouchDB returns an error response. The push and the live pull now throw [`RC_COUCHDB_3`](https://rxdb.info/errors.html#RC_COUCHDB_3) with the HTTP status and the CouchDB error body, for example `illegal_docid` for primary keys that start with an underscore. The live pull stream no longer stops on an error response and runs a resync after a failed longpoll request so that no server changes are missed [#9406](https://github.com/pubkey/rxdb/pull/9406)
- FIX the live CouchDB replication skipped a server change forever when it happened after the checkpoint pull and before the first long polling request with `since=now` reached the server
- FIX CouchDB replication did not delete the local document and emitted `RC_PULL` with a schema validation error when the document was deleted on the CouchDB server with a `DELETE` request, because the tombstone from the `_changes` feed contains no document fields
- FIX `count()` now respects `skip` and `limit` on every RxStorage. In the past, the memory, Dexie.js and MongoDB storages ignored them and returned the number of all matching documents, while the localStorage storage applied them, and dev-mode threw `QU15`. Now `count({ selector, skip, limit })`, `count().skip()` and `count().limit()` return the same number as the equivalent `find()` query, the `QU15` error was removed and the typings of `count()` accept `skip` and `limit` [#10101](https://github.com/pubkey/rxdb/pull/10101)
- FIX CRDT plugin: `RxCollection.bulkRemove()` and `RxQuery.remove()` did not store the delete as CRDT operation, so the document became undeleted again on the next conflict resolution
- FIX `RxDocument.incrementalUpdate()` rejected with `CRDT2` on collections with CRDTs enabled while `update()` worked. It now stores the update as CRDT operation [#9907](https://github.com/pubkey/rxdb/pull/9907)
- FIX `insertCRDT()` of the CRDT plugin stored a plain `$set` of the calculated document instead of the given CRDT operation, so conditional inserts (`selector` with `ifMatch`/`ifNotMatch`) of multiple clients were merged to the wrong document state [#9498](https://github.com/pubkey/rxdb/pull/9498)
- FIX the CRDT plugin dropped one of two concurrent operations and reported both sides as equal when fork and master have the same storage token, for example when two collections of the same database are replicated with each other. Operations are now identified by `creator` and `time`
- FIX `RxDocument.patch()` and `incrementalPatch()` with an `undefined` value on a CRDT collection stored the operation as `$set` with an `undefined` value, which is lost when the operation is serialized, so the removed field came back after a conflict resolution and dev-mode threw `SNH` on the next write after a reopen. The field is now removed with a `$unset` operation. Added a testcase
- FIX CRDT plugin: inserting a document again after it was removed dropped its CRDT history, so a merge with another instance deleted the document again [#10016](https://github.com/pubkey/rxdb/pull/10016)
- FIX `RxDocument.remove()` and `incrementalRemove()` did not run the `preRemove` and `postRemove` hooks on collections with CRDTs enabled [#9908](https://github.com/pubkey/rxdb/pull/9908)
- FIX `update()` and `incrementalUpdate()` did not write a CRDT operation on a CRDT collection when the update plugin was added after the CRDT plugin. The CRDT plugin now adds the update plugin itself. [#9980](https://github.com/pubkey/rxdb/pull/9980)
- FIX `upsert()`, `bulkUpsert()` and `incrementalUpsert()` on an existing document of a CRDT collection replaced the CRDT operation history with a single operation, so the upsert was lost when the document was merged with the state of another client. The upsert now appends an operation to the existing history. Added testcases
- FIX the DenoKV RxStorage imported `PROMISE_RESOLVE_VOID` from the dev-only package `rxdb-old`, so `rxdb/plugins/storage-denokv` could not be resolved in projects that install RxDB. `npm run test:deps` now also checks the DenoKV plugin and fails when a checked plugin imports a devDependency
- FIX the dev-mode schema check now throws the error `SC46` in `addCollections()` when the schema has an index that contains an encrypted field. Before, the collection was created and the memory storage rejected every query with a plain `Error` while Dexie.js sorted by the ciphertext
- FIX on the Dexie.js RxStorage, `collection.remove()` and `resetCollectionOnSchemaChange` only cleared the documents and kept the IndexedDB database with its old object stores. When the collection was added again with a schema of the same version that has another primary key, queries threw a `NotFoundError`. The attachment data of the removed collection also stayed on disk. `remove()` of the Dexie.js storage instance now deletes the whole IndexedDB database [#9843](https://github.com/pubkey/rxdb/pull/9843)
- FIX `RxDocument.$`, `deleted$` and `get$()` emitted an older document state after a newer one when, with `multiInstance: true`, the event of another instance arrived after the event of a later own write to the same document (Dexie RxStorage)
- FIX Google Drive and Microsoft OneDrive replication with `attachments: false` reverted local changes of documents with attachments because every push was detected as a conflict [#9917](https://github.com/pubkey/rxdb/pull/9917)
- FIX the Google Drive and the Microsoft OneDrive replication handed WebRTC signaling messages that were written for another session to their own peer connection, so that a device often could not connect to the other devices again after a restart or with more than two devices [#9848](https://github.com/pubkey/rxdb/pull/9848)
- FIX `createRxDatabase()` accepted a duplicate database after a previous duplicate creation was rejected with `DB8`, while the first database with the same name and storage was still open
- FIX `exposeIpcMainRxStorage()` kept the storage instances and subscriptions of an Electron renderer open in the main process after the renderer was destroyed without closing its database [#10172](https://github.com/pubkey/rxdb/pull/10172)
- FIX attachments did not work with the electron IPC storage because the electron IPC cannot transfer `Blob` objects. ADD a CI job that runs the unit tests inside of a real electron app with the electron IPC storage (`npm run test:electron`) [#9951](https://github.com/pubkey/rxdb/pull/9951)
- FIX queries with `$elemMatch` and an operator-level `$not` like `{ tags: { $elemMatch: { $not: { $gte: 'a' } } } }` returned wrong documents because the operator values inside `$not` were wrapped into `$eq` [#9894](https://github.com/pubkey/rxdb/pull/9894)
- FIX attachments could not be read (`attachment does not exist`) when the encryption storage wrapper was wrapped around the attachments-compression storage wrapper [#9765](https://github.com/pubkey/rxdb/pull/9765)
- FIX Firestore replication pull ran in an endless loop and never pulled the remaining documents when more documents than the pull `batchSize` had the same server timestamp, because the checkpoint dropped the microseconds of the Firestore timestamp [#9988](https://github.com/pubkey/rxdb/pull/9988)
- FIX Firestore replication removed a schema field named `id` from pulled documents when `id` was not the primary key [#10012](https://github.com/pubkey/rxdb/pull/10012)
- FIX Firestore replication could not push local changes of a document whose Firestore document had an `id` field that is not part of the schema, because the push compared the server state with the `id` field and the pulled state without it [#10013](https://github.com/pubkey/rxdb/pull/10013)
- FIX Firestore replication did not remove a field on the server when the field was removed from the local document, because the push merged the changed fields into the stored document [#9918](https://github.com/pubkey/rxdb/pull/9918)
- FIX FoundationDB RxStorage `bulkWrite()` returned the same `409` conflict error twice, and `cleanup()` and `query()` could return a wrong result, when FoundationDB retried a transaction that conflicted with a parallel write [#10188](https://github.com/pubkey/rxdb/pull/10188)
- FIX `getLocal$()` emitted the removed local document as last value when the document was removed right after the subscription [#10140](https://github.com/pubkey/rxdb/pull/10140)
- FIX Google Drive and Microsoft OneDrive replication stopped pulling when more than `batchSize + 6` document files had the same modified time, so later documents never arrived [#10192](https://github.com/pubkey/rxdb/pull/10192)
- FIX Google Drive and OneDrive replication caused unhandled promise rejections that crash Node.js and Electron when a WebRTC signaling message could not be sent, for example while the network is down [#10191](https://github.com/pubkey/rxdb/pull/10191)
- FIX `pushQueryBuilderFromRxSchema()` of the GraphQL replication requested the fields of `ignoreOutputKeys` in the returned documents of the push mutation. These fields are not in the GraphQL type that `graphQLSchemaFromRxSchema()` generates, so the server rejected each push with a validation error [#9983](https://github.com/pubkey/rxdb/pull/9983)
- FIX `pullQueryBuilderFromRxSchema()`, `pullStreamBuilderFromRxSchema()` and `pushQueryBuilderFromRxSchema()` of the GraphQL replication generated invalid GraphQL queries for schemas with array fields. Arrays of primitives were requested with an empty selection set and arrays of objects were requested twice.
- FIX the GraphQL replication pulled only the first 20 documents per sync cycle when `pull.batchSize` was not set, because the `pull.queryBuilder` was called with the limit `20` while the replication protocol used the default batch size `100`. The `pull.queryBuilder` now gets the same batch size that the replication protocol uses
- FIX GraphQL replication opened one more websocket subscription for `pull.streamQueryBuilder` on each `start()` after `pause()`, so that each server change was delivered multiple times and `cancel()` did not close the websocket
- FIX `setHeaders()` of the GraphQL replication did not reach the websocket. With `pull.includeWsHeaders` the `connectionParams` and the query of the `pull.streamQueryBuilder` kept the headers from the start of the replication, so a reconnect after a token refresh was sent with the old token. Each new websocket connection now uses the current headers.
- FIX the GraphQL replication caused an unhandled promise rejection and skipped the documents of a websocket stream event when the event contained `errors` or when the `pull.responseModifier` threw. The error is now emitted on `error$` as `RC_STREAM` and the documents are pulled via a `RESYNC`.
- FIX GraphQL replication stored an outdated document state when an async `pull.responseModifier` took longer for an earlier stream event than for a later one [#9909](https://github.com/pubkey/rxdb/pull/9909)
- FIX `RxCollection.incrementalUpsert()` followed by `incrementalPatch()`, `incrementalModify()`, `incrementalUpdate()` or `incrementalRemove()` on the same RxDocument applied the document write first, so the upsert overwrote it. The incremental writes on one document now run in the order they were called. `upsert()` and `bulkUpsert()` add the update of a document that is already known to the same queue at call time, so they keep the call order too.
- FIX `incrementalUpsert()` of a removed document kept the attachments of the removed document, although their data was already deleted [#10004](https://github.com/pubkey/rxdb/pull/10004)
- FIX incremental writes (`incrementalPatch()`, `incrementalModify()`, ...) that were batched together with an invalid write to the same document have all been rejected with the error of that invalid write. Now only the write that fails on its own is rejected
- FIX `insert()`, `insertIfNotExists()`, `bulkInsert()`, `upsert()`, `bulkUpsert()` and `incrementalUpsert()` now accept `RxDocument` instances (also mixed with plain data in the bulk methods) and write the current data of the instance, same as `doc.toMutableJSON()`. Before, `insert()` and `insertIfNotExists()` allowed an `RxDocument` in their types but threw `DOC24` in dev-mode and stored a document without a primary key otherwise. Added testcases [#9529](https://github.com/pubkey/rxdb/pull/9529)
- FIX calling `waitForLeadership()`, `isLeader()` or `leaderElector()` for the first time after `RxDatabase.close()` made the closed database the leader, so that other instances of the same database never became leader and the broadcast channel was never closed
- FIX a database that was closing could still join the leader election through `waitForLeadership()`, `isLeader()` or the cleanup plugin, and then blocked a new database with the same name from becoming leader [#10034](https://github.com/pubkey/rxdb/pull/10034)
- FIX `patch()`, `modify()` and `incrementalRemove()` of a `RxLocalDocument` threw a `TypeError` and `patch()` wrote the patched fields outside of the `data` property. They now work on the `data` of the local document like `incrementalPatch()` and `incrementalModify()` and return the updated `RxLocalDocument`
- FIX `getLocal()` cached an older state of a local document as the latest state and `getLocal$()` emitted an older state after a newer one when another instance wrote the local document while the read from the storage was running
- FIX closed collections with `localDocuments: true` stayed in memory while the database was open, because the document cache of the local documents kept its subscription to the change stream of the database [#TODO](https://github.com/pubkey/rxdb/pull/10046)
- FIX the change stream of `rxStorageInstanceToReplicationHandler()` errored with 'attachment does not exist' when a later write removed or replaced an attachment before the event was processed, which crashed the websocket replication server and stopped the live pull of WebRTC and websocket replications [#10150](https://github.com/pubkey/rxdb/pull/10150)
- FIX `migratePromise()` and `addCollections()` with `autoMigrate` never settled when the database or collection was closed, or the migration state was canceled, while the schema migration was running. They now reject with the error `DM8`
- FIX `migrateStorage()` threw `Cannot assign to read only property` in dev-mode when the old database had read the documents with attachments before, because it changed the documents of the old storage [#10123](https://github.com/pubkey/rxdb/pull/10123)
- FIX the schema migration added an `_attachments: {}` field to the migrated `assumedMasterState` of the replication for collections without attachments, so that a push handler that compares the `assumedMasterState` with the server document reported a conflict for every document and the local change was dropped
- FIX the first local write after a schema migration whose strategy changed the data of an attachment was pushed with an assumed master state that contained the attachment data and the old length, which made the backend report a conflict and dropped the local change [#10131](https://github.com/pubkey/rxdb/pull/10131)
- FIX closing the collection or the database during a schema migration was stored as migration status `ERROR` with the "storage is closed" error, so that the next `migratePromise()` rejected with `DM4`. It also caused unhandled promise rejections and a `startMigration()` promise that never settled. A close during a migration now cancels the migration without storing an error
- FIX with `multiInstance: true`, the instance that does not run the schema migration itself resolved `addCollections()` and `migratePromise()` while writes on it still threw `COL25` for about 500 milliseconds, and it ran the migration code a second time after the leader had finished
- FIX the replication failed after a schema migration that added or removed encrypted fields, because the migrated replication meta data was stored with the encryption setting of the old schema [#10021](https://github.com/pubkey/rxdb/pull/10021)
- FIX the schema migration ran twice with `multiInstance: false` when `startMigration()` or `migratePromise()` were called more than once before the first call had started the migration, for example `startMigration()` followed by `migratePromise()` in the same tick. The migration strategies ran twice for each document, the migration status reported more handled documents than the total, and the memory storage threw an unhandled `removed already` rejection. These calls now share one migration run [#9827](https://github.com/pubkey/rxdb/pull/9827)
- FIX the schema migration plugin kept every closed or removed collection with a schema version above 0 in memory while the database stayed open, through an `onClose` handler of the database and the list of `RxDatabase.migrationStates()` [#10181](https://github.com/pubkey/rxdb/pull/10181)
- FIX `migrateStorage()` broke the attachments when it migrated from the previous major version. The old storage returns the attachment data as a base64 string, which was written to the new storage as if it was a `Blob`, so the migrated attachment had no `length` and its data could not be read [#9987](https://github.com/pubkey/rxdb/pull/9987)
- FIX `migrateStorage()` failed with `EN3` for collections with `encrypted` fields because the old storage instance was created without the database password
- FIX schema migration failed again with the stored error of a previous failed run: after a migration strategy has thrown, the next start with a fixed migration strategy made `addCollections()` and `migratePromise()` reject with the old `DM4` error while the migration ran in the background. The stored migration status is now reset to `RUNNING` when a migration run starts
- FIX nested objects and arrays inside of a schema `default` value were shared by reference between the schema and all inserted documents, so mutating them in a `preInsert` hook changed the defaults of later documents (or threw in dev-mode because the schema is frozen)
- FIX `cancel()`, `remove()`, `collection.close()` and `database.close()` never resolved on a replication with `live: false` while the pull or push handler kept failing
- FIX queries on an indexed `number` or `integer` field returned wrong results on the memory and localStorage storages when the query value was not a `multipleOf` step or was outside of `minimum`/`maximum`, like `{ age: { $lt: 4.5 } }` or `{ age: 11 }` with `maximum: 10`
- FIX indexed number fields with a `multipleOf` of `0.0000001` or smaller lost their decimals in the index string because the `multipleOf` is printed in exponent notation (`1e-7`), which led to wrong sort order and wrong `$gt`/`$lt` results on storages that use the custom index strings. Data that was stored with such a schema on a persistent storage has to be migrated to a new schema version to rebuild the index.
- FIX `RxPipeline.awaitIdle()` and reads on the destination collection no longer hang when `cleanup()` purged a deleted document of the source collection before the pipeline has processed it
- FIX `RxPipeline.awaitIdle()` and reads on the destination collection resolved before the source documents that existed when the pipeline was created were processed, when the leader election had not finished yet or the pipeline ran on a non-leader instance
- FIX a pending `awaitIdle()` of an RxPipeline and reads on the destination collection that waited for it never settled when the pipeline was closed before it had processed all documents, for example on an instance that is not the leader
- FIX the pipeline was not closed when its destination collection was closed, so `pipeline.awaitIdle()` never resolved after later writes to the source and a running handler batch was interrupted with `COL21`
- FIX RxPipeline ending permanently in its error state with `no flagged keys left` when more than 20 pipeline handlers run at the same time
- FIX a pipeline handler that reads from the destination collection after an awaited timer or request, or from deeply nested function calls, was blocked forever when the JavaScript engine has no async stack traces or cuts the stack trace at its frame limit
- FIX an observed query on the destination collection of an RxPipeline emitted partially processed data while the pipeline handler was running [#9985](https://github.com/pubkey/rxdb/pull/9985)
- FIX a closed `RxPipeline` stayed referenced by the `onClose` and `onRemove` handlers of its source and destination collections, so creating and closing pipelines on open collections kept every closed pipeline in memory [#TODO](https://github.com/pubkey/rxdb/pull/10045)
- FIX `remove()` and `bulkRemove()` used the data mutated by a `preRemove` hook as the previous document state, so that a removed document stayed in the index and was still returned by queries when the hook changed an indexed field
- FIX query-builder dropped the condition of an operator method like `size()`, `gt()` or `in()` that was chained on a field with an array shorthand value like `{ skills: ['x', 'y'] }`, and `eq()` on such a field did not replace the array value [#9923](https://github.com/pubkey/rxdb/pull/9923)
- FIX query-builder threw `unknown query operator name` when an operator method like `ne()`, `exists()` or `where({ ... })` was chained on a field with an object shorthand value like `{ other: { age: 5 } }`, and `eq()` on such a field did not replace the object value [#10103](https://github.com/pubkey/rxdb/pull/10103)
- FIX with `multiInstance: true`, a write of another instance (browser tab) was applied twice to a query when the query was executed between the write and the arrival of its change event. `count()` then returned `2` instead of `1` after an insert or `-1` after a remove, and `find()` results contained the same document twice
- FIX `RxQuery.exec()` did not resolve while other writes kept running on a slow storage, because the query was re-run without an upper bound each time a write happened during the storage query. The number of re-runs is now limited and the next run executes the full query again instead of using event-reduce.
- FIX a cached `RxQuery` returned and emitted the results of another query when the object that was passed to `find()` or `findOne()` was reused and mutated afterwards (for example in a paging loop that changes `skip`)
- FIX `findOne()`, `findByIds()` and `RxDocument.getLatest()` returned an outdated document state after a query ran while another instance wrote to the same documents [#9920](https://github.com/pubkey/rxdb/pull/9920)
- FIX queries on an indexed number field with a value that has a floating point error next to a step of the index precision, like `$gte: 0.1 + 0.2`, matched the wrong documents on the memory and localStorage storages [#10039](https://github.com/pubkey/rxdb/pull/10039)
- FIX queries with `$eq`, `$gt`, `$gte`, `$lt` or `$lte` and a value of another type than the indexed field, like `{ name: { $eq: 5 } }` on a string field, returned documents that do not match [#10092](https://github.com/pubkey/rxdb/pull/10092)
- FIX inserting a document that was deleted before kept the `_meta.lwt` of the first conflicting write attempt, so a write that ran in between had a newer `lwt` and checkpoint based consumers like the replication push could skip the re-inserted document
- FIX `useRxQuery()`, `useLiveRxQuery()` and `useRxDocument()` of the React plugin returned the result of the previous collection, query or `primaryKey` together with `loading: false` for one render after these inputs changed
- FIX `useReplicationStatus()` of the React plugin never cleared the `error`. The `error` of a failed pull or push handler call is now cleared when the retried call has succeeded and the replication is idle again. Other errors, and an `RxError` that was rejected by the push handler, are cleared when a later replication cycle has completed without an error. Also the hook returned the `error` and `lastSyncedAt` of the previous replication when the `replicationState` argument changed or became `null`
- FIX `useRxCollection()` of the React plugin kept returning the previous collection when the `name` changed to a collection that does not exist, and it never unsubscribed from `database.collections$`, so closing the collection of a previous name reset the hook to `null`
- FIX attachment data was not stored when a deleted document was inserted again with an attachment that had the same id and content as an attachment of the deleted document [#9924](https://github.com/pubkey/rxdb/pull/9924)
- FIX the remote storage handed out a storage instance that was being closed when a client opened a collection while the last other client closed it, so that all later calls of the new client failed
- FIX the remote RxStorage and the remote WebSocket storage stored a different `_rev` and `_meta.lwt` than the client wrote when the remote side was exposed from an `RxDatabase`. The exposed collection rewrote the revision of each write, so `doc.patch()` and other non-incremental writes on the client threw a `CONFLICT` error after the first write of a document [#10138](https://github.com/pubkey/rxdb/pull/10138)
- FIX `getRxStorageIpcRenderer()` storages with different keys shared one message channel when `mode` was left out or was `one`, so their requests went to the main process storage of the first key. Also the `mode` setting of `getRxStorageRemoteWebsocket()` and `getRxStorageIpcRenderer()` was required in the typings while the docs leave it out [#9837](https://github.com/pubkey/rxdb/pull/9837)
- FIX the remote storage kept a failed storage instance creation and a failed `messageChannelCreator()` call in its caches, so that each later `createRxDatabase()` or `addCollections()` call for the same name never resolved or failed with the old error
- FIX the remote storage with `mode: 'one'` caused an unhandled promise rejection in `getRxStorageRemote()` when the `messageChannelCreator()` call failed and kept the failed message channel, so that each later `createStorageInstance()` call failed with the old error
- FIX the remote RxStorage (also used by the WebSocket remote storage, Electron and the worker storages) stored the attachment data compressed twice when a deleted document was inserted again and the storage on the remote side was wrapped with the attachments-compression plugin. The write rows of failed writes are now the rows of the caller and not the rows that the remote side has transformed [#10116](https://github.com/pubkey/rxdb/pull/10116)
- FIX remote storage calls like `find()`, `insert()` and `close()` on the client never settled after the RxDatabase or RxCollection that is exposed with `exposeRxStorageRemote()` was closed on the remote side. These requests are now answered with the error `RM2` and `close()` resolves
- FIX the remote storage websocket server did not clean up after a client connection that dropped without calling `close()`, so the subscriptions of that connection leaked and the storage instance on the server was never closed
- FIX Remote WebSocket storages with the same url shared one connection, so a storage with other `headers` or WebSocket client options connected with the options of the first storage [#10009](https://github.com/pubkey/rxdb/pull/10009)
- FIX `RxDatabase.remove()`, `RxCollection.remove()` and `removeRxDatabase()` throwing `removed already ... plugin-local-documents-...` on the memory storage when the collection has an unfinished or failed schema migration, because the local documents storage of the collection was removed once per stored schema version
- FIX canceled replications stayed in memory when the database instance was not the leader and `waitForLeadership` was `true` [#10047](https://github.com/pubkey/rxdb/pull/10047)
- FIX `RxReplicationState.pause()` never resolved on a non-live replication (`live: false`) while a pull or push handler kept failing. `pause()` now resolves and stops the retries, the replication is not canceled, and a later `start()` continues the run and cancels the replication when it is in sync
- FIX the GraphQL, CouchDB, Google Drive, Microsoft OneDrive, Appwrite, Firestore, MongoDB, NATS, and Supabase replication now close their change stream on `pause()` and open a new one on `start()`. Before, the stream stayed open while the replication was paused. In all of them except GraphQL and Supabase, each `start()` after `pause()` also opened one more stream or long polling loop next to the open one. In the Supabase replication `start()` after `pause()` rejected [#9842](https://github.com/pubkey/rxdb/pull/9842)
- FIX replication skipped documents of the server when `pause()` was called during a running pull and an event of `pull.stream$` came in before, because the checkpoint of the stream event was stored although the checkpoint iteration had not finished
- FIX replication processed the events of the `pull.stream$` out of order when the async `pull.modifier` (or the loading of the attachments data) took longer for an earlier event than for a later one, so that an older document state could overwrite a newer one
- FIX `rxStorageInstanceToReplicationHandler().masterWrite()` returned conflicting master documents without the attachments data, so a push conflict on a document with attachments emitted a non-RxError on `error$` and the client never got the master state
- FIX the conflict documents returned by a replication `push.handler` did not run through the `pull.modifier`, so they were stored locally in the server format
- FIX replication did not push documents of a push batch that was interrupted by `pause()` when a later batch of the same initial sync succeeded after `start()` and stored its checkpoint
- FIX a replication `push.modifier` that mutates its input document changed the stored assumed master state, so that later master changes to that document were no longer pulled
- FIX `RxReplicationState.remove()` did not run the `cancel()` of the replication plugins, so the GraphQL WebSocket, the Firestore snapshot listener, the MongoDB change stream and other live stream resources stayed open after the replication state was removed
- FIX replication dropped a `RESYNC` (from `reSync()` or the `pull.stream$`) when it came in after a stream event while a pull was still running, so documents that were written on the server without an event were not pulled
- FIX replication dropped the `pull.stream$` event of a document that was pushed during a RESYNC (`start()` after `pause()`, `reSync()`), so the client never got the state that the server stored for its own write
- FIX replication: when `conflictHandler.resolve()` has thrown during a push, the up-checkpoint of a later push batch skipped the conflicting document, so it was never pushed or resolved again, also not after `reSync()` or a restart
- FIX a replication `pull.modifier` that throws left the pull of the replication stuck with an unhandled promise rejection and without emitting on `error$`. The error of a throwing `pull.modifier` or `push.modifier` is now emitted on `error$` as `RC_PULL` or `RC_PUSH`. Modifiers must not throw, so the failed batch is not retried [#9480](https://github.com/pubkey/rxdb/pull/9480)
- FIX the result window buffer of a query could contain the same document twice, or a document that should be skipped, when a write ran while the query was executed and the storage emitted the change event of that write only after the query had already returned the written document [#9381](https://github.com/pubkey/rxdb/pull/9381)
- FIX `RxQuery.exec()` on a query that is also observed via `.$` did not resolve in bounded time while other writes kept running on a slow storage. Each change event queued one more run of the query and the `exec()` had to wait for all of them. A queued call now uses the result of a run over the database that was started after the call was queued. [#9476](https://github.com/pubkey/rxdb/pull/9476)
- FIX `addState()` missed a write of another instance (browser tab) that happened while the state was loaded from the storage, so that the RxState never contained that value
- FIX `find().remove()` and `findByIds().remove()` threw a `COL20` error on a write conflict instead of the `CONFLICT` error that `RxDocument.remove()` and `findOne().remove()` throw
- FIX `RxState.set()` calls made in the same tick are persisted as one batch. A throwing modifier rejected the first call of that batch instead of its own call and dropped the writes of all other calls. Now only the call with the throwing modifier rejects and the other writes are stored.
- FIX the automatic cleanup of an RxState never ran again for all other databases of the JavaScript process when a database was closed or removed while the cleanup of its RxState was running. This happened on the remote RxStorage, where a call on a closed storage instance never settles. [#9791](https://github.com/pubkey/rxdb/pull/9791)
- FIX `RxState` restored an outdated state after a reload when `set()` was called while the cleanup merged the state operations, because the deleted operation documents were applied again on startup
- FIX the in-memory state of an `RxState` did not follow the storage when a replication of `myState.collection` overwrote or deleted operations documents, or inserted one with an id that was merged already, so `get()` and the observables returned another state than after a reload. The state is now built again from the storage after such a change. Added testcases for the replication of an `RxState` [#9816](https://github.com/pubkey/rxdb/pull/9816)
- FIX `RxState.set()` ran the modifier on a stale state and lost writes of other instances when `eventReduce: false` is set on a multiInstance storage with asynchronous cross-instance events. The state now loads operations that are not merged yet from the storage before it runs the modifiers and no longer overwrites operations that were merged during the write
- FIX `RxState.set()` and `RxDatabase.close()` never settled when another instance wrote to the same state while the database was closing. On a conflict, `set()` now merges the conflicting operations from the write error and retries with the next id, instead of waiting for a cross-instance change event that never arrives [#9628](https://github.com/pubkey/rxdb/pull/9628)
- FIX a non-incremental write (`patch()`, `modify()`, `update()`, `remove()`) on an outdated `RxDocument` instance overwrote a new document with the old data when the old document was removed, purged by `cleanup()` and inserted again with the same primary key. The new document starts again at the first revision, so the conflict check of the storages now also compares `_meta.lwt` and the write throws a `CONFLICT` error
- FIX `replication-supabase` pull failed with PostgREST `PGRST100` when the checkpoint primary key contained reserved characters like `(`, `)` or `,` [#9325](https://github.com/pubkey/rxdb/issues/9325)
- FIX Supabase replication push failed when the `deletedField` option was set, because the `_deleted` field was sent to the server and used in the update filter [#10163](https://github.com/pubkey/rxdb/pull/10163)
- FIX `RxDocument.update()`, `incrementalUpdate()`, `RxQuery.update()` and CRDT operations stored the objects of the update query (`$set`, `$push`, `$addToSet`) by reference, so that mutating such an object afterwards changed the document data (or threw in dev-mode because the object got frozen)
- FIX the WebMCP `changes` tool returned removed documents without the `_deleted` flag, so an AI agent could not distinguish them from live documents. Removed documents are now returned with `_deleted: true`.
- FIX `database.registerWebMCP()` registered the WebMCP tools also for the internal collection of an RxState, so an AI agent could insert, overwrite and delete the state operation documents. The internal RxState collection is no longer exposed.
- FIX the WebMCP `wait_changes` tool resolved when a local document of the collection was written although no document of the collection had changed, and it never settled when the collection was closed while the tool was waiting. It now ignores local document writes and rejects with `COL21` when the collection is closed.
- FIX the websocket replication client hung forever when the connection was lost while a pull or push request was pending. The request now rejects with `RC_WEBSOCKET_DISCONNECTED` so that the replication retries it after the reconnect. Also `RxReplicationState.cancel()` now closes the websocket instead of keeping a reconnecting socket open until the collection is closed, and the leftover `console.log()` calls in the error handler of the client have been removed
- FIX websocket replication: `awaitInSync()` never resolved when the replication was canceled while a request waited for the connection or for its answer [#10130](https://github.com/pubkey/rxdb/pull/10130)
- FIX the server of the WebSocket replication crashed with an unhandled promise rejection when a client sent invalid JSON, a request for an unknown collection or method, or when a handler threw. It now answers the request with an `error` response and keeps serving the connection
- FIX Google Drive and OneDrive replication failed on every retry to push an update of a document whose file was deleted on the drive. The document file is now created again. Also the transaction lock file is now released when a pull or push inside the transaction throws, so other clients no longer wait for the `transactionTimeout` [#10202](https://github.com/pubkey/rxdb/pull/10202)
- FIX GraphQL replication shared one websocket client between all replications to the same `url.ws`, so a replication with `pull.includeWsHeaders` or `pull.wsOptions` connected with the headers and options of another replication [#10007](https://github.com/pubkey/rxdb/pull/10007)
- FIX `incrementalUpsert()` and `insertCRDT()` read the document again through a cached query when their insert got a conflict because another instance had inserted the document. When the change event of the other instance had not arrived yet, `insertCRDT()` threw `QU10` and `incrementalUpsert()` retried the insert in a loop, which blocked the whole Node.js process with storages whose writes resolve within microtasks. Both now use the document from the conflict error [#10120](https://github.com/pubkey/rxdb/pull/10120)
- FIX localStorage RxStorage threw `SNH` and left broken indexes when a write had a `previous` document that the cleanup had already purged, for example `incrementalUpsert()` after `remove()` and `cleanup()` [#10100](https://github.com/pubkey/rxdb/pull/10100)
- FIX MongoDB replication stopped pulling forever when the connection to the server was lost during a pull, instead of emitting the error and retrying [#9938](https://github.com/pubkey/rxdb/pull/9938)
- FIX The NATS replication stopped a pull early and skipped documents when a document had multiple messages after the checkpoint, because every batch after the first one delivered the checkpoint message again and the messages were merged by primary key [#9933](https://github.com/pubkey/rxdb/pull/9933)
- FIX the checkpoint of an RxPipeline survived `destination.remove()`, so a pipeline that was created again with the same identifier on the re-created destination collection skipped the already processed source documents. Removing the destination collection now also removes the pipeline checkpoint, the same as `pipeline.remove()`
- FIX `RxDatabase.remove()` rejected with a closed storage error and did not remove the data when a collection of the database was the destination of an `RxPipeline` [#9912](https://github.com/pubkey/rxdb/pull/9912)
- FIX With `multiInstance: true`, the results of `find().$`, `find().exec()`, and `count().$` contained a document twice or with an outdated state when the event of a write from another instance arrived after the event of a later own write to the same document. The query now runs again over the storage when such an event arrives
- FIX the remote RxStorage (also used by the WebSocket remote storage, Electron and the worker storages) returned compressed bytes or threw on `getData()` of an attachment when the storage on the remote side was wrapped with the attachments-compression plugin. The digest that the remote storage stored was not set on the write rows of the client, so after the next write of the document its attachment data could no longer be read [#10116](https://github.com/pubkey/rxdb/pull/10116)
- FIX the conflict handler of a replication with a `push.modifier` got the `newDocumentState` and `assumedMasterState` in the output format of the push modifier instead of the local document format. A conflict handler that returned the `newDocumentState` wrote the push-modified document into the local collection [#9897](https://github.com/pubkey/rxdb/pull/9897)
- FIX replication stopped with an `attachment does not exist` error when a document with attachments was deleted, because the replication handler tried to read the attachment data of the deleted document [#9925](https://github.com/pubkey/rxdb/pull/9925)
- FIX When a replication was paused while one push batch was retried after a failed push handler call, the other batches of the same cycle that had already reached the backend were treated as not sent. After `start()` they were pushed again with the old `assumedMasterState`, so the backend reported a conflict for the client's own write and `conflict$` emitted it [#10132](https://github.com/pubkey/rxdb/pull/10132)
- FIX When a replication was paused while the push handler was running and the handler then resolved, the written documents were treated as not sent. After `start()` they were pushed again with the old `assumedMasterState`, so the backend reported a conflict for the client's own write and `conflict$` emitted it [#10002](https://github.com/pubkey/rxdb/pull/10002)
- FIX calling `pause()` and then `start()` on a replication while a push with multiple batches is in flight marked the documents of a not sent batch as pushed, so they never reached the server
- FIX replication push did not send the attachment data when a deleted document was inserted again with the same attachment, so the master lost the attachment data [#9937](https://github.com/pubkey/rxdb/pull/9937)
- FIX `RxReplicationState.remove()` rejected with a storage `closed` error and kept the replication meta data when it was called after `cancel()`
- CHANGE `RxReplicationState.start()` now throws the error `RC_START_CANCELED` when the replication was canceled or removed, instead of silently doing nothing [#9206](https://github.com/pubkey/rxdb/pull/9206)
- FIX `changeStream()` of storage wrappers with an asynchronous transformation of the documents, like the premium `encryption-web-crypto` plugin, emitted the event bulks out of order when one bulk took longer to transform than the next one [#10117](https://github.com/pubkey/rxdb/pull/10117) [#10158](https://github.com/pubkey/rxdb/pull/10158)
- FIX Supabase replication wrote all rows of realtime events into the collection and ignored the `pull.queryBuilder`, so rows that the query builder filters out were pulled in live mode [#10008](https://github.com/pubkey/rxdb/pull/10008)
- FIX the websocket replication corrupted attachments. The attachment `Blob` data was sent through `JSON.stringify()` and stored as `{}` on the other side, so that reading the attachment threw `blob.slice is not a function`. The attachment data is now sent as base64 string and restored to a `Blob` on the receiving side
- FIX `replicateWithWebsocketServer()` did not resolve while the websocket server was not reachable, so the app never got the `RxReplicationState` and could not observe `error$` or call `cancel()`. It now resolves without waiting for the first connection and the replication starts as soon as the server is reachable. Also the websocket replication client no longer crashes the Node.js process with an uncaught `WebSocket was closed before the connection was established` error when a connection attempt times out because the server accepts the TCP connection but does not answer the handshake, or when `cancel()` is called during a connection attempt [#9808](https://github.com/pubkey/rxdb/pull/9808)
- FIX `masterChangeStream$` of `rxStorageInstanceToReplicationHandler()` errored with `attachment does not exist` when a document with attachments was purged by the cleanup before its change event was processed. Also the websocket replication server and the WebRTC replication no longer crash the Node.js process when the change stream of the served collection errors. The change stream is subscribed again, the client gets a `RESYNC`, and the WebRTC replication emits the error on `error$` of the pool [#10204](https://github.com/pubkey/rxdb/pull/10204)
- ADD the dev-mode plugin now deep-freezes the nested objects of the documents that `bulkInsert()` and `importJSON()` (collection and database) have written, like it is done for `insert()` and `upsert()`, because RxDB does not clone the written data and a later mutation of the input could change the stored document. The input of rows that were rejected with a write error stays mutable [#9845](https://github.com/pubkey/rxdb/pull/9845)
- FIX With the CRDT plugin, `upsert()`, `bulkUpsert()`, and `incrementalUpsert()` on an existing document did not run in call order with the incremental writes of the RxDocument, so a following `incrementalPatch()` was overwritten by the earlier upsert [#9995](https://github.com/pubkey/rxdb/pull/9995) [#9699](https://github.com/pubkey/rxdb/pull/9699)
- FIX With the CRDT plugin, `upsert()`, `bulkUpsert()`, and `incrementalUpsert()` on an existing document ignored the inline `_attachments` and the `deleteExistingAttachments` option [#9996](https://github.com/pubkey/rxdb/pull/9996) [Inline attachments](https://rxdb.info/rx-attachment.html#inline-attachments-on-insert-and-upsert)
- FIX The dev-mode schema check treated the keys inside of an `example` value as field names and threw `SC1` or `SC40` for valid schemas, like `example: { 'dark-mode': { enabled: true } }` on an object field [#10006](https://github.com/pubkey/rxdb/pull/10006)
- FIX The dev-mode schema check no longer treats the keys inside of `default`, `enum`, `const` and `examples` values as field names. A schema with a default like `{ 'dark-mode': { enabled: true } }` or `{ theme: { default: 'light' } }` was rejected with `SC1` or `SC7`
- FIX dev-mode now throws `QU20` when a sort field uses the bracket notation like `foo.bar[3]`. Before, such a sort was silently ignored and the documents were returned in primary key order. Use the dot notation `foo.bar.3` instead [#9294](https://github.com/pubkey/rxdb/pull/9294)
- FIX `RxDocument.$$` and `RxLocalDocument.$$` passed the raw document data (including `_rev` and `_meta`) as initial value to the `reactivity` factory instead of the document instance that the type declares and that is emitted afterwards
- FIX `RxDatabase.addCollections()` on a closed database resolved with a collection that could never be closed and kept the JavaScript process alive. It now throws the error `DB15`
- FIX `putAttachmentBase64()` and `createBlobFromBase64()` stored wrong attachment data or threw `fetch failed` when the attachment `type` contained a comma or a `#`. The localStorage RxStorage returned the wrong data for such attachments on read
- FIX attachment ids that are names of `Object.prototype` members (`constructor`, `toString`, `hasOwnProperty`, `valueOf`, `__proto__`) now work like any other attachment id. Before, `getAttachment()` returned a broken RxAttachment instead of `null` for such an id that is not stored, an attachment with the id `__proto__` was dropped without an error, and the Dexie RxStorage returned keys that start with `__` (like the attachment id `__init__.py`) with a leading `|` [#9687](https://github.com/pubkey/rxdb/pull/9687)
- FIX backup plugin failed on every run when a document had the primary key `backup_meta.json` because its folder had the same path as the meta file of the backup [#9972](https://github.com/pubkey/rxdb/pull/9972)
- FIX backup plugin failed with `ENAMETOOLONG` on every run when the file name of a document id or attachment id was longer than 255 bytes. Such names are now shortened and get a hash of the full name appended [#9973](https://github.com/pubkey/rxdb/pull/9973)
- FIX closing a database that has an `RxState` while the cleanup plugin is active caused an unhandled promise rejection with the error `COL21`
- FIX cleanup plugin started a `runEach` timer on a closed or removed collection when a collection with the same name was added again and written to, which kept the Node.js process alive after `close()` [#9979](https://github.com/pubkey/rxdb/pull/9979)
- FIX calling `RxCollection.close()` multiple times without awaiting ran the close logic multiple times, which emitted the `CLOSED` event on `RxDatabase.collections$` more than once and closed the storage instance twice
- FIX typings of `RxConflictHandler.resolve()` required a `Promise`, so a typed conflict handler that returns the resolved document directly, like the default conflict handler and the examples in the docs, did not compile [#10135](https://github.com/pubkey/rxdb/pull/10135)
- FIX the exported CouchDB types: `CouchChangeRow.changes[].rev` was typed as the string literal `'string'` instead of `string`, and `CouchBulkDocResultRow.error` only allowed `'conflict'` instead of any CouchDB error name
- ADD a dev-mode check that throws the error `QU21` when `remove()`, `patch()`, `modify()`, `update()` or one of their incremental variants is called on a `count()` query. The result of a count query is a number, so there are no documents to change. Without dev-mode such a call still throws a raw `TypeError` or resolves with `null` [#9705](https://github.com/pubkey/rxdb/pull/9705)
- FIX `insert()` and `bulkInsert()` on a collection with the CRDT plugin wrote the schema default values and the `crdts` field into the object passed by the caller and failed when that object was frozen. The document data is now cloned before the CRDT operations are added
- FIX `RxDocument.modify()` and `incrementalModify()` on a CRDT collection threw `CRDT4` and `CRDT2` synchronously instead of returning a rejected promise, so `doc.modify(fn).catch()` could not handle the error. Added a testcase
- FIX `RxDatabase.getLocal$()` emitted the unchanged local document again each time a local document with the same id was written on one of the collections of the database
- FIX `createRxDatabase()` kept an entry for each database name in memory after the database was closed or removed [#10048](https://github.com/pubkey/rxdb/pull/10048)
- FIX the database viewer evaluated selectors and sort differently in dump mode and on the system collections than on live collections (`$regex` with `$options`, `null` comparisons, `$ne` on arrays, `$size`, `$elemMatch`, `$not`, `$mod`, `$type`, missing values in the sort). Both now use the query matcher and sort comparator of the RxDB core
- FIX typings of the dbviewer plugin: `mountRxDBViewer()`, `connectRxDBViewer()` and the other exported functions rejected a database with typed collections like `RxDatabase<{ todos: RxCollection<TodoDocType> }>`, and the `parent` option rejected the `HTMLElement | null` that `document.getElementById()` returns [#9838](https://github.com/pubkey/rxdb/pull/9838)
- FIX the relaxed selector syntax of the database viewer kept the escapes `\\` and `\"` literally inside single quoted strings, so `{ name: { $regex: '^\\d+$' } }` matched different documents than the same selector with double quotes. Single quoted strings now resolve `\\`, `\'` and `\"`. Any other backslash, like in `{ name: { $regex: '\bLearn\d+' } }`, stays a literal backslash, so a regex works as typed.
- FIX `deepEqual()` treated equal objects as different when they contain a field named `constructor`, so a collection whose schema has a property named `constructor` could not be opened a second time on the memory storage in dev-mode
- FIX `deepEqual()` threw `a.valueOf is not a function` when a compared object had a data field named `valueOf` or `toString`, which made `RxDocument.get$()` emit an error for nested objects with such fields
- FIX DenoKV RxStorage `cleanup()` returned `true` after purging one batch, so `RxCollection.cleanup()` kept deleted documents when there were more than `batchSize` of them [#10128](https://github.com/pubkey/rxdb/pull/10128)
- FIX typings of the DenoKV RxStorage: with `strict` TypeScript, `createRxDatabase({ storage: getRxStorageDenoKV() })` did not compile [#10136](https://github.com/pubkey/rxdb/pull/10136)
- FIX `RxDocument.get$()`, `get$$()` and the nested `$` accessors threw `DOC4` in dev-mode when they observed a field inside an object of the schema that has no defined `properties` or sets `additionalProperties`, while the same call worked without dev-mode [#9940](https://github.com/pubkey/rxdb/pull/9940)
- FIX `RxDocument.get$()`, `get$$()` and the nested `$` accessors threw `DOC4` in dev-mode when they observed a field of an object that has `properties` and matches its `patternProperties`, while the same call worked without dev-mode [#9991](https://github.com/pubkey/rxdb/pull/9991)
- FIX dev-mode schema check threw a plain `TypeError` instead of the `SC21` RxError when `indexes` contains a field that is not defined in the schema `properties`
- FIX dev-mode accepted a schema `version` that is not an integer (like `1.5`, `NaN`, or `Infinity`), which then threw a plain `RangeError: Invalid array length` instead of the `SC11` error
- FIX in dev-mode, an insert or upsert with a primary key that is not allowed (`DOC20`, `DOC21`, `DOC22`, `DOC23`) threw the error but stored the document anyway, and `bulkInsert()` stored it without an error, so that each later query that returned it threw. The primary key is now checked before the write and nothing is stored [#9856](https://github.com/pubkey/rxdb/pull/9856)
- FIX dev-mode allowed an encrypted field in the fields of a composite primary key, which stored its value in plain text in the primary key. It now throws `SC47` [#10176](https://github.com/pubkey/rxdb/pull/10176)
- FIX The dev-mode schema check threw `SC26` when a `default` or `enum` value contained an object with an `index` key, like `default: { index: 1 }` on an object field [#9990](https://github.com/pubkey/rxdb/pull/9990)
- FIX Dexie.js RxStorage `query()` and `count()` threw a `NotFoundError` when the query plan used an `internalIndexes` entry with a single field, for example `['id']` or `['dueAt']` [#10099](https://github.com/pubkey/rxdb/pull/10099)
- FIX Google Drive and Microsoft OneDrive replication kept reading signaling messages and creating WebRTC peers on `visibilitychange` after the replication was canceled [#10031](https://github.com/pubkey/rxdb/pull/10031)
- FIX `addCollections()` left the collection meta document and the storage instance behind when the creation of the collection failed after the storage instance was created (for example with `COL17`), so that adding the collection again with an adjusted schema threw `DB6`
- FIX `findByIds()` with an id that is given multiple times kept returning the document after it was deleted
- FIX `findByIds().$` emitted the same result again, with the documents in a different order, after a write that did not change the result. This happened with `eventReduce: false` and after more writes than the change event buffer contains
- FIX `getLocal$()` emitted the same state of a local document more than once when the document was written right after the subscription, or when another instance wrote the document several times in a row [#9844](https://github.com/pubkey/rxdb/pull/9844)
- FIX Google Drive replication skipped a WebRTC signaling message when another message of the same sender was created in the same millisecond and read in an earlier poll, because the message id was parsed from the wrong part of the file name
- FIX `graphQLSchemaFromRxSchema()` built the `documents` of the pull result from the input schema, so with `ignoreInputKeys` the generated pull and stream queries requested a field that was not in the schema [#9984](https://github.com/pubkey/rxdb/pull/9984)
- FIX `pullQueryBuilderFromRxSchema()`, `pullStreamBuilderFromRxSchema()` and `pushQueryBuilderFromRxSchema()` of the GraphQL replication created a query with an empty selection set (`meta { }`), which is a GraphQL syntax error, when the schema contains an object field without `properties`. Such a field is now selected as a leaf field
- FIX `graphQLSchemaFromRxSchema()` threw an error of the `get-graphql-from-jsonschema` dependency when the schema contains a `type` list like `['string', 'null']`. A `type` list with `null` now creates a nullable GraphQL field. ADD a dev-mode check that throws the RxError `GQL5` with the collection and the field path when a field has no GraphQL type (an object without `properties`, an array without `items`, a field without `type`).
- FIX queries on an indexed string field returned wrong results when a document value or a query value contained the character `U+FFFF`, which the query planner uses as the `INDEX_MAX` marker
- FIX the TypeScript types of `insert()`, `bulkInsert()`, `upsert()`, `bulkUpsert()` and `incrementalUpsert()` rejected the documented inline `_attachments` array
- FIX the `INSERT` change event of a document that is inserted again after it was deleted had `previousDocumentData: null` instead of `undefined` like every other `INSERT` event and like the `RxChangeEventInsert` type declares
- FIX `importJSON()` threw `JD2` for a dump of the same schema when the importing database used a different `hashFunction`. `importJSON()` no longer compares the schema hash of the dump with the schema of the collection. Use a schema validator to reject documents that do not match the schema [#9977](https://github.com/pubkey/rxdb/pull/9977)
- FIX key-compression did not decompress a field after a reopen when the name of the primary key was equal to a generated compressed key like `c`, by updating `jsonschema-key-compression` to `2.1.0` [#10020](https://github.com/pubkey/rxdb/pull/10020)
- FIX live `backup()` did not write the documents of collections that were added after `backup()` was called [#10015](https://github.com/pubkey/rxdb/pull/10015)
- FIX `insertLocal()` on an existing id and `RxLocalDocument.remove()` on an outdated document instance rejected with the plain storage write error object instead of an `RxError` with the code `CONFLICT`
- FIX the type of `RxLocalDocument.isLocal` declared a method `isLocal()` while the runtime has a property, so the type-correct call `localDoc.isLocal()` threw `isLocal is not a function`. The type is now `readonly isLocal: true`. The local documents docs no longer show the non-existing `set()` and `save()` methods
- FIX `getLocalStorageMock()` of the localStorage RxStorage made `changeStream()` of other storage instances emit each event bulk twice [#10118](https://github.com/pubkey/rxdb/pull/10118)
- FIX `RxMigrationState.getStatus()` and new subscribers of `RxMigrationState.$` could get an outdated `RUNNING` status after `migratePromise()` had already resolved with `DONE` [#10186](https://github.com/pubkey/rxdb/pull/10186)
- FIX The MongoDB RxStorage threw `Identical index already exists` when the schema had an index on only the primary key, for example in `internalIndexes` [#10109](https://github.com/pubkey/rxdb/pull/10109)
- FIX Reading a nested data key that ends with `_` or `$` from a free-form object field of an RxDocument (for example `doc.meta.user_` or `doc.meta.price$`) threw `DOC5` or returned an Observable instead of the stored value. The same happened when calling `JSON.stringify()` or spreading the nested object. The `fieldName$`, `fieldName$$` and `fieldName_` accessors now only apply when the object has no data key with that exact name.
- FIX nested property access on an `RxDocument` returned `undefined` (or the value of another path) for a key that contains `.`, `[` or `\` and holds an object, for example `doc.meta['a.b']` on a free-form object field
- FIX nested property access of an RxDocument returned the parent object instead of the value of an empty key `''` inside of a free-form object, which made `JSON.stringify()` of that object throw [#10137](https://github.com/pubkey/rxdb/pull/10137)
- FIX Microsoft OneDrive replication skipped a WebRTC signaling message when another message was created in the same millisecond and read in an earlier poll, because the message id was parsed from the wrong part of the file name [#9848](https://github.com/pubkey/rxdb/pull/9848)
- FIX the observable getter `myDocument.field$` of an optional field was typed as possibly `undefined`, although the getter exists for every top-level field [#9828](https://github.com/pubkey/rxdb/pull/9828)
- FIX `patch()` and `incrementalPatch()` of `RxDocument` and `RxLocalDocument` kept a field with the value `undefined` instead of removing it, so the z-schema validator rejected the write with `VD2` [#10024](https://github.com/pubkey/rxdb/pull/10024)
- FIX the TypeScript types declared `RxDocument.$emit()`, also on `RxLocalDocument`, which does not exist at runtime, so the type-correct call `myDocument.$emit()` threw `$emit is not a function` [#9814](https://github.com/pubkey/rxdb/pull/9814)
- FIX the TypeScript types declared `RxDocument.set()`, `RxDocument.save()` and `RxAttachment.rev` which do not exist at runtime, and `insertCRDT()` was typed to return a document instead of a `Promise`
- FIX the `RxDocument` type did not know the population getters with the underscore suffix like `myDocument.subtasks_`, so the documented call did not compile in TypeScript [#9819](https://github.com/pubkey/rxdb/pull/9819)
- FIX the TypeScript type of `preInsert` hooks declared the `RxCollection` as second parameter although the hooks are called with the document data only, so a typed hook that used it threw a `TypeError` on every insert. The type no longer declares a second parameter [#9582](https://github.com/pubkey/rxdb/pull/9582)
- FIX a query with an `undefined` primary key value in the selector, like `find({ selector: { id: undefined } })`, threw a raw `TypeError` instead of the dev-mode error `QU19`
- FIX `putAttachment()` and `putAttachments()` rejected with a `TypeError` when a later write of the same incremental write batch removed the attachment again
- FIX the query-builder plugin dropped all arguments after the first one, so `query.mod('age', 2, 0)` threw `MQ5` and `query.where('age').mod(2, 0)` created an invalid `$mod` selector. The `mod()` typings now also allow the documented `mod([divisor, remainder])` form
- FIX query-builder plugin: `exists()`, `mod()` and `elemMatch()` on a field that already has a shorthand equality value in the selector threw a raw `TypeError` (or dropped a falsy value like `0`). They now convert the value to `$eq` like `gt()` and `in()` do. Merging a `null` value with `where()` no longer throws a `TypeError`.
- FIX the typings of the query-builder plugin did not match the runtime: `RxQuery` had no `size()` method, so the documented `.where('tags').size(2)` did not compile, and `NoSqlQueryBuilder` still declared the removed `all()` method, so `createQueryBuilder().where('tags').all(['foo'])` compiled and threw `all is not a function`, and `RxQuery.regex()` required `$options` in the object form although it is optional at runtime and in MongoDB [#9815](https://github.com/pubkey/rxdb/pull/9815)
- FIX queries by primary key and `findByIds().$` emitted the same result twice when `liveQueryUpdateThrottleTime` grouped writes that cancel each other out, like the insert and the delete of the same document
- FIX `useRxQuery()` and `useLiveRxQuery()` of the React plugin crashed with a changed order of React hooks when the `collection` option switched between a collection name and a collection instance
- FIX React `useRxCollection()` kept returning the closed collection after `database.close()`, also for `useRxQuery()` and `useLiveRxQuery()` with a collection name [#10038](https://github.com/pubkey/rxdb/pull/10038)
- FIX `reactivity-vue` triggered each Vue ref two times per emitted value, so `flush: 'sync'` watchers ran twice, the second time with the new value as old value [#10139](https://github.com/pubkey/rxdb/pull/10139)
- FIX the remote WebSocket storage crashed with an uncaught `TypeError` when the client options of `getRxStorageRemoteWebsocket()` contained `headers`, because the auth message of the WebSocket replication was sent and it read the name of a collection that does not exist there. [#9931](https://github.com/pubkey/rxdb/pull/9931)
- FIX The remote WebSocket storage lost the attachment data in the `writeRow` of bulkWrite errors, so inserting a document with an inline attachment where a removed document with the same primary key existed stored broken attachment data [#9921](https://github.com/pubkey/rxdb/pull/9921)
- FIX typings of `removeRxDatabase()` did not allow a non-string `password` like the object password of the `encryption-web-crypto` plugin [#9971](https://github.com/pubkey/rxdb/pull/9971)
- FIX `RxReplicationState.sent$` emitted local writes on a pull-only replication (no `push` handler) although nothing was sent to the remote
- FIX `RxDatabase.requestIdlePromise(timeout)` ignored the documented timeout argument and only resolved when the database became idle
- FIX typings of `RxState.get$$()` returned the reactivity lambda type instead of the reactive value type like `Signal<T>` [#9970](https://github.com/pubkey/rxdb/pull/9970)
- FIX `RxState.$`, `RxState.get$()` and the proxy getters like `myState.foo$` did not complete when the database or the collection of the state was closed, so their subscriptions were never ended. They now complete on close like `RxQuery.$` and `RxDocument.$` [#10173](https://github.com/pubkey/rxdb/pull/10173)
- FIX `RxState.set()` with a modifier that returns `undefined` rejected with `VD2` when a schema validator is used. It now removes the value at that path, with and without a validator
- FIX `sortObject()` sorted the arrays of the given object in place, so the input of the caller was mutated. It now sorts a copy and leaves the input untouched
- FIX Supabase replication: a field that was removed from a document locally stayed on the server row, and the next local update of that document was lost in a conflict [#10175](https://github.com/pubkey/rxdb/pull/10175)
- FIX `upsertLocal()` returned a deleted local document when a remove of the same document ran at the same time, so the upserted data could not be read [#10017](https://github.com/pubkey/rxdb/pull/10017)
- FIX `validate-ajv` rejected documents without an optional field whose name is a member of `Object.prototype`, like `constructor` or `valueOf` [#10125](https://github.com/pubkey/rxdb/pull/10125)
- FIX WebRTC replication did not reconnect for 30 seconds or more when only the non-initiator side noticed that a peer connection broke. The non-initiator now asks the initiator over the signaling server to create a new connection [#9901](https://github.com/pubkey/rxdb/pull/9901)
- FIX `replicateWithWebsocketServer()` and `getRxStorageRemoteWebsocket()` accepted the `ws` client options like `origin` or `rejectUnauthorized` in their typings but did not pass them to the WebSocket. The `headers` of `getRxStorageRemoteWebsocket()` are now sent as HTTP headers. [#9982](https://github.com/pubkey/rxdb/pull/9982)
- FIX the websocket replication server kept every replicated collection in memory after its database was closed [#10030](https://github.com/pubkey/rxdb/pull/10030)
- FIX FoundationDB RxStorage committed the write batches of one big `bulkWrite()` in parallel, so a batch with attachments could be committed after a later batch and the `changeStream()` events were emitted out of order [#10187](https://github.com/pubkey/rxdb/pull/10187)
- FIX FoundationDB RxStorage could commit a later `bulkWrite()` before an earlier one that had to read attachment data first, so `getChangedDocumentsSince()` could miss a document [#10183](https://github.com/pubkey/rxdb/pull/10183)
- FIX Google Drive and OneDrive replication never deleted old WebRTC signaling messages, so they piled up in the signaling folder. Signaling messages older than one day are now deleted. A session that answers a new session now also writes a new signaling message so that the new session finds it even when the older messages of that session were deleted [#10203](https://github.com/pubkey/rxdb/pull/10203)
- FIX `incrementalPatch()`, `incrementalModify()` and `incrementalUpdate()` never settled and caused an unhandled rejection when a `preSave` hook changed the primary key of the document. The dev-mode plugin now checks each update write and rejects the call with `DOC9` before anything is written. Without the dev-mode plugin the behavior is unchanged and such a call still does not settle
- FIX `RxLocalDocument.$` emitted an outdated state and missed the newer one when the observable was created before a write and subscribed after it [#9896](https://github.com/pubkey/rxdb/pull/9896)
- FIX writing an attachment with empty data threw `ensureNotFalsy() is falsy` on the localstorage RxStorage
- FIX When a schema migration strategy changed the `data` of an attachment, the migrated attachment kept the digest of the old data. A later `putAttachment()` with the old data was then not stored, because the storage saw an unchanged digest, and `getData()` kept returning the data from the migration. The migration now computes the digest from the new data [#9906](https://github.com/pubkey/rxdb/pull/9906)
- FIX MongoDB replication kept the connections of its MongoClient open after `cancel()` [#9939](https://github.com/pubkey/rxdb/pull/9939)
- FIX MongoDB replication never ended the `ClientSession` of a push, so each push left an open session on the client and on the server [#9936](https://github.com/pubkey/rxdb/pull/9936)
- FIX `RxPipeline.awaitIdle()` and reads on the destination collection resolved on a non-leader instance before all documents of a source write with more documents than the `batchSize` were processed [#9913](https://github.com/pubkey/rxdb/pull/9913)
- FIX query-builder `sort()` was appended to the sort of a different cached query when two queries only differed in their raw sort. When `find({ selector, index: ['priority'] })` was created first, `find({ selector, index: ['priority'], sort: [{ priority: 'asc' }] }).sort('-name')` got the sort `[{ name: 'desc' }]` instead of `[{ priority: 'asc' }, { name: 'desc' }]` and returned the documents in the wrong order [#9976](https://github.com/pubkey/rxdb/pull/9976)
- FIX query-builder dropped the `index` of the query when more building steps were chained, for example `findOne({ selector: {}, index: ['dueAt'] }).where('priority').gt(5)`. The chained query then used another index and, without a `sort`, another sort order, so it returned other documents than the equal JSON query [#9899](https://github.com/pubkey/rxdb/pull/9899)
- FIX `RxQuery.$` emitted the same result twice when `exec()` of the same query ran inside of the `liveQueryUpdateThrottleTime` window [#9994](https://github.com/pubkey/rxdb/pull/9994)
- FIX the `RxQuery.$` observable now completes when its collection gets closed or removed, also by closing or removing the database. Before, the subscription stayed open forever and a query that was still running during the close could emit a raw storage error like `RxStorageInstanceDexie is closed` or the Dexie.js `DatabaseClosedError` [#9658](https://github.com/pubkey/rxdb/pull/9658)
- CHANGE remove the `all()` method from the query-builder plugin because the `$all` operator is not supported by the RxDB query engine and queries using it always failed [#9293](https://github.com/pubkey/rxdb/pull/9293)
- FIX replication: `awaitDocumentPushed()` never resolved when the `push.modifier` renamed the primary key. `sent$` now emits the documents of the collection and not the output of the `push.modifier` [#9997](https://github.com/pubkey/rxdb/pull/9997)
- FIX RxState cleanup threw a `CONFLICT` error and stopped for good when several browser tabs cleaned up the same state at the same time with `cleanupPolicy.waitForLeadership: false` [#10200](https://github.com/pubkey/rxdb/pull/10200)
- FIX queries ignored the following sort fields when two documents had equal values in a sort field that holds an object or an array, for example `sort: [{ assignee: 'asc' }, { name: 'asc' }]` [#10088](https://github.com/pubkey/rxdb/pull/10088)
- FIX `RxState.set()` kept the changes of a modifier that changed its input and then threw, when other `set()` calls were written in the same batch [#9947](https://github.com/pubkey/rxdb/pull/9947)
- FIX The `error$` and `peerStates$` observables of the WebRTC replication pool did not complete when the pool was canceled or its collection was closed, so `awaitFirstPeer()` never settled. It now rejects [#9989](https://github.com/pubkey/rxdb/pull/9989)
- FIX The WebRTC replication pool and the websocket replication client kept a handler in `collection.onClose` after they were canceled, and the websocket server kept a handler in `database.onClose` after it was closed. Apps that start and cancel these replications many times on an open collection kept every canceled replication in memory [#10122](https://github.com/pubkey/rxdb/pull/10122)
- ADD the LocalStorage RxStorage and the `encryption-crypto-js` plugin print a hint to the fitting Premium Plugin in dev-mode. Each hint is shown once and not at all when the premium flag is set
- FIX closed collections stayed in memory when the cleanup plugin of a database instance that is not the leader waited for the leadership [#10127](https://github.com/pubkey/rxdb/pull/10127)
- FIX The dbviewer did not show changes and replication feed entries that happened in the same millisecond as the previous one, because the bridge only pushed entries with a newer timestamp to the viewer page [#9926](https://github.com/pubkey/rxdb/pull/9926)
- FIX `createRxDatabase()` did not throw `DB8` for a duplicate database name after an instance of that name, created with `ignoreDuplicate: true`, was closed while the first instance was still open [#9922](https://github.com/pubkey/rxdb/pull/9922)
- FIX `isRxDatabaseFirstTimeInstantiated()` threw a `TypeError` instead of the startup error of the database, for example [`DB1`](https://rxdb.info/errors.html#DB1) when the database was opened with another password [#10126](https://github.com/pubkey/rxdb/pull/10126)
- FIX `addState()` threw `VD3` with the validate-ajv-standalone storage because no validator was precompiled for the internal RxState collection [#10178](https://github.com/pubkey/rxdb/pull/10178)
- FIX backup plugin failing on Windows or writing outside of the backup directory when a primary key or attachment id contains chars like `:*\/` or `..`. These chars are now percent-encoded in the folder and file names [#9338](https://github.com/pubkey/rxdb/pull/9338)
- FIX CouchDB replication did not URL-encode query parameters, so the push failed with `RC_COUCHDB_3` when `_bulk_docs` answered with a conflict for a document id that contains a character like `&`, `#` or `+` [#9910](https://github.com/pubkey/rxdb/pull/9910)
- FIX dev-mode threw `DOC4` on `get$()` of a field inside of an object that is defined in `anyOf`, `oneOf` or `allOf` of the schema [#10153](https://github.com/pubkey/rxdb/pull/10153) [#9940](https://github.com/pubkey/rxdb/pull/9940)
- FIX dev-mode threw `DOC1` on `get$()` of a field inside of a nested object field named `item`. `DOC1` is now only thrown when the path points into an array item. [#10003](https://github.com/pubkey/rxdb/pull/10003)
- FIX dev-mode threw `LD3` on `RxLocalDocument.get$()` for a path that contains a field named `item`, like `item.name`, although the path is valid [#10152](https://github.com/pubkey/rxdb/pull/10152) [#10003](https://github.com/pubkey/rxdb/pull/10003)
- FIX Google Drive and Microsoft OneDrive replication created WebRTC peers and wrote signaling messages after the replication was canceled, when a read of the signaling folder was running at that time [#10032](https://github.com/pubkey/rxdb/pull/10032)
- FIX the dev-mode text of the `EN2` error named a minimum password length of 12 characters while the crypto-js encryption plugin requires 8
- FIX the [encryption docs](https://rxdb.info/encryption.html) recommended `crypto-js` in two FAQ answers, which contradicted the page's own statement that `encryption-web-crypto` is the more secure plugin. The page now carries a warning that `encryption-crypto-js` is meant for keeping data out of plain sight and that security relevant apps should use `encryption-web-crypto`, because `crypto-js` is no longer maintained and the free plugin passes the password straight to `AES.encrypt()`, which derives the key with a single MD5 round and produces unauthenticated AES-CBC. The page title was also a single word and is now a keyword phrase
- FIX changing the `Map` that `findByIds().exec()` or `findByIds().$` returned changed the result of later `findByIds()` calls with the same ids [#10159](https://github.com/pubkey/rxdb/pull/10159)
- FIX `RxDocument.get$()` emitted an Observable or errored with `DOC5` for a missing key of a free-form object when the key ends with `$` or `_` [#10023](https://github.com/pubkey/rxdb/pull/10023)
- FIX `replication-google-drive` not finding the remote document when the primary key contains a `.` because the document id was parsed from the file name with `split('.')` [#9338](https://github.com/pubkey/rxdb/pull/9338)
- FIX `replication-google-drive` building invalid search queries when a primary key or folder name contains a `'` (only the first one was escaped) or a `\` (not escaped at all) [#9338](https://github.com/pubkey/rxdb/pull/9338)
- FIX GraphQL replication: the query builders created invalid pull, stream and push queries for nullable object fields and nullable arrays of objects like `type: ['object', 'null']` [#10041](https://github.com/pubkey/rxdb/pull/10041)
- FIX `importJSON()` with the `merge` mode dropped attachments with the id `__proto__` of the existing document and of the dump [#10026](https://github.com/pubkey/rxdb/pull/10026)
- FIX With key-compression, an attachment whose id starts with the compression flag `|`, like `|a`, was returned under the name of a schema property (for example `firstName`) after it was read from the storage, so `getAttachment('|a')` returned `null` [#9916](https://github.com/pubkey/rxdb/pull/9916)
- FIX `RxDatabase.launchDbViewer()` of the dbviewer plugin was missing in the typings, so the call from the docs did not compile [#9839](https://github.com/pubkey/rxdb/pull/9839)
- FIX `RxLocalDocument.$` emitted an older state when the event of another instance arrived after a later own write [#9981](https://github.com/pubkey/rxdb/pull/9981)
- FIX `$$`, `deleted$$` and `get$$()` of a `RxLocalDocument` were typed `unknown` because `insertLocal()`, `upsertLocal()`, `getLocal()` and `getLocal$()` did not pass the `Reactivity` type of the database or collection
- FIX `close()` never resolved on the remote storage when the database was closed while the schema migration migrated the replication state of the collection, because the canceled migration closed its storage instances before the running batch had finished [#10154](https://github.com/pubkey/rxdb/pull/10154)
- FIX MongoDB storage: queries and `getChangedDocumentsSince()` returned wrong results or threw on collections with `_id` as primary key [#10040](https://github.com/pubkey/rxdb/pull/10040)
- FIX the nested accessors `myDocument.nested['a.b$']` and `myDocument.nested['a.b$$']` observed the path `nested.a.b` instead of the key `a.b`, and reading a missing key like `myDocument.nested['a.b']` returned the value of `nested.a.b` [#9986](https://github.com/pubkey/rxdb/pull/9986)
- FIX `replication-microsoft-onedrive` not finding the remote document when the primary key contains a `.` because the document id was parsed from the file name with `split('.')` [#9338](https://github.com/pubkey/rxdb/pull/9338)
- FIX the typings of the standalone query builder of `createQueryBuilder()` did not match the runtime: the documented call forms `.where('note').exists(true)`, `.where('tags').elemMatch({ $regex: '^back' })`, `.where('items').elemMatch(elem => { ... })`, `.where({ priority: { $not: { $gt: 5 } } })` and `.find()` did not compile [#9826](https://github.com/pubkey/rxdb/pull/9826)
- FIX a query returned no documents when the `limit` of the object that was passed to `find()` was set to `0` after `find()` was called [#10042](https://github.com/pubkey/rxdb/pull/10042)
- FIX remote storage that exposes an RxDatabase kept one `onClose` handler of the exposed collection or database for every client connection after the client was closed [#10121](https://github.com/pubkey/rxdb/pull/10121)
- FIX calls on a closed remote storage instance never settled, for example `RxAttachment.getData()` after the database was closed. They now reject with the error `RM3` [#10164](https://github.com/pubkey/rxdb/pull/10164)
- FIX the input schema of the WebMCP query and count tools that offered `$not` as a top level operator, which the query rejects, instead of as a field operator like `{ age: { $not: { $gte: 65 } } }` [#10156](https://github.com/pubkey/rxdb/pull/10156)
- FIX the `query()` of a storage that is wrapped with `wrappedKeyCompressionStorage()` returned all documents for a query with `limit: 0` instead of zero documents [#10091](https://github.com/pubkey/rxdb/pull/10091)
- FIX `useReplicationStatus()` returned `canceled: false` for a replication that was canceled before the hook was mounted, for example a non-live replication that had already finished or a replication of a closed collection [#9927](https://github.com/pubkey/rxdb/pull/9927)
- CHANGE remove dead fallbacks from the PouchDB era: the `'UNKNOWN'` fallback for `previousDocumentData` on `UPDATE` change events, the `getDocumentDataOfRxChangeEvent()` function, the no-op `postMigrateDocument` hook of the attachments plugin, the `RxCollection.awaitPersistence()` type and unused CouchDB types. In dev-mode, an RxStorage that emits an `UPDATE` event without `previousDocumentData` now throws the error `CE1` [#9306](https://github.com/pubkey/rxdb/pull/9306)
- CHANGE Updated [event-reduce-js](https://github.com/pubkey/event-reduce) from `7.4.0` to `8.0.0`. EventReduce now handles a query with `limit: 0` as a query without results and throws `EventReduce:NEG_LIMIT` for a negative limit. It also throws `EventReduce:CMP_ZERO` instead of guessing the order when a sort comparator returns `0` for two different documents, which the RxDB sort comparator never does because the primary key is always the last sort field
- FIX WebMCP `rxdb_changes` tool returned no documents when it was called with an empty checkpoint object `{}`. An empty checkpoint now starts from the beginning like a missing checkpoint [#10201](https://github.com/pubkey/rxdb/pull/10201)
- ADD the query correctness tests and the RxStorage contract tests that ran only on single storages or in other test files now run on every RxStorage, including the premium storages, in `rx-storage-query-correctness.test.ts`, `rx-storage-implementations.test.ts`, `rx-database.test.ts` and `rx-collection.test.ts` [#10093](https://github.com/pubkey/rxdb/pull/10093)
- FIX `consistencyLevel` of the DenoKV RxStorage settings was required in the TypeScript types although the docs and the runtime treat it as optional with the default `'strong'` [#10185](https://github.com/pubkey/rxdb/pull/10185)
- CHANGE The type `RxStorageWriteErrorAttachment` (write error with status `510`) is deprecated, because a `bulkWrite()` with a new attachment without data now rejects with the error `AT5`. The type will be removed in the next major version [#9470](https://github.com/pubkey/rxdb/pull/9470)
- FIX the angular example loaded its logo from the outdated path `docs-src/files/logo/logo.svg`, which led to a missing `/assets/logo.svg` in the browser. The postinstall script now copies from `docs-src/static/files/logo/logo.svg` [#8942](https://github.com/pubkey/rxdb/pull/8942)
- FIX dev-mode error `COL23` linked to the non-existing page `premium.html` instead of `/premium/`
- FIX dev-mode did not throw `SC7` for a nested field with a falsy `default` like `false`, `0`, `''` or `null`, although RxDB ignores defaults on nested fields [#10177](https://github.com/pubkey/rxdb/pull/10177)
- FIX the schema docs said that `final` fields are always required. Since RxDB 17, a `final` field does not have to be required. When it is not set on insert, it cannot be added later. Added a testcase for this behavior [#9898](https://github.com/pubkey/rxdb/pull/9898)
- FIX the dev-mode error message of `SC1` named `-` as an allowed character in field names [#10180](https://github.com/pubkey/rxdb/pull/10180)
- FIX dev-mode error message `QU14` said a slow count() query 'is now allowed' instead of 'is not allowed', and the docs links of `QU5`, `QU14`, `QU16`, `S1` and the primary key errors pointed to non-existing pages or anchors [#10143](https://github.com/pubkey/rxdb/pull/10143)
- FIX example apps that no longer worked with the current API: angular validation error handlers, react-native live hero list and hero removal, vue hp edit, electron plugin import and render test, vite database created on every call, missing `replicationIdentifier` in the react and graphql examples, and missing build steps in the example READMEs [#10151](https://github.com/pubkey/rxdb/pull/10151)
- FIX The `UpdateQuery` typings of `RxDocument.update()`, `incrementalUpdate()` and `RxQuery.update()` did not allow the `$pull`, `$mul` and `$bit` operators even though they work at runtime [#10005](https://github.com/pubkey/rxdb/pull/10005)
- FIX `RxDatabase.importJSON()` threw the `JD1` error synchronously instead of rejecting the returned promise [#9949](https://github.com/pubkey/rxdb/pull/9949)
- FIX the `JD2` error of `importJSON()` contained a Promise instead of the schema hash of the collection in its `own` parameter [#9948](https://github.com/pubkey/rxdb/pull/9948)
- ADD CI check that bundles realistic RxDB apps with esbuild and fails when their size exceeds the limits in `config/bundle-size/limits.json`
- CHANGE move `createPromiseWithResolvers()` into the utils plugin and reuse it in the replication start promise and in `promiseWaitSkippable()`. ADD tests for both helpers
- ADD query correctness tests for `$exists`, `$nin`, `$eq` and `$ne` on missing and `null` fields, and for `$regex`, `$not` and `$mod` on plain fields, so all storages are checked against the same results [#9371](https://github.com/pubkey/rxdb/issues/9371)
- ADD a test that a schema migration which failed in one batch migrates the documents of that batch when it runs again [#9569](https://github.com/pubkey/rxdb/pull/9569)
- ADD query correctness tests for the `$nor` operator (top level, inside `$and`/`$or`, and with missing or `null` fields) so all storages are checked against the same results [#9371](https://github.com/pubkey/rxdb/issues/9371)
- ADD the chars `.,~-%&_:* #\` to `TEST_DATA_CHARSET` to ensure that test data still works when it is url encoded [#9326](https://github.com/pubkey/rxdb/pull/9326)
- FIX TypeScript errors `TS2339` in `calculateNewResultsWithResultWindowBuffer()` when the RxDB sources are type-checked without `strictNullChecks` [#9418](https://github.com/pubkey/rxdb/pull/9418)
- FIX flaky `#278 queryCache breaks when pointer out of bounds` test, it inserted documents with random primary keys which can collide and then made `bulkInsert()` fail with `COL22`
- FIX flaky test `should have the correct query results when the event of another instance arrives after the event of a later own write` that read the second instance before the event of the write of the first instance had arrived there [#9905](https://github.com/pubkey/rxdb/pull/9905) [#9629](https://github.com/pubkey/rxdb/pull/9629)
- FIX flaky RxStorage `.cleanup()` test that could fail when the storage uses another instance of `now()` and the deletion happened in the same millisecond
- FIX flaky Tauri example e2e test that clicked the insert button before the database was ready
- FIX flaky `replication-nats.test.ts` that failed with `CONNECTION_REFUSED` when the NATS server was not yet listening when the test file was loaded, the test now retries the connection until the server is reachable
- FIX flaky `push replication to client-server` test of the Microsoft OneDrive and Google Drive replication, the test helper `getAllServerDocs()` read the WAL and the document files in parallel and could miss a document that a concurrent `processWalFile()` moved from the WAL into its file in between
- FIX `runPerformanceTests()` of the test-utils plugin waited for the 10 second `requestIdleCallback()` timeout when Chrome granted no idle periods to the page, which made browser performance tests time out [#9911](https://github.com/pubkey/rxdb/pull/9911) [#633](https://github.com/pubkey/rxdb-premium-dev/pull/633)
- FIX tests that wrapped the configured test storage with the crypto-js encryption failed when the test storage already has its own encryption, like the `encryption-web-crypto` RxStorage [#9884](https://github.com/pubkey/rxdb/pull/9884)
- FIX `validate.test.ts` wrapped the tested validator around a storage that was already validated with ajv, so ajv also ran in the z-schema tests [#9281](https://github.com/pubkey/rxdb/pull/9281)
- FIX the Ionic example for `@ionic/angular` v9, which no longer has the `@ionic/angular/standalone` entry point [#9420](https://github.com/pubkey/rxdb/pull/9420)

#

### RxDB Server
- ADD REST endpoint route `/patch` and `RxRestClient.patch()` which update existing documents with the given fields and insert new ones, same as `/set` does today. Use them instead of `/set` when you rely on the patch behavior, because `/set` will replace documents in the next major release. [#476](https://github.com/pubkey/rxdb-server/pull/476)
- ADD tests for the REST and replication endpoints with document ids and values that contain emojis and special characters [#477](https://github.com/pubkey/rxdb-server/pull/477)
- FIX RxServer did not check `validUntil` of the auth data. Requests with an expired `validUntil` are now answered with `401 Unauthorized`, and open streams are ended at their next event [#468](https://github.com/pubkey/rxdb-server/pull/468)
- FIX the express adapter did not parse JSON request bodies when an existing express app was passed as `serverApp`, so the REST routes and the replication `/push` failed [#480](https://github.com/pubkey/rxdb-server/pull/480)
- FIX `RxServer.start()` resolved with the Express adapter when the server could not listen, for example because the port was already in use. It now rejects with the listen error. [#471](https://github.com/pubkey/rxdb-server/pull/471)
- FIX the replication `/push` route called the `changeValidator` with the `assumedMasterState` sent by the client instead of the document state stored on the server, so a client could bypass a `changeValidator` that blocks inserts [#479](https://github.com/pubkey/rxdb-server/pull/479)
- FIX `replicateServer()` opened a second EventSource on every `start()` after `pause()`, kept it open while paused, and reopened it after `cancel()` when the `/pullStream` was retried after a 401 error [#464](https://github.com/pubkey/rxdb-server/pull/464)
- FIX `replicateServer()` ignored the `pull.initialCheckpoint`, `push.initialCheckpoint` and `push.waitBeforePersist` options [#469](https://github.com/pubkey/rxdb-server/pull/469)
- FIX `RxRestClient.observeQuery()` never emitted an error when the server rejected the stream permanently (for example with `401` after the auth expired), so the app kept the stale result forever [#472](https://github.com/pubkey/rxdb-server/pull/472)
- FIX `RxRestClient.observeQuery()` did not close its EventSource on unsubscribe, so the SSE connection and the query on the server stayed open forever [#461](https://github.com/pubkey/rxdb-server/pull/461)
- FIX `RxRestClient.patch()` was typed with full documents, so a patch with only some fields did not type-check [#477](https://github.com/pubkey/rxdb-server/pull/477)
- FIX REST `/delete` called the `changeValidator` with `newDocumentState._deleted: false`, so a validator that blocks deletions did not block them [#473](https://github.com/pubkey/rxdb-server/pull/473)
- FIX `RxRestClient.observeQuery()` threw `InvalidCharacterError` for queries with characters outside of Latin-1 (for example Japanese, Cyrillic or emoji) [#474](https://github.com/pubkey/rxdb-server/pull/474)
- FIX REST endpoint `/set` and `/delete` wrote or deleted the documents before a forbidden document of the same request was checked, so a request answered with `403 Forbidden` had already applied the earlier documents [#460](https://github.com/pubkey/rxdb-server/pull/460)
- FIX the REST `/patch` route rejected updates that did not send the fields used by the `queryModifier`, and the `changeValidator` only got the sent fields as `newDocumentState` instead of the full new document state [#478](https://github.com/pubkey/rxdb-server/pull/478)
- FIX REST `/query` and `/query/observe` allowed clients to filter and sort by `serverOnlyFields`, which revealed which documents have a given value in a field they cannot see. Such queries are now answered with `400 Bad Request`. [#475](https://github.com/pubkey/rxdb-server/pull/475)
- FIX the REST `/set` and `/patch` routes dropped the server-only fields when a client revived a deleted document, so the write was answered with `403 Forbidden` when the `queryModifier` uses a server-only field [#483](https://github.com/pubkey/rxdb-server/pull/483)
- FIX the REST `/set` and `/patch` routes called the `changeValidator` without an `assumedMasterState` when a client revived a deleted document, so a client could change a read-only field by deleting and reviving the document [#484](https://github.com/pubkey/rxdb-server/pull/484)
- FIX REST `/set` allowed a client to revive and take over a deleted document that its `queryModifier` does not allow [#466](https://github.com/pubkey/rxdb-server/pull/466)
- FIX the REST `/set`, `/patch` and `/delete` routes crashed the server process with an unhandled rejection when more than one write of a request failed, because the error response was sent twice [#485](https://github.com/pubkey/rxdb-server/pull/485)
- FIX `RxServer.close()` rejected with `ERR_SERVER_NOT_RUNNING` when the server was already closed, for example by closing its database first or by calling `close()` twice [#470](https://github.com/pubkey/rxdb-server/pull/470)
- FIX `RxServer.close()` did not end open connections, so a running `/pullStream` or `/query/observe` stream kept sending events after the server was closed [#467](https://github.com/pubkey/rxdb-server/pull/467)
- FIX RxServer replication `/push` and REST `/set` returned `403 Forbidden` for updates of allowed documents when the `queryModifier` used a field from `serverOnlyFields` [#465](https://github.com/pubkey/rxdb-server/pull/465)
- FIX RxServer crashed with an unhandled rejection when the auth of an open `/pullStream` or `/query/observe` stream became invalid. The stream is now ended so that the client reconnects and gets a 401. [#463](https://github.com/pubkey/rxdb-server/pull/463)
- FIX `/pullStream` of the replication endpoint and `/query/observe` of the REST endpoint could send events out of order when the `authHandler` took a different time per call, so clients ended with an older document state or query result [#462](https://github.com/pubkey/rxdb-server/pull/462)
- FIX `/pullStream` of the replication endpoint and `/query/observe` of the REST endpoint kept their subscription and wrote to the closed connection when the client closed the request while the `authHandler` was running [#481](https://github.com/pubkey/rxdb-server/pull/481)
- FIX `/pullStream` of the replication endpoint and `/query/observe` of the REST endpoint loaded the current auth data before each event but still filtered the documents by the auth data of the connect, so a client kept getting documents it had lost access to [#482](https://github.com/pubkey/rxdb-server/pull/482)

#

### RxDB Premium
- ADD (storage-sqlite) The query operators `$size`, `$type`, `$mod` and `$elemMatch` are now translated to SQL instead of being run in memory. Queries that use them no longer read and parse every pre-filtered row, and `count()` on these queries runs in SQL instead of being a slow count. `$type` is translated for `string`, `number`, `boolean`, `bool`, `null`, `object` and `array`. `$mod` is translated for integer arguments on fields with a `number` or `integer` schema. `$elemMatch` is translated for arrays of objects and arrays of scalar values. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX OPFS, filesystem-node and Expo filesystem storages failed to store attachments when the `hashFunction` of the database returned a digest that contains a slash, for example a base64 encoded SHA-256 hash.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): a call like `bulkWrite()` on a closed instance resolved and then crashed with the unhandled rejection `BroadcastChannel is closed`. It now rejects.
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) Multiple writes within the same write-run all wrote to `changes.json` at offset 0 instead of appending, which left invalid JSON on disk while the run was in flight. When the process was killed in that window, the database could no longer be opened (`SyntaxError: Expected ',' or ']' after array element in JSON`).
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When the process died during a cleanup after the index files were written but before the `changelog.txt` was emptied, the next start applied the changelog operations a second time on top of the already updated index files. This corrupted the index state (lost documents, duplicated rows with stale byte positions) and the next cleanup or read failed with `SyntaxError: Expected ',' or ']' after array element in JSON at position ...`. The changelog now starts with an epoch header and the index files remember the epoch and the amount of operations they already contain, so operations are never applied twice. Index and changelog files of older versions are still readable.
- FIX abstract-filesystem storages (OPFS, filesystem-node, Expo filesystem): `cleanup()` broke or lost documents when a later write had an older `_meta.lwt`, for example the replication meta documents.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `close()` did not close the `BroadcastChannel` of an instance with `multiInstance: true`, so every closed storage instance stayed in memory
- FIX storage-abstract-filesystem: a document whose primary key contains emojis was not found after reopen, so inserting the same primary key again created a duplicate
- FIX abstract-filesystem: a document that was inserted with `_deleted: true` (for example by the replication) was not stored
- FIX OPFS, Expo filesystem and Node filesystem storages: queries with a sort returned the documents in the wrong order (and wrong `limit`/`skip` pages) when more than 1000 documents had to be checked by the query matcher
- FIX (storage-abstract-filesystem) attachment data was lost when a removed attachment, or the attachment of a deleted document, was added again with the same data
- FIX abstract-filesystem storages (filesystem-node, OPFS, expo): a `bulkWrite()` that rejected (for example with `AT5`) caused an unhandled rejection, dropped the other writes of the same run, and on OPFS stopped all later reads and writes of the storage instance
- FIX filesystem RxStorages (Node.js, OPFS, Expo): `remove()` kept the attachment files of the stored documents on disk
- FIX OPFS, filesystem-node and Expo filesystem storages did not delete the old attachment file from disk when `putAttachment()` replaced an existing attachment with new data.
- FIX filesystem RxStorages (Node.js, OPFS, Expo): each read or write run added a subscriber to the internal task queue that was only removed with the next write or read, so an app that only reads kept adding subscribers until the next write
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When a deleted document was written again as not deleted, the index rows of the deleted state were not removed. After a `cleanup()` and a reopen of the storage, `findDocumentsById()` returned the deleted state instead of the newest one.
- FIX The memory-mapped storage and the filesystem based storages (Node.js filesystem, OPFS and Expo filesystem) replayed the last change event to every later subscriber of `changeStream()`, so for example a client that connected to the pull stream of an [RxServer](https://rxdb.info/rx-server.html) got an event of a write that happened before it connected.
- FIX `count()` of the SQLite, IndexedDB, Filesystem and Sharding RxStorages ignored the `skip` and `limit` of the query. The SQLite RxStorage also threw on `count()` with a `skip` or with `limit: 0`.
- FIX (encryption-web-crypto) With a nested encrypted path like `encrypted: ['assignee.email']`, reading a document wrote the decrypted value into the nested object owned by the underlying storage. On storages that return their own document objects (memory, memory-mapped) the stored encrypted value was replaced by the plain value, so the next read failed with `OperationError: The provided data is too small.` and the change event crashed with an unhandled rejection.
- FIX (encryption-web-crypto) an encrypted attachment with the id `__proto__` was dropped without an error, so `getAttachment().getData()` threw `attachment does not exist`
- FIX (storage-filesystem) A write whose `previous` document state was already purged by `cleanup()` removed the index row of another document.
- FIX flexsearch: after a reopen, an updated document could be found by an older value instead of its latest value
- FIX (flexsearch) `cleanup()` of a fulltext search, which also runs on `collection.cleanup()`, re-applied the old index rows of the removed `append` documents in a random order, so that updated documents were found by an older value and no longer by their latest value.
- FIX flexsearch: `close()` of a fulltext search did not close its internal collection, so the pipeline kept running and the in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3`
- FIX flexsearch: closing or removing the source collection of a fulltext search did not close its internal collection, so the search instance and its in-memory index stayed referenced while the database was open, and a new search with the same `identifier` threw `DB3` after the source collection was added again
- FIX flexsearch: deleted documents stayed in the fulltext index, so `find()` with a `limit` returned too few or no documents
- FIX flexsearch: a document was still found by its old text after it was updated so that `docToString()` returned an empty string
- FIX (flexsearch) `find()` returned the found documents in the order of the document cache instead of the order of their relevance. When only some of the found documents were in the document cache (for example after a reopen), the cached documents came first.
- FIX typings of `RxFulltextSearch.find()` of the flexsearch plugin: it returns RxDocuments, so methods like `patch()` and `remove()` can be called on the results without a cast
- FIX flexsearch: documents were missing from the fulltext search after reopen when the primary key of the collection had a small `maxLength`
- FIX the JSDoc of the `batchSize` setting of the IndexedDB RxStorage named a wrong default value
- FIX storage-indexeddb: `cleanup()` never finished when `getRxStorageIndexedDB()` was called with `batchSize: undefined`
- FIX storage-indexeddb: the schema of every created storage instance stayed in memory as long as the IndexedDB database was open, so closing and re-creating a collection made the memory grow
- FIX IndexedDB RxStorage: queries on an index of the `internalIndexes` (which has no primary key) skipped documents that had the same index value as the last document of a batch (#689)
- FIX IndexedDB RxStorage: queries and `cleanup()` threw a `NotFoundError` when a collection was reset or re-created with a schema of the same version that has more indexes
- FIX IndexedDB RxStorage ignored the `transactionDurability` setting and always used `relaxed` durability
- FIX (storage-indexeddb) Documents of a big `bulkWrite()` were not found and could be lost permanently when the transaction that moved them from the write-ahead log into the document store was aborted, for example when the page went into the back/forward cache.
- FIX (storage-localstorage-meta-optimizer) The localStorage key of the change stream of a database `foo` was the same key as the internal store data of a database named `changestream-foo`. Writes to `foo` overwrote that data and closing `foo` deleted it, so opening `changestream-foo` afterwards threw `TypeError: parsed.forEach is not a function` or lost its storage token and collection meta data.
- FIX localstorage-meta-optimizer `cleanup()` never removing deleted documents from the internal store
- FIX localstorage-meta-optimizer lost writes to the internal store when several browser tabs wrote at the same time, so collections were not migrated or removed and tabs had different storage tokens
- FIX storage-localstorage-meta-optimizer: each `remove()` of a database kept the removed internal store instance in memory because its subscription to the storage events was never closed
- FIX (storage-localstorage-meta-optimizer) A write to the internal store overwrote the documents that another browser tab had written before its storage event arrived, which could lose the storage token and the collection meta documents when two tabs started at the same time
- FIX tests of the logger and memory-mapped storage wrote a delete with a `previous` document that had another `_meta.lwt` than the stored document, which is a conflict since the storage conflict check also compares `_meta.lwt`
- FIX typings of the `settings` option of `wrappedLoggerStorage()` required all fields even though missing fields default to `true`
- FIX memory-mapped RxStorage: writes failed with a `409` conflict and were not persisted when a `cleanup()` had removed the newest block before the database was reopened
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX memory-mapped RxStorage: `cleanup()` waited for the next idle callback of the browser before it persisted the pending writes, which could delay it by up to 10 seconds. It now persists them directly, same as `close()` and `remove()`.
- FIX memory-mapped RxStorage: `cleanup()` kept the ids of the purged documents in memory, so every inserted and later purged document leaked memory on a long-lived collection
- FIX memory-mapped RxStorage: `close()` of a database instance threw after another instance with the same name was removed with `remove()`
- FIX memory-mapped RxStorage: `close()` and `remove()` waited up to 10 seconds for an idle main thread before persisting pending writes. They now persist pending writes directly.
- FIX memory-mapped RxStorage: `close()` kept the in-memory copy of all documents in the memory storage, so each open and close of a collection leaked memory
- FIX memory-mapped RxStorage: a document that was deleted while a `cleanup()` was running could come back after the database was reopened
- FIX (storage-memory-mapped) `addCollections()` threw `UT5` when the key-compression plugin wrapped the persistent storage of the memory-mapped storage and the schema had `keyCompression: true`. The in-memory instance got the uncompressed schema with `keyCompression: true`. Now the documents are kept uncompressed in memory and the blocks are stored compressed.
- FIX memory-mapped RxStorage: every persisted write kept promises in memory until the next `cleanup()` or `close()`, so a long-lived collection without the cleanup plugin leaked memory with each write
- FIX `findBestIndex()` of the query-optimizer measured no index and returned no `bestIndex` when `runs` was not set. `runs` is now optional with a default of `20`.
- FIX query-optimizer: `findBestIndex()` threw `EN3` for schemas with encrypted fields because the encryption password could not be passed. It now has a `password` input.
- FIX query-optimizer: `findBestIndex()` suggested indexes on optional boolean fields and on strings with a `maxLength` over 2048, which the dev-mode rejects with `SC38` and `SC42`. Without dev-mode, an index on an optional boolean field made queries like `{ done: false }` also return documents without the field.
- FIX query-optimizer: `findBestIndex()` threw `CI1` for queries with `$or`, `$and` or `$nor` in the selector
- FIX `findBestIndex()` of the query optimizer threw the error `SNH` when `testData` contained plain documents without a `_rev`
- FIX query-optimizer: `findBestIndex()` threw when a query had no `selector`
- FIX (query-optimizer) `findBestIndex()` threw a `TypeError` when a query used a field that cannot be indexed, like an array field, a string field without `maxLength`, or a number field without `minimum`, `maximum` and `multipleOf`. These fields are no longer used as candidate index fields. When a query has no indexable field, `bestIndex` is now the primary key index instead of `undefined`.
- FIX `findBestIndex()` of the query optimizer returned wrong indexes that contained `_deleted`, fields of indexes from the schema, duplicates, or empty arrays when multiple queries used the same field
- FIX Fastify and Koa RxServer adapters did not end an open event stream when the auth data of the client became invalid. Fastify threw an unhandled rejection with `ERR_HTTP_HEADERS_SENT` and kept the stream open, Koa emitted a `Premature close` error and aborted the response
- FIX the Fastify and Koa RxServer adapters ignored the `cors` of an endpoint. The Fastify adapter threw when an endpoint had its own `cors`, the Koa adapter used the last `cors` for all endpoints, and the server-sent events of the Fastify adapter allowed every origin.
- FIX Koa RxServer adapter threw when an existing Koa app was passed as `serverApp` to `createRxServer()`
- FIX `RxServerAdapterKoa.listen()` never settled and threw an uncaught `EADDRINUSE` error when the port was already in use. Now `server.start()` rejects with the listen error.
- FIX Koa RxServer adapter emitted a `Premature close` error on the Koa app when the server ended an open event stream, for example when the auth data of the client became invalid
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit could move the checkpoint of a shard over a document that was never returned, when a returned document was updated during the call. The replication then never pushed that document.
- FIX sharding RxStorage: `getChangedDocumentsSince()` with a limit returned the changes in shard order instead of the oldest changes first. The replication then did not retry a document whose push cycle failed when it was not the newest change.
- FIX sharding RxStorage: getChangedDocumentsSince() skipped documents when the parent storage sorts the primary keys differently than JavaScript, for example SQLite with ids that contain emojis
- FIX sharding RxStorage: `changeStream()` emitted the events of one big `bulkWrite()` over multiple shards in several bulks that were not ordered by their writes. These events are now emitted in the order of their writes. [#10187](https://github.com/pubkey/rxdb/pull/10187)
- FIX storage-sharding: a closed or removed storage instance stayed in memory when the parent storage kept its change stream open, for example the memory RxStorage
- FIX the typings of the [Worker and SharedWorker RxStorage](https://rxdb.info/rx-storage-shared-worker.html) documented wrong defaults for `workerOptions`: `extendedLifetime` was documented with `[default=true]` but defaults to `false`, and `credentials` was documented to default to `omit` but defaults to `same-origin`, like in the browser's `Worker` and `SharedWorker` constructors
- FIX (storage-worker) `getRxStorageSharedWorker()` connected storages with the same `workerInput` but other `workerOptions` (like another `name`) to the shared worker of the first storage
- FIX (storage-sqlite) Queries with `$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$in` or `$nin` on a field that has no `type` or a type list with `array`, like `type: ['array', 'null']`, did not match documents where one item of the array matches
- FIX (storage-sqlite) compared object values of `$eq`, `$ne`, `$in` and `$nin` by their JSON string, so the result depended on the order of the object keys.
- FIX (storage-sqlite) returned wrong results for queries on fields inside of an object without defined properties, for example when the field contains an array.
- FIX storage-indexeddb: `close()` now waits until all write transactions have completed. Before, the writes of the last `bulkWrite()` (like a new attachment) could be lost when the JavaScript context was gone directly after `close()`, which happened with the worker storage because it terminates the worker after closing.
- FIX IndexedDB RxStorage `count()` returned a wrong amount or threw when the query plan used an index on only the primary key, for example from `internalIndexes: [['id']]`.
- FIX (storage-indexeddb) With `multiInstance: false`, parallel `bulkWrite()` calls with more than 16 documents overwrote each other's WAL content, so whole batches were lost without an error. This dropped documents during schema migrations that needed three or more batches. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX (storage-indexeddb) In Safari and on iOS, a page that went into the back/forward cache while an IndexedDB transaction was open blocked the database in the next page, after a reload and in all other tabs, so `createRxDatabase()` and `removeRxDatabase()` hung until the cached page was closed. The storage now aborts its open transactions on `pagehide` with `persisted=true` and retries the aborted operations after the next `pageshow`. See [#7360](https://github.com/pubkey/rxdb/issues/7360)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)
- FIX (storage-localstorage-meta-optimizer) `getChangedDocumentsSince()` of the internal store skipped documents because the results were not sorted by `_meta.lwt` and primary key.
- FIX storage-sharding: `count()` always reported the `'fast'` mode, also when a shard counted slowly, so RxDB did not throw [`QU14`](https://rxdb.info/errors.html#QU14) for slow counts without `allowSlowCount`. It now reports `'slow'` when any shard counts slowly.
- FIX storage-sharding: When the `sharding.mode` of the schema was not set, all shards opened the same parent storage instance and queries returned every document multiple times. The mode now defaults to `'collection'`.
- FIX sharding RxStorage wrote the valid rows of other shards when `bulkWrite()` was rejected with `AT5` because of a new attachment without data. The whole write now rejects and nothing is written.
- FIX (storage-sqlite) Queries with `$eq` (or the `{ field: value }` shortcut), `$ne`, `$gt`, `$gte`, `$lt`, `$lte` and `$nin` on an array field like `{ tags: 'rxdb' }` compared the whole array instead of its items and returned no documents. Now they match when one item of the array matches, the same as the query matcher of the other storages. Queries on paths through an array like `'items.name'` are now run in memory so they return the correct result. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX SQLite RxStorage threw `Cannot read properties of null` when reading an empty attachment that was written with a driver that stores a zero-length BLOB as `NULL`, like wa-sqlite
- FIX (storage-sqlite) A query with an empty sub-selector inside `$or` or `$and`, for example `{ $or: [{ done: true }, {}] }`, threw `near ")": syntax error`. It now matches the same documents as the query matcher and the other storages.
- FIX (storage-sqlite) `$gte` and `$lte` with `null`, for example `{ note: { $gte: null } }`, did not match documents where the field is `null`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX (storage-sqlite) `$in` with `null` in its values did not match documents where the field is missing or `null`, for example `{ note: { $in: [null, 'x'] } }`. It now behaves the same as the query matcher and the other storages, also inside `$or`, `$not` and `$elemMatch`.
- FIX SQLite RxStorage compared values of different types on fields with multiple types like `["string", "number"]` or `["number", "boolean"]`. A query like `{ $gt: 0 }` also matched strings, `true` was equal to `1`, and sorting mixed the types. Now these fields are queried and sorted like on the other storages.
- FIX (storage-sqlite) `$nin` did not match documents where the field is missing or `null`, and `$exists: true` did not match fields with the value `null` (`$exists: false` matched them instead). Both now behave the same as the query matcher and the other storages: `$nin` matches missing and `null` fields unless `null` is one of its values, and `$exists` checks for the field with `JSON_TYPE()` so a `null` value counts as existing. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) Queries with `$nor`, or with `$not` as a field operator, threw `cannot have selector operator on the top level $nor` at the top level of a selector and inside `$and`/`$or`. `$nor` is now translated to SQL as `NOT (a OR b)` and the field-level `$not` as `NOT (...)`, where a condition on a missing field counts as not matching, same as in the query matcher. Other unknown top-level operators no longer throw but fall back to in-memory filtering. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) When a query contained an operator that cannot be translated to SQL (like `$regex`, `$elemMatch`, `$size`, `$all`, `$type` or `$mod`), the whole WHERE clause was dropped and every row of the table was read, parsed and filtered in memory. Now only the untranslatable parts are left out and all other parts of the top-level selector (and of `$and`) still run in SQL, so the in-memory filter only has to check the pre-filtered rows. [#9371](https://github.com/pubkey/rxdb/issues/9371)
- FIX (storage-sqlite) A `query()` or `count()` with an operator that is not translated to SQL (for example `$regex`) read the table in `LIMIT`/`OFFSET` batches. When a write committed between two batches, the offsets shifted, so a matching document was missing from the result and another one was returned twice. The batches are now read inside of one transaction.
- FIX SQLite RxStorage returned documents for queries with a value of another type than the field, like `{ name: { $gt: 1 } }` on a string field. SQL compares values of different types, so these queries now run with the query matcher, like on the other storages.
- FIX SQLite RxStorage sorted documents with a missing field and documents with a `null` value in the same position when sorting by a nullable field. Missing fields are now sorted before `null` values, like on the other storages.
- FIX storage-worker: When the worker crashed, for example because its script could not be loaded, the pending calls never settled. They now reject and the next call starts a new worker.
- FIX (storage-worker) `getRxStorageWorker()` without a `mode` did not use the default mode `storage`, so all storages created with the same `workerInput` shared one worker. When `workerInput` was a function, a second storage whose function had the same source code (for example a closure over a different worker path) used the worker of the first storage and its own function was never called.
- FIX `getRxStorageWorker()` did not terminate the worker when the last storage instance was closed. Each closed storage leaked a running worker with its own thread and memory until the browser tab froze.
- FIX encryption-web-crypto: the `EN2` error for a too short string password did not contain the `passwordLength` parameter
- PERFORMANCE The IndexedDB, OPFS, filesystem and localstorage-meta-optimizer storages now select the first `skip + limit` documents with a bounded heap instead of sorting all matching documents when the query sort order is not covered by the used index.

### 17.6.0 (5 October 2026)

- ADD `getConnectionHandlerNostr()` to the WebRTC replication plugin. Peers find each other over [Nostr](https://nostr.how/en/what-is-nostr) relays instead of a signaling server. Signals are sent as signed, NIP-44 encrypted ephemeral events, and `getNostrPublicKeyOfPeer()` returns the verified public key of a peer for use in `isPeerValid()`. Added tests for the Nostr signaling with multiple relays, peer validation and unreachable relays.
- FIX DenoKV [RxStorage](https://rxdb.info/rx-storage.html): a query without a `limit` passed `Infinity` to `Deno.Kv.list()`, which throws `Limit must be a positive integer` since Deno 2.9. Unlimited queries no longer pass a limit at all.
- FIX `DocumentCache`: a document that is re-inserted after the cleanup purged its tombstone was no longer found by `findOne()` and by primary key queries, because the new revision chain starts at height `1` and the out-of-order protection kept the cached tombstone. [#8948](https://github.com/pubkey/rxdb/pull/8948)
- FIX typos in the dev-mode error messages: `DB6` had the docs URL glued to the sentence (`Read thishttps://...`), `GDR18` said `exxeeded` instead of `exceeded`, and `MQ4` said `instanceof` instead of `instance of`.
- FIX `IncrementalWriteQueue`: ensure storage `bulkWrite` errors are properly caught and reset queue runner state so the queue does not wedge on failure.
- FIX schema migration finalized with `Promise.all([oldStorage.remove(), metaStorage.remove()])` which removed both storage instances at the same time. Storages like SQLite share a single connection between all storage instances of one database, so the two `DROP TABLE` statements were sent to the same connection concurrently and async single-connection adapters like expo-sqlite failed with `SQLITE_LOCKED` ("database is locked"). The storages are now removed one after another and the `DROP TABLE` of the SQLite RxStorage runs inside of a transaction so that it goes through `TX_QUEUE_BY_DATABASE`. Added a test case that tracks overlapping statements on a single SQLite connection. Fixes [#9024](https://github.com/pubkey/rxdb/issues/9024).
- FIX schema migration with `multiInstance: true` blocked `addCollections()` in every tab forever when the tab that won the leader election of the migration was frozen, throttled or discarded by the browser. The migration leader now writes a heartbeat into the migration status document and waiting tabs take over the migration when the status document was not written for 60 seconds (configurable with `setMigrationLeaderTiming()`). Fixes [#9191](https://github.com/pubkey/rxdb/issues/9191).
- FIX flaky preact-signals reactivity test that asserted the signal value before the change event of the `remote` storage arrived [#9172](https://github.com/pubkey/rxdb/pull/9172)
- FIX query-builder: `.where({ age: { $gt: 3 } })` on a query whose selector had a shorthand value for the same field (for example `find({ selector: { age: 7 } })`) threw `TypeError: Cannot create property '$gt' on number '7'`. In the other direction, `.where({ age: 7 })` silently dropped an existing operator like `{ $lt: 7 }`. The shorthand value is now converted to `$eq` so both conditions are merged. Added a test case in `test/unit/query-builder.test.ts`.
- FIX replication: when the first `start()` of a replication rejected, the error was an unhandled rejection that was not emitted on `error$`, and every later `start()`, `pause()` and `remove()` rejected with the same error because the `startQueue` stayed rejected, so the replication could not be started again without a page reload. A failed start is now emitted on `error$` as `RC_START` and a later `start()` retries it. The internal `start()` calls of `autoStart` and `toggleOnDocumentVisible` no longer create unhandled rejections. Added a test case for it in `test/unit/replication.test.ts`. Fixes [#9127](https://github.com/pubkey/rxdb/issues/9127).
- FIX replication-protocol: the upstream initial sync could call `getChangedDocumentsSince()` on the fork `RxStorageInstance` after the replication was canceled, because it did not re-check the canceled state after it throttled on the running `persistToMaster()` promises. With a fast storage (rxdb-premium IndexedDB) this happened when a schema migration was interrupted via `RxMigrationState.cancel()` which closes the old storage, so the "instance is closed" error ended up as an unhandled rejection. Added a testcase for it in `test/unit/replication-protocol.test.ts`.
- FIX `addCollections()` threw `DB6` for an unchanged schema after the device or app language changed. `sortObject()` uses `localeCompare()`, so in Czech and Slovak ("ch" sorts after "h") the schema hash differed. When the hashes differ, the stored schema is now compared with `deepEqual()` and no error is thrown when the content is equal. [#9128](https://github.com/pubkey/rxdb/issues/9128)
- FIX queries that sort by a nested field (for example `sort: [{ 'address.city': 'asc' }]`) threw `TypeError: Cannot read properties of null` when a document had `null` as the value of the parent object (`address: null`). The nested path lookup now treats a `null` parent like a missing one. Added a test case in `test/unit/rx-query.test.ts`.
- FIX react plugin `useRxDocument` starting with `loading: false` instead of `loading: true` when valid collection and primaryKey are provided. This caused a false "not found" flash on the first render before the subscription resolved. Added equivalent tests to the existing react-hooks test suite. Fixes #8965.
- FIX webmcp plugin causing an unhandled promise rejection when a collection is closed directly after `registerWebMCP()` on a spec-conformant `modelContext` whose `registerTool()` returns a promise [#9172](https://github.com/pubkey/rxdb/pull/9172)
- FIX WebRTC replication was flaky and could spin or stop syncing:
  - The simple-peer connection handler reconnected to the signaling server in a tight loop without delay and crashed in Node.js when the server was not reachable. Reconnects now use an exponential backoff.
  - A failed peer connection was recreated in an endless loop. Peer connections now have a connect timeout, reconnect with a backoff, and signals of outdated connection attempts are ignored instead of throwing.
  - The first replication request of a peer could get lost when it arrived before the own handshake was done, which made the sync hang forever. Requests are now answered independently of the handshake state.
  - Requests to a disconnected peer never resolved. They now fail on disconnect, on timeout (new `requestTimeout` option) and when the remote peer throws, so the replication retries.
  - With three or more peers, change stream events of one master were applied to the replications of all other masters.
  - Messages bigger than the data channel size limit failed. They are now split into chunks.
  - The signaling server now tells the other peers of a room when a peer leaves.
  - Re-enabled the WebRTC replication tests and added tests for an unreachable signaling server, a signaling server restart and big documents with three peers.
  - `RxWebRTCReplicationPool.cancel()` now awaits the cancelation of all replications, so they do not write to the storage after the database was closed.
- FIX replication-protocol: when the upstream had push conflicts, `persistToMaster()` wrote the resolved conflicts to the fork and meta instance even when the replication was canceled while the conflicts were resolved. This caused "already closed" errors when a database was closed during a replication.
- IMPROVE performance of `findByIds()`: the query cache key is no longer built from a sorted copy of all ids. With `3000` ids, `find-by-ids` in the memory performance test went from 4.80ms to 3.26ms. Queries with the same ids in a different order now get their own cache entry, so each result `Map` keeps the order of its own ids.
- IMPROVE performance of the `DocumentCache`: RxDocuments are cached by their revision, and the `_meta.lwt` is compared on lookup instead of being converted to a string for the cache key. `find-by-query` went from 3.32ms to 2.60ms.
- IMPROVE performance of nested property access on RxDocuments: the nested value is no longer looked up again from the document root on each access. `property-access` went from 6.57ms to 4.02ms.
- IMPROVE query planner: string and number fields that are matched with `$eq` are ignored when checking whether the index order matches the sort order, as was already done for boolean and enum fields. The storage no longer has to re-sort these query results. `find-by-query-parallel-4` went from 3.63ms to 2.87ms.
- IMPROVE performance of database and collection creation: schema hashes are cached, so the same schema is not hashed again for each collection or database. `time-to-first-insert` went from 1.40ms to 1.22ms.
- FIX flaky `attachments.test.ts` encryption test that decoded binary ciphertext as base64 and failed about 1 in 4 runs with storages that store the encrypted attachment data as binary [#9193](https://github.com/pubkey/rxdb/pull/9193)
- FIX the storage test `should clean up all deleted documents when multiple are deleted` failed from time to time when the storage uses another instance of `now()` than the test, like the premium storages in their integration tests. The test now waits until the deletion time is in the past before it runs `cleanup(0)`.
- ADD tests that parallel `bulkWrite()` calls and a schema migration with multiple batches keep all documents when `multiInstance: false` is used. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX `webmcp.test.ts` failed in browsers with native WebMCP support (like Chromium 154) because the polyfill does not install its testing shim when `document.modelContext` already exists. The test now removes the native getter while it runs and restores it afterwards.

#

### RxDB Server
- FIX the replication test `create read update delete` did not cancel its live replication before it closed the databases. The replication kept pulling from the closed server and `ensureReplicationHasNoErrors()` threw `fetch failed` while the next test (`should give a 426 error on outdated versions`) was running, which made that test fail from time to time.

#

### RxDB Premium
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) Multiple writes within the same write-run all wrote to `changes.json` at offset 0 instead of appending, which left invalid JSON on disk while the run was in flight. When the process was killed in that window, the database could no longer be opened (`SyntaxError: Expected ',' or ']' after array element in JSON`).
- FIX (storage-filesystem-node, storage-opfs and all other filesystem based storages) When the process died during a cleanup after the index files were written but before the `changelog.txt` was emptied, the next start applied the changelog operations a second time on top of the already updated index files. This corrupted the index state (lost documents, duplicated rows with stale byte positions) and the next cleanup or read failed with `SyntaxError: Expected ',' or ']' after array element in JSON at position ...`. The changelog now starts with an epoch header and the index files remember the epoch and the amount of operations they already contain, so operations are never applied twice. Index and changelog files of older versions are still readable.
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX (storage-indexeddb) With `multiInstance: false`, parallel `bulkWrite()` calls with more than 16 documents overwrote each other's WAL content, so whole batches were lost without an error. This dropped documents during schema migrations that needed three or more batches. See [#9145](https://github.com/pubkey/rxdb/issues/9145)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)

### 17.5.0 (20 August 2026)

- CHANGE Update the [Angular example](https://github.com/pubkey/rxdb/tree/master/examples/angular) and the [Ionic example](https://github.com/pubkey/rxdb/tree/master/examples/ionic) from Angular 21 to Angular 22. Both examples now use TypeScript `6.0` because `@angular/build` v22 requires it.
- CHANGE Update the `@angular/core` devDependency that the [reactivity-angular plugin](https://rxdb.info/reactivity.html) is built and type checked against from `21.2.18` to `22.1.0`. The `@angular/core` peer dependency stays optional and unpinned, so RxDB keeps working with older Angular versions.
- FIX dexie RxStorage: the reference counting in `dexie-helper.ts` never closed the underlying Dexie connections and never evicted the state cache entry, so the connections leaked and creating a database with the same name again after the IndexedDB databases were deleted threw `DatabaseClosedError`. Added a testcase for it in `test/unit/rx-storage-dexie.test.ts`. [#8793](https://github.com/pubkey/rxdb/issues/8793)
- IMPROVE Serve the docs favicon as `.ico` in addition to the `.svg`, so browsers without SVG favicon support fall back to `/files/logo/icon.ico`.
- FIX Running `tsc --noEmit` inside `docs-src/` reported 482 type errors. The docs tsconfig now sets `allowImportingTsExtensions` (the RxDB sources in `src/` use explicit `.ts` file endings) and the `@theme/*` module declarations of the Docusaurus theme packages are referenced, so the swizzled components in `docs-src/src/theme/` resolve. The remaining errors in the docs components and in a few `src/` files were fixed, the docs typecheck is clean now.
- FIX `deleteFolder()` of the [backup plugin](https://rxdb.info/backup.html) used the deprecated `fs.rmdirSync(path, { recursive: true })`, it now uses `fs.rmSync()`.
- ADD Discord chat hint to RxDB error messages so users can ask for help at https://rxdb.info/chat
- FIX An interrupted schema migration could never complete. Documents that were already stored in the new storage were pushed with `assumedMasterState: undefined`, so the replication protocol reported each of them as a conflict. Resolving these conflicts wrote the new document state back into the old storage which emitted on the fork change stream and started the same cycle again, so `addCollections()` never resolved and the migration spun conflict cycles until the tab ran out of memory. Push-conflicts of the migration replication are now ignored as intended and the document that is already stored in the new storage is kept.
- FIX Canceling a running schema migration left the storage instances that the migration had opened behind. `RxMigrationState.cancel()` now closes them, so an interrupted migration no longer leaks the old storage instance, its replication meta storage and their multi-instance BroadcastChannel reference.
- FIX schema migration would leave the leader-election `BroadcastChannel` open when the migration threw (for example when a `migrationStrategy` failed), keeping the tab leader forever and blocking other tabs from running the migration. The channel is now closed on every code path. (https://github.com/pubkey/rxdb/pull/7827)
- FIX `useLiveRxQuery` never unsubscribed from the live query because `useEffect` dropped the cleanup returned by the async `runQuery` callback. Added an unmount test in `test/react/react-hooks.test.tsx`. [#8964](https://github.com/pubkey/rxdb/issues/8964)
- CHANGE Update `graphql` from `16.14.2` to `17.0.2`. GraphQL.js v17 requires Node.js `22` or newer, so `npm install rxdb` on older Node.js versions prints an `EBADENGINE` warning for the `graphql` package. RxDB itself does not import from `graphql`, it is only needed as the peer dependency of `graphql-ws` and for the GraphQL servers in the tests and examples. The dev dependencies `graphql-http` and `graphql-subscriptions` still declare a peer dependency range that stops at v16, they are pinned to the root `graphql` version via `overrides`. See the [GraphQL.js v16 to v17 upgrade guide](https://www.graphql-js.org/upgrade-guides/v16-v17/).
- CHANGE Update `graphql-ws` from `5.16.2` to `6.2.0`. The GraphQL replication now imports the client from `graphql-ws/client` instead of the package root, so bundles no longer pull in the `graphql-ws` server code and its `graphql` peer dependency. Users who run their own `graphql-ws` server have to remove the `/lib/` part from their imports (`graphql-ws/lib/use/ws` becomes `graphql-ws/use/ws`) and, when they use the `schema`, `context`, `onSubscribe`, `onOperation`, `onError`, `onNext` or `onComplete` server hooks, adapt them to the new argument list where the full message was replaced by the `id` and the `payload`. See the [graphql-ws v6 migration notes](https://github.com/enisdenjo/graphql-ws/blob/master/CHANGELOG.md#600).
- CHANGE Raise the required Node.js version from `18` to `20` because `graphql-ws` v6 no longer supports Node.js 18, which reached its end of life in April 2025.
- ADD `exportJSON()` of the [json-dump plugin](https://rxdb.info/json-import-export.html) now supports the `attachments: true` option to include the attachments data as base64 strings in the dump. `importJSON()` restores these attachments. The default is `false` so that dumps stay small. Added testcases. [#8924](https://github.com/pubkey/rxdb/issues/8924)
- FIX The `JD1`, `JD2` and `JD3` error messages linked to the backup plugin page. They now link to the new [JSON Import and Export](https://rxdb.info/json-import-export.html) page which documents the `json-dump` plugin. [#8924](https://github.com/pubkey/rxdb/issues/8924)
- FIX `RxDatabase.close()` resolved before the leader election was finished and before the broadcast channel was closed, which made a still running election post on the already closed channel [#8893](https://github.com/pubkey/rxdb/issues/8893)
- UPDATE `broadcast-channel` to `7.4.0` which stops a dead leader elector from becoming leader and posting on a closed channel [#8893](https://github.com/pubkey/rxdb/issues/8893)
- FIX Make the testcase `groups live query write bursts before _ensureEqual when enabled` no longer fail randomly. The `auditTime()` window of `liveQueryUpdateThrottleTime` opens with the change event of the first insert, not when the write burst is done. On slow storages and loaded CI machines the burst itself took longer than the throttle time, so `_ensureEqual()` legitimately ran while the later inserts were still going on. The testcase now measures the wall clock time of the burst, only asserts when the burst did fit into the throttle window, and retries the burst otherwise.
- IMPROVE Reduce the ESM bundle size by no longer down-transpiling native class syntax in the `dist/esm` build. The class-lowering babel transforms now only run for the CJS/es5 build, which removes the `@babel/runtime` helper imports (`inheritsLoose`, `createClass`, `readOnlyError`, `wrapNativeSuper`) from the ESM output. This shrinks the measured core+memory bundle from 45088 to 44279 bytes gzip (~1.8%) and removes `@babel/runtime` from the ESM tree entirely. The CJS build and all other syntax transforms are unchanged.
- CHANGE Remove the `reconnecting-websocket` dependency, which was unmaintained since 2020. The [websocket replication](https://rxdb.info/replication-websocket.html) now uses a small reconnecting websocket client that ships with RxDB itself. The behavior stays the same: the client reconnects with an exponential backoff and queues the messages that are sent while it is not connected. A connection attempt that does not open within the connection timeout now emits the new error code `RC_WEBSOCKET_TIMEOUT` on the `error$` stream of the replication.
- FIX [replication-microsoft-onedrive] Make realtime sync reliable by sending a durable signaling message on every push in addition to the ephemeral WebRTC `RESYNC` ping. A ping to a peer whose WebRTC datachannel is not connected (handshake not finished yet or the connection dropped) was silently lost with no other trigger to re-pull, which made the `should realtime sync on both sides` test flaky. Peers now also converge over the polled signaling channel and keep the poll backoff responsive while there is traffic.
- IMPROVE Add field-level comments to the `RxJsonSchema` typings so coding agents and IDE users see the RxDB-specific schema rules (`ref`, `final`, `default`, `maxLength` on indexed strings, `minimum`/`maximum`/`multipleOf` on indexed numbers) directly at the fields. Also document that schema `title` and `description` are read by LLMs when plugins like [webmcp](https://rxdb.info/webmcp.html) pass the JSON schema to AI agents. [#8832](https://github.com/pubkey/rxdb/pull/8832)
- Update the [Svelte example](https://github.com/pubkey/rxdb/tree/master/examples/svelte) from Svelte 4 to Svelte 5 with runes. Shared state now lives in a `store.svelte.js` module with `$state`, and the RxDB query subscription is created in an `$effect` so it is cleaned up when the component is destroyed.
- FIX In the Svelte example, saving an already existing note threw because `RxDocument.update()` was used without the `update` plugin being added. The note editor now uses the core `incrementalPatch()` method. Also added an e2e testcase that edits an existing note.
- FIX The [Tauri example](https://github.com/pubkey/rxdb/tree/master/examples/tauri) e2e testcase `should insert a hero` asserted on the rendered hero after a fixed `browser.pause(100)`. On a slow CI runner the insert through the SQLite storage plus the re-render of the query subscription takes longer than that, so the testcase failed with `Expected length: 1, Received length: 0`. It now waits for the hero element to exist instead of pausing for a fixed time. (https://github.com/pubkey/rxdb/pull/8919)
- Refactored the [WebMCP plugin](https://rxdb.info/webmcp.html) internally so that the tool definitions are built separately from their execution. This does not change the registered tools, their names, descriptions or input schemas. Added testcases for the new internal structure.
- Added the `modelContext` option to register the WebMCP tools at the registry of another document, for example an iframe.
- FIX The WebMCP plugin read the tool registry from `navigator.modelContext`, which the [May 27, 2026 WebMCP draft](https://github.com/webmachinelearning/webmcp/pull/184) moved to `document.modelContext`. It now prefers `document.modelContext` and falls back to `navigator.modelContext`.
- FIX The WebMCP plugin unregistered its tools with `unregisterTool()`, which the April 23, 2026 WebMCP draft removed. Tools are now registered with an `AbortSignal` and unregistered by aborting it.

#

### RxDB Server
- FIX (rx-server) the replication `/push` endpoint leaked documents that the `queryModifier` does not allow the client to see. Pushing a write for a foreign document id returned the full stored document inside the conflict response. The current server state of a written document is now checked against the `queryModifier` and non-matching writes are answered with `403 Forbidden`.

#

### RxDB Premium
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)

### 17.4.0 (13 July 2026)

- ADD test to ensure `awaitDocumentPushed()` resolves after a document push first had a conflict that was later resolved. (https://github.com/pubkey/rxdb/issues/8632)
- ADD `replicationState.awaitDocumentPushed(rxDocument)` which returns a promise that resolves once the given `RxDocument` state was successfully pushed to the server. (https://github.com/pubkey/rxdb/issues/8632)
- ADD Datenschutzerklärung / Privacy Policy page (German and English) at `/privacy/`, set to `noindex`, and linked in the docs footer next to the Legal Notice.
- ADD `replicationState.conflict$` observable that emits each conflict that was reported by the remote in the response of the push handler, together with the output of the conflictHandler that resolved it. (https://github.com/pubkey/rxdb/pull/8742)
- Add a `create-sem-page` Claude skill that generates a new SEM landingpage under `docs-src/src/pages/sem` from a slug plus 3 titles, 3 descriptions and 3 sets of bulletpoints that are a/b tested against each other. Adds the `getSemVariation()` helper in `docs-src/src/components/a-b-tests.tsx` for stable per visitor variation assignment and tracking. See https://github.com/pubkey/rxdb
- FIX broken links on the [alternatives](https://rxdb.info/alternatives.html) page. Ten alternative article pages had a redundant `alternatives/` prefix in their `slug` frontmatter, which Docusaurus resolves relative to the file directory and produced doubled URLs like `/articles/alternatives/alternatives/aws-amplify-datastore-alternative.html`.
- FIX `awaitDocumentPushed()` never resolved for documents that were already pushed when the storage uses a non-default checkpoint format, like the sharding RxStorage. It now compares the document state with the assumed master state from the replication meta instance instead of the push checkpoint. (https://github.com/pubkey/rxdb/issues/8632)
- FIX CI failing on dependency-update PRs with `ETARGET No matching version found` by removing `NPM_CONFIG_PREFER_OFFLINE` from the workflows so npm revalidates cached registry metadata.
- FIX Reserve explicit `width`/`height` on the docs images that Google Search Console reported with Cumulative Layout Shift (CLS), starting from the [localStorage article](https://rxdb.info/articles/localstorage.html). Covers the two in-article RxDB logos, the navbar logo, the footer logo, the footer community icons, and the "Was this page helpful?" thumbs-up and Discord icons so the browser reserves space before the SVGs load.
- FIX Add an accessible `aria-label` to the icon-only Discord and GitHub navbar links and an `alt` text to the footer Discord icon.
- CHANGE Replace the raw centered logo `<img>` HTML in all articles with a reusable `RxdbLogo` MDX component that derives an explicit `height` from the `width`, so every article reserves image space and avoids CLS.
- CHANGE Emit source maps in the production docs build (`devtool: 'source-map'`) so tools like Lighthouse can map the minified bundle back to the source and give more detailed tips.
- FIX document the non-premium collection limit in the addCollections docs and premium pricing page, linked to #8614
- FIX dev-mode: `COL13` and `COL16` errors now report the type of the invalid value instead of a constant wrong type, and the field name check no longer accepts square brackets in field names because they cannot be used as javascript variables.
- FIX `DocumentCache` no longer downgrades the cached latest document state when an older change event arrives out of order in multiInstance mode. This prevents two instances from diverging and fixes a flaky `upsertLocal()` concurrency test. Fixes #8609
- Fix `npm run docs:build` so it installs `docs-src` dependencies when needed before building the docs.
- FIX Add accessible `alt` text to the "Was this page helpful?" thumbs-up and thumbs-down icons in the docs footer that an accessibility audit flagged as missing the `alt` attribute.
- FIX reduce RxDB bundle size by using the internal `flatClone()` helper in `RxSchema` instead of importing it from `event-reduce-js`
- FIX Handle 409 conflict errors and retry in `upsertLocal` to prevent concurrency hazards with other browser tabs. Fixes #8609
- FIX: `createEmptyFile()` in the Microsoft OneDrive replication plugin now uses the POST response body directly instead of an extra `listFilesInFolder` call, avoiding a race condition. The test assertion for `fileId.length` was also relaxed to `> 0` since the mock server can generate short IDs.
- FIX: Increased the `OPEN_COLLECTIONS` retry timeout from 1050ms (35×30ms) to 9000ms (300×30ms) to prevent false COL23 errors when using slow storage backends like MongoDB where tests hold collections open for several seconds. Also fixed `startTime` tracking so `timeInRetry` in the error now reflects the total wait time.
- FIX: queries with `$gt`/`$lt` bounds outside the schema `minimum`/`maximum` now correctly include boundary documents instead of excluding them due to index-string clamping. Fixed [#8601](https://github.com/pubkey/rxdb/pull/8601)
- FIX SEM landingpages always showed the first variation after clearing localStorage. `getSemVariation()` in `docs-src/src/components/a-b-tests.tsx` returned an in-memory cached index before reading localStorage, so clearing storage had no effect until a full page reload reset the module state (which does not happen on client side navigations or with dev server hot module replacement). localStorage is now the single source of truth, so a cleared storage reliably re-randomizes one of the variations. See https://github.com/pubkey/rxdb
- Removed the appended `| RxDB - JavaScript Database` site-title suffix from SEO page titles by swizzling the `PageMetadata` theme component, so the `<title>` and `og:title` now contain only the page title. See https://github.com/pubkey/rxdb
- FIX storage-sqlite: removed `console.dir` calls which are `undefined` in production React Native / Hermes runtimes and threw `TypeError: undefined is not a function` inside `openSqliteTransaction`, masking the real SQLite error and bypassing the `BEGIN;` retry loop. [#8635](https://github.com/pubkey/rxdb/issues/8635)
- FIX utils: `getFromObjectOrThrow()` no longer throws on existing falsy values like `0`, `''` or `false`, and `flattenObject()` no longer drops keys whose value is `null`.
- Fix WebMCP v3 tests by resetting the WebMCP polyfill state between unit tests so `navigator.modelContextTesting` is reinstalled reliably after each test run. Related to PR https://github.com/pubkey/rxdb/pull/8673
- IMPROVE query planner: `$in` queries on indexed fields now limit the scanned index range to the min/max of the given values instead of doing a full scan. This makes `$in` queries with multiple values use the index in all RxStorage implementations that use the RxDB query planner. [#8631](https://github.com/pubkey/rxdb/issues/8631)
- CHANGE Display Pro and Pro Plus tier pricing as per-month figures, update title to "RxDB for Professionals", merge subtitles, and clean up redundant header sections.
- Disallow crawling of the published `.md` files (generated for the llms.txt via `generateMarkdownFiles`) in `robots.txt` so the raw markdown sources do not appear as duplicate content in search engines. See https://github.com/pubkey/rxdb
- Add an optional `sem.bulletpoints` field to the landingpage `SemPage` config so SEM pages can customly define and a/b test the hero section bulletpoints like "Build apps that work offline". When not set, the default bulletpoints are used. See https://github.com/pubkey/rxdb
- Add SEM landingpage `gaawsds1` (a/b testing 3 title/description/bulletpoint variations for migrating off deprecated offline sync) at `/sem/gaawsds1.html`.
- Add SEM landingpage `gaawsds2` (a/b testing 3 title/description/bulletpoint variations for the open-source local-first database) at `/sem/gaawsds2.html`.
- Add SEM landingpage `gaawsds3` (a/b testing 3 title/description/bulletpoint variations for reliable offline sync you control) at `/sem/gaawsds3.html`.
- Add SEM landingpage `gaencdb1` (encrypted local database for JavaScript apps) that a/b tests 3 title, description and bulletpoint variations at `/sem/gaencdb1.html`.
- Add SEM landingpage `gaencdb2` (field-level encryption for JavaScript and TypeScript apps) that a/b tests 3 title, description and bulletpoint variations at `/sem/gaencdb2.html`.
- Add SEM landingpage `gaencdb3` (encrypt local app data on web and mobile) that a/b tests 3 title, description and bulletpoint variations at `/sem/gaencdb3.html`.
- ADD SEM landingpages `/sem/gaidxdb1.html`, `/sem/gaidxdb2.html` and `/sem/gaidxdb3.html`, each a/b testing 3 variations of the hero title, description and bulletpoints.
- Added SEM landingpage `gajsondb1` (JSON database for JavaScript apps) that a/b tests 3 title, description and bulletpoint variations.
- Added SEM landingpage `gajsondb2` (open-source NoSQL JSON database) that a/b tests 3 title, description and bulletpoint variations.
- Added SEM landingpage `gajsondb3` (real JSON database vs JSON files) that a/b tests 3 title, description and bulletpoint variations.
- Add SEM landingpage `garealm1` (maintained local database with realtime sync for teams migrating off deprecated mobile sync) that a/b tests 3 title, description and bulletpoint variations at `/sem/garealm1.html`.
- Add SEM landingpage `garealm2` (local-first JavaScript database with self-hostable sync) that a/b tests 3 title, description and bulletpoint variations at `/sem/garealm2.html`.
- Add SEM landingpage `garealm3` (replace a deprecated mobile sync stack with self-hosted RxDB replication) that a/b tests 3 title, description and bulletpoint variations at `/sem/garealm3.html`.
- FIX: The hero section now renders the `text` of a SEM page so that the a/b tested text variations of the `sem` landingpages are shown instead of always displaying the hardcoded default text.
- Added a test case in `migration-schema.test.ts` to verify how RxDB behaves when a schema migration strategy produces a document that does not match the target schema. Fixes #8607
- Updated `google-drive-mock` to `1.2.0` and fixed `isTransactionTimedOut` to use the v2 API to fetch the file `modifiedDate` and `ETag` header, since the v3 API no longer returns `etag` in the response body.

#

### RxDB Premium
- FIX (storage-memory-mapped) Fixed a bug where `bulkUpsert` of an existing document would not survive a database reopen. The background persistence flush used `return` instead of `continue` inside the write-tasks loop, causing any remaining batched writes to be silently dropped whenever one write task produced no written documents (e.g. when a conflicting insert yields an empty result). See [rxdb-premium-issues#24](https://github.com/pubkey/rxdb-premium-issues/pull/24)
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)

### 17.3.0 (28 May 2026)

- TEST add reproduction for composite primary key auto-fill when only `name` and `number` are set in a `preInsert` hook without `id` (https://github.com/pubkey/rxdb/pull/8527)
- DOCS expand `partial-sync.md` to fully describe what partial sync is, when to use it, how to implement it with multiple `replicateRxCollection` states, per-scope checkpoints, document tagging via `pull.modifier`/`push.modifier`, scope cleanup, real-time pull streams, and tradeoffs.
- FIX allow `preInsert` hooks to set composite primary key fields (for example `name` and `number`) without manually setting `id`, so RxDB computes the composite primary key afterwards (https://github.com/pubkey/rxdb/pull/8527)
- FIX live-query subscriptions being delayed under concurrent writes, by using a fixed `promiseWait(20)` in the `_execOverDatabase()` rerun path instead of increasing the wait time with each rerun [#8444](https://github.com/pubkey/rxdb/issues/8444)
- FIX schema using `patternProperties` with square bracket character classes no longer gets incorrectly interpreted as an array index in dev-mode schema validation. [#8522](https://github.com/pubkey/rxdb/pull/8522)
- FIX Use the lighter background color `var(--bg-color)` for pricing tiers on the premium page.
- FIX Add `IconChevronsRight` component and use it as the icon for all pricing tier buttons on the premium page.
- FIX Keep `IconArrowUpRight` component for future use.
- FIX Update `.pricing-tier` styling in `custom.css` to use `width: 90%` on screens smaller than 768px.
- FIX Position `tier-note` elements at the very top of each tier header block.
- FIX Add a tablet media query to limit `.pricing-tiers` max-width to `560px` for screen sizes between 769px and 1120px to enforce a balanced 2-2 layout.
- FIX React `RxDatabaseProvider` TypeScript typings to accept `RxDatabase` instances with concrete typed collection maps that do not use a string index signature
- FIX generated `.d.ts` files under `dist/types/` contained `.ts` extension import specifiers that TypeScript with `moduleResolution: "bundler"` could not resolve, causing reactive field types (`doc.field$$`) to degrade to `Signal<unknown>` in Angular projects. `scripts/fix-types.mjs` now rewrites all generated declaration files. See [#8488](https://github.com/pubkey/rxdb/issues/8488)
- ADD `replication-google-drive` `space: 'drive' | 'appDataFolder'` option to sync into Google Drive's hidden per-application data folder. When set to `appDataFolder`, the plugin stores data under the `appDataFolder` root, scopes every `files.list` request with `spaces=appDataFolder`, and makes `folderPath` optional. Requires the `https://www.googleapis.com/auth/drive.appdata` OAuth scope.
- FIX writes to an `RxCollection` while a schema migration is pending or running now fail fast with a clear `COL25` error instead of racing the migration and surfacing as `RC_PUSH`.
- ADD `replication-google-drive` plugin now supports attachment replication. Attachment binary data is stored as base64 in a separate `_attachments_data` field of the document JSON file on Google Drive, keeping `_attachments` as clean stubs. Attachment replication is enabled automatically when the collection schema has `attachments: {}` defined and can be disabled by passing `attachments: false` to `replicateGoogleDrive()`.
- ADD `replication-microsoft-onedrive` plugin now supports attachment replication. Attachment binary data is stored as base64 in a separate `_attachments_data` field of the document JSON file on OneDrive, keeping `_attachments` as clean stubs. Attachment replication is enabled automatically when the collection schema has `attachments: {}` defined and can be disabled by passing `attachments: false` to `replicateMicrosoftOneDrive()`.
- REFACTOR move the attachment serialisation helpers (`serializeDocAttachments`, `deserializeDocAttachments`, `stripAllAttachmentDataForComparison`) to `src/replication-protocol/helper.ts` so they can be shared between the google-drive and microsoft-onedrive replication plugins.

#

### RxDB Premium
- FIX (storage-indexeddb) Eliminated unhandled `TransactionInactiveError` rejections that occurred during bulk replication pulls when concurrent reads hit the WAL flush window. See [#8497](https://github.com/pubkey/rxdb/issues/8497)

### 17.2.0 (4 May 2026)

- ADD React `useRxDocument(collection, primaryKey)` hook for subscribing to a single document by primary key with live updates
- ADD React `useReplicationStatus(replicationState)` hook that exposes `syncing`, `error`, `lastSyncedAt`, and `canceled` from replication observables
- DOCS Mark `liveQueryUpdateThrottleTime` as a beta feature in the documentation
- DOCS Move the main `liveQueryUpdateThrottleTime` documentation to `rx-query.md`; `rx-database.md` and `rx-collection.md` now only list the option with a short description and a link
- FIX `allAttachments$` observable emitting a new value on every document revision even when the set of attachments is unchanged, by filtering emissions with `distinctUntilChanged` based on attachment ids and digests
- FIX `RxAttachment.remove()` not cleaning up binary attachment data from storage, because `categorizeBulkWriteRows()` only iterated over the new document's `_attachments` and never detected attachments removed between revisions
- FIX attachments-compression `isCompressibleType()` not stripping RFC 2045 parameters (e.g. `; charset=utf-8`) from MIME types, causing attachments with a charset-qualified type like `application/json; charset=utf-8` to silently bypass compression when matched against exact patterns like `application/json`
- FIX backup plugin not removing the folder of a deleted document when the change batch only contained deletions, because `findByIds()` returned an empty map and the loop exited early before running the deletion handler
- FIX `RxCollection.cleanup()` returning `undefined` instead of `boolean` as declared by its TypeScript return type, because the cleanup plugin implementation did not return the result from `cleanupRxCollection()`
- FIX CRDT plugin `bulkInsert` hook not including the composite primary key in CRDT operations, causing the primary key field to be lost during conflict resolution rebuild for schemas that use a composite primary key
- ADD dev-mode check (SC43) to prevent encrypted fields from being nested inside other encrypted fields. When a parent path is encrypted, the entire object is encrypted so child paths must not be listed separately in the `encrypted` array.
- FIX `findByIds()` query operations `modify()`, `patch()`, `incrementalModify()`, `incrementalPatch()`, and `incrementalRemove()` returning an Array instead of a Map. Also fix `findByIds().remove()` crashing with `TypeError: docs.remove is not a function` because it did not handle the Map return type from `findByIds()`.
- FIX `getJsonSchemaWithoutMeta()` not removing internal meta field references (`_deleted`, `_meta.lwt`) from indexes, while correctly removing them from properties and required, causing the returned schema to be internally inconsistent
- FIX `getLocal()` returning a deleted local document from the document cache instead of `null`, causing inconsistent behavior between cache hits and storage lookups after a local document is removed
- FIX `replication-google-drive` plugin requesting `etag` in the Google Drive v3 list API `fields` parameter, which is rejected by the real API; etag is now fetched separately via the v2 API
- FIX `RxLocalDocument.get$()` on nested object/array paths emitting spurious values when unrelated document fields changed, because `distinctUntilChanged()` used reference equality which always fails for non-primitive values across document revisions
- FIX database-level `RxLocalDocument.$` observable emitting events from a collection-level local document that shares the same id, because the filter on the database event stream only checked `isLocal` and did not exclude events that originated from a collection
- FIX localstorage storage `remove()` not deleting attachment data from localStorage, causing orphaned attachment entries to remain after the storage instance is removed
- FIX schema migration not forwarding `_attachments` across chained migration strategies, so later strategies received the document with `_attachments` as `undefined` when an earlier strategy returned a new object without forwarding them, breaking the `WithAttachments<DocData>` contract and preventing strategies from reading or mutating attachment metadata as described in the docs
- FIX schema migration losing attachments when the migration strategy returns a new object, because `migrateDocumentData()` never restored `_attachments` after running the strategies while `_meta` and `_deleted` were restored
- FIX `RxMigrationState.migratePromise()` returning `count.percent: 0` instead of `100` when the migration status is `DONE` and no migration was needed, which is inconsistent with the `updateStatus()` logic that correctly sets percent to `100` when total is `0`
- FIX ORM attachment-method names conflicting with built-in `RxAttachment` methods (`getData`, `getStringData`, `getDataBase64`, `remove`) not being validated, silently shadowing the built-in method on every attachment instance and preventing users from retrieving their attachment data. Dev-mode now throws a clear `RxError` (COL17) during collection creation.
- FIX ORM document method names conflicting with schema-generated suffixed getters (`field$`, `field$$`, `field_`) not being validated, causing a `TypeError` crash at runtime instead of a clear `RxError` (COL18) during collection creation
- FIX `RxDatabase.password` being an enumerable property, which could leak the plaintext password through `Object.keys()`, object spreading, `Object.assign()`, or `JSON.stringify()` in logging and error reporting contexts
- FIX `RxPipeline` error state blocking unrelated reads on the destination collection, because the pipeline's `waitBeforeWriteFn` hook always called `awaitIdle()` which re-throws the stored handler error forever. After a handler throws, reads on the destination collection now proceed normally instead of re-throwing the pipeline error.
- FIX `RxPipeline` deadlock when multiple pipelines share the same destination collection and their handlers read from the destination, because each pipeline's `waitBeforeWriteFn` only recognized its own flagged function name in the stack instead of any pipeline's flagged function prefix
- FIX `RxDocument.populate()` throwing `DOC6` for array fields when `ref` is defined on `items` instead of on the array field itself, even though `createRxSchema` accepts both patterns
- FIX `RxDocument.populate()` silently returning `null` for invalid schema paths and non-ref fields when the value at that path was falsy. The documented `DOC5` / `DOC6` errors are now thrown consistently, regardless of whether the document has a value at the given path.
- FIX `populate()` on array ref fields returning documents in wrong order when two documents reference the same set of IDs in different order, because `findByIds` query cache deduplication reused a cached query whose Map iteration order matched the first caller instead of preserving each document's own ref array order
- FIX query-builder operators (`gt`, `lt`, `ne`, `in`, etc.) silently dropping the implicit `$eq` condition when a selector shorthand value (e.g. `{ age: 5 }`) was used and then another operator was chained on the same field via the query-builder API
- FIX default cache replacement policy not evicting executed unsubscribed queries when subscribed queries caused the total cache size to exceed `tryToKeepMax`, because the eviction count was calculated from only the unsubscribed query count instead of the total cache size
- FIX React hooks `useRxQuery` and `useLiveRxQuery` initializing `loading` state as `false` instead of `true`, causing components to briefly render with empty results before the query resolved [#8292](https://github.com/pubkey/rxdb/pull/8292)
- FIX remote storage `remove()` not unsubscribing from internal subscriptions and not completing the `changeStream()` observable, unlike `close()` which correctly performs both cleanup steps
- FIX replication upstream marking documents as successfully pushed when the replication is paused during a push retry, because `masterWrite()` returns an empty conflicts array on pause and the upstream updates the meta instance and checkpoint without verifying the push actually succeeded, causing those documents to never be retried on resume
- FIX replication `sent$` observable emitting documents in the master format (with the user-defined `deletedField`) instead of the typed `WithDeleted<RxDocType>` format (with `_deleted: boolean`), because the `deletedField` swap mutated the same row object that was later forwarded to subscribers
- FIX replication `sent$` observable emitting `null` for documents that were filtered out by a `push.modifier` returning `null`, violating its `Observable<WithDeleted<RxDocType>>` type and falsely reporting filtered documents as sent to the endpoint
- FIX RxState `_cleanup()` not returning `true` on completion, causing the cleanup plugin loop to never terminate and run indefinitely
- FIX RxState `$` observable emitting duplicate and stale values on each write because both `_ownEmits$` and `collection.eventBulks$` triggered emissions for own-instance events
- FIX `RxState.get$()` (and the `field$` proxy accessor) emitting a stale value when subscribed after the state was modified, because `startWith()` eagerly captured the current value at observable creation time instead of at subscription time
- FIX(types) `RxDocument.collection` losing the `Reactivity` generic because it was passed as the third type argument to `RxCollection` (which is `StaticMethods`) instead of the fifth, causing `doc.collection.find().$$` and similar calls to be typed as the default reactivity instead of the user's custom reactivity type
- FIX `RxDocument.$` observable emitting stale document state when subscribed after the document was modified, because `startWith()` eagerly captured the latest data at observable creation time instead of at subscription time
- FIX `RxState.set()` permanently breaking the write queue when a user-supplied modifier throws, causing all subsequent `set()` calls to reject with an unrelated `SNH` error instead of performing the write
- FIX storage `query()` returning all matching documents when the caller passes `limit: 0` in the mango query, because the truthy check `query.limit ? query.limit : Infinity` treated `0` as "no limit was set" (affects memory, dexie, localstorage, foundationdb, denokv, sqlite, mongodb storages and the query-builder plugin).
- FIX `getStartIndexStringFromLowerBound()` and `getStartIndexStringFromUpperBound()` using space character (`\x20`) as the minimum boundary for string index fields, causing documents with string values containing control characters (codepoints below 32, e.g. `\t`, `\n`) to fall below the index scan range and be silently excluded from query results and counts
- FIX WebMCP `changes` tool returning documents with internal meta fields (`_meta`, `_rev`, `_attachments`, `_deleted`) instead of stripping them like the query, insert, upsert, and delete tools do via `toJSON()`

#

### RxDB Server
- FIX invalid CORS response when the server is configured with the default `cors: '*'`. The express adapter always sends `Access-Control-Allow-Credentials: true`, but combining that with `Access-Control-Allow-Origin: *` is rejected by browsers per the CORS spec, so credentialed (cookie/auth-header) requests from any cross-origin client would fail. The adapter now reflects the request `Origin` back when `cors` is `'*'`, keeping the "allow from anywhere" semantics while staying compatible with credentials.
- FIX false conflicts during replication push when a `serverOnlyField` is absent from the stored server document (e.g. because the field is optional and was never set). `mergeServerDocumentFieldsMonad` previously wrote a `null` value for the missing field onto the merged `assumedMasterState`, so the extra key caused `masterWrite`'s `isEqual` check to report a conflict that did not actually exist, silently reverting the client's update. The helper now deletes the property in that case so the merged row matches the stored master state.
- FIX replication pull URL not URL-encoding the checkpoint `id`. When a document's primary key contained URL-reserved characters (for example `&`, `#`, `=`), the URL was parsed incorrectly on the server, causing the checkpoint to be truncated. With `batchSize: 1` this could make the pull loop never advance past such a document. The client now encodes the `id` with `encodeURIComponent`.
- FIX replication `/push` endpoint allowing clients to populate `serverOnlyFields` when inserting NEW documents. `mergeServerDocumentFieldsMonad` returned the client document unchanged when no server-side document existed yet, so a client-supplied value for a server-only field was passed through to `replicationHandler.masterWrite()` and persisted on the server. The merge now strips server-only fields from the client document when the server has no prior state for it, matching the documented contract that clients cannot do writes where one of the `serverOnlyFields` is set. The REST `/set` endpoint already stripped these fields explicitly, so it was unaffected.
- FIX conflict handling for new documents pushed via replication when `serverOnlyFields` are configured. `mergeServerDocumentFieldsMonad` incorrectly transformed a falsy `assumedMasterState` (used for new document inserts) into an object and set server-only fields to `null` on `newDocumentState`, causing schema validation failures and false conflicts.
- FIX replication `/push` endpoint allowing clients to populate `serverOnlyFields` when inserting NEW documents. Updates of existing documents already preserved the stored server value via `mergeServerDocumentFields`, but inserts (no `assumedMasterState` / no existing serverDoc) passed the client document straight into `masterWrite`, so any value the client sent for a server-only field was persisted. The handler now strips server-only fields from the new document state on insert, matching the behavior of the REST `/set` endpoint and the documented contract that clients cannot do writes where one of the `serverOnlyFields` is set.
- FIX missing `await` in `RxRestClient.get()`, `RxRestClient.set()`, and `RxRestClient.delete()` methods. The `postRequest()` call was not awaited before calling `handleError()`, which caused server errors (e.g. 403 Forbidden from `changeValidator`) to be silently swallowed instead of thrown to the caller.
- FIX REST client `observeQuery` not URL-encoding the base64 query string. Standard base64 contains `+` and `/`; in a URL query parameter `+` is decoded by the server as a space, so the server's `atob` rejected the corrupted string with `Invalid character` and the SSE handler crashed silently after the response headers were already sent. Any query whose base64 contained `+` or `/` (for example, queries that filtered by a unicode value such as `firstName: { $eq: 'ûÿþ' }`) would never deliver a document and the client just hung. The base64 is now passed through `encodeURIComponent` before being appended to the URL.
- FIX REST `/delete` endpoint returning 403 Forbidden when `serverOnlyFields` is configured. The delete handler passed full documents (including server-only fields) to the `changeValidator`, which always rejected them because the wrapper checks for the presence of server-only fields. Now the server-only fields are stripped before validation, consistent with the `/set` endpoint behavior.
- FIX REST `/query/observe` endpoint not rejecting `$regex` queries with a proper 400 response. The `queryModifier` wrapper throws on `$regex` selectors to prevent DOS attacks (matching the `/query` behavior), but the observe handler called the wrapped modifier AFTER `setSSEHeaders` had already committed a 200 OK SSE response, and without a `try/catch`. A client that sent a `$regex` query therefore observed a successful 200 status with an empty stream that the server then dropped, instead of the same 400 Bad Request that `/query` returns. The handler now runs the queryModifier (and the JSON/base64 query parsing) inside a `try/catch` BEFORE setting the SSE headers, so a bad request is answered with a proper 400 response.
- FIX REST `/set` endpoint not running the `changeValidator` for inserts of NEW documents. The handler only invoked the validator on the update path (when an existing document was found by primary key), so a `changeValidator` that returned `false` had no effect when the client sent a document whose primary key did not yet exist on the server. The handler now runs the validator for inserts as well, with `assumedMasterState` set to `undefined`, matching the behavior of the replication `/push` endpoint and the documented contract that the validator gates all writes.
- FIX REST `/set` endpoint allowing a client to overwrite documents they do not own. When a `queryModifier` was configured, the handler only validated that the client-provided (new) document state matched the modifier but never checked the existing server document. An authenticated user could therefore take over a foreign document by sending a write whose new state matched the modifier while targeting another user's primary key. The handler now also runs the query matcher against the existing server document and rejects the request with 403 Forbidden if it does not match, aligning the behavior with the replication `/push` endpoint.
- FIX REST endpoint `/set` allowing clients to populate `serverOnlyFields` when inserting NEW documents. Updates to existing documents already stripped client-supplied values for these fields, but the insert path passed the client document straight to `RxCollection.insert()`, so a client could persist arbitrary values into fields that are documented as server-only. The handler now strips server-only fields from the client document before inserting, matching the documented contract that clients cannot do writes where one of the `serverOnlyFields` is set.
- FIX REST endpoint `/set` not protecting `serverOnlyFields` from client overwrites. Clients could include server-only fields in write requests to `/set`, and those values would be stored directly instead of being ignored. The handler now uses `mergeServerDocumentFields` (consistent with the replication endpoint) to ensure server-only field values are always preserved from the server-side document, not taken from client input.

### 17.1.0 (2 April 2026)

- FIX Key-compression dropping the `index` hint from queries because `compressQuery()` does not forward the `index` field, causing user-specified index hints to be silently ignored
- FIX CRDT plugin `bulkInsert` hook not including schema default values in CRDT operations, causing data loss during conflict resolution rebuild when fields rely on schema defaults
- FIX `RxDocument.get$()` on nested object/array paths emitting spurious values when unrelated document fields changed, because `distinctUntilChanged()` used reference equality which always fails for non-primitive values across document revisions
- FIX `incrementalUpsert()` throwing a CONFLICT error when a concurrent `upsert()`/`insert()` creates the same document between the internal `findOne()` and `insert()` calls
- FIX `upsertLocal()` on a previously removed local document keeping the document in deleted state instead of un-deleting it
- FIX push-only replication losing local writes that occur during a pause because `reSync()` events were filtered out when no pull handler was configured
- FIX `getStartIndexStringFromUpperBound()` incorrectly mapping `INDEX_MIN` to `'1'` for boolean index fields, causing queries with exclusive bounds (`$gt`/`$lt`) on a field preceding a boolean index field to include boundary documents in the results
- FIX leader-election plugin not calling `die()` on the LeaderElector when the database is closed, because `LEADER_ELECTORS_OF_DB` was never populated due to a dead code branch
- FIX encryption plugin schema transformation not correctly handling nested dot-notation encrypted paths (e.g. `'nested.field'`), causing validation failures when using a validator storage with non-string nested encrypted fields
- FIX dev-mode `checkSchema()` not validating composite primary key fields for encryption (SC15), index (SC13), unique (SC14), and type (SC16) constraints because it compared property names against the primaryKey object instead of resolving the primary field path
- FIX `findOne().remove()` crashing with `TypeError: Cannot read properties of null` when no document matches the query, instead of returning `null`
- ADD `findOne().remove(true)` to throw when no document matches, consistent with `findOne().exec(true)`
- FIX schema migration losing `_deleted` state when migration strategy returns a new object, causing deleted documents to be resurrected after migration
- FIX `RxPipeline.remove()` not properly cleaning up checkpoint when called during active processing, causing a re-added pipeline with the same identifier to skip already-processed documents instead of starting fresh
- FIX cleanup plugin prematurely exiting its retry loop when `storageInstance.cleanup()` returns `false` (batched cleanup), because `Array.find()` returns the found value `false` and `!false` evaluates to `true`, causing `isDone` to be set incorrectly
- FIX encryption plugin `validatePassword()` leaking the plaintext password in `RxError` parameters and error messages when password validation fails
- FIX `database.remove()` not calling collection `onRemove` handlers, because `close()` unsubscribed all listeners before the remove operation could trigger them
- FIX query-builder `eq()`/`equals()` silently overwriting other operator conditions on the same field because the value was stored as a raw primitive instead of using the `$eq` operator form
- FIX `deleted$` observable emitting on every document revision instead of only when the deleted state changes, by adding `distinctUntilChanged()`
- FIX `postSave` collection hook not receiving the RxDocument instance as the second argument, unlike `postInsert` and `postRemove` which correctly pass it
- FIX `getJsonSchemaWithoutMeta()` not removing `_rev` from schema properties, while correctly removing other internal meta properties (`_deleted`, `_meta`, `_attachments`)
- FIX `allAttachments$` observable emitting attachments with a stale document reference, causing `attachment.doc` to point to an outdated document version instead of the latest one
- FIX RxState not correctly recovering full-state replacements (via `set('', modifier)`) from disk on database reopen, causing corrupted state

- FIX memory storage `count()` returning incorrect results when the selector is not fully satisfied by the index and the query has a `limit` set

- FIX `replicateRxCollection().remove()` on a never-started replication now creates the meta instance and deletes its data instead of skipping cleanup
- FIX `REPLICATION_STATE_BY_COLLECTION` not cleaned up on `cancel()`/`remove()`, leaking replication state references
- FIX floating-point rounding overflow in index string decimal generation, where `Math.round` could produce a value equal to the multiplier (e.g. 10 instead of max 9), creating a string one character too long and breaking sort order in compound indexes
- FIX `normalizeMangoQuery()` skipped fully-matching indexes when choosing default sort order, falling back to the first index instead of using the best match
- FIX RxState `set('', modifier)` passed `undefined` to the modifier instead of the current state
- FIX `RxMigrationStatus.count.percent` returning `NaN` instead of `100` when migrating a collection with 0 documents
- FIX `fillWithDefaultSettings()` index deduplication was broken because `Array.filter()` return value was discarded, causing duplicate indexes in schemas when user-defined indexes become identical after adding `_deleted` prefix and primary key suffix
- FIX encryption plugin not stripping type-specific schema keywords (`maxLength`, `required`, `items`, etc.) from encrypted fields, causing validation errors when using a validator storage with encryption
- FIX incorrect index string generation for negative decimal numbers causing wrong sort order and query results
- FIX `rateQueryPlan()` evaluated `startKeys` twice instead of `endKeys`, causing suboptimal index selection for `$lt`/`$lte` queries.
- FIX event-reduce mutating cached `docsDataMap` causing missing documents after insert-delete cycles
- FIX `modify()` not deep-cloning document data, allowing the modifier to corrupt internal state via shared nested references
- FIX `fillObjectWithDefaults` shared mutable references for non-primitive schema defaults (arrays/objects) causing corrupted values on subsequent inserts

### 17.0.0 (30 March 2026)

🚀 **RxDB v17 is released**

- A list of changes for RxDB v17 can be found [here](https://rxdb.info/releases/17.0.0.html)

### 16.21.1 (2 December 2025)

- feat: replication-supabase querybuilder [#7566](https://github.com/pubkey/rxdb/pull/7566)
- FIX Array type is omitted in GraphQL query builder [#7532](https://github.com/pubkey/rxdb/issues/7532)

### 16.21.0 (25 November 2025)

- FIX(docs) search visibility and positioning
- ADD(storage-localstorage) attachment support.
- FIX error in dev mode when writing object with no prototype [#7530](https://github.com/pubkey/rxdb/pull/7530)
- FIX findOne subscription + exec returns wrong results [#7497](https://github.com/pubkey/rxdb/pull/7497)
- FIX(supabase-replication) push.modifier is not used [#7513](https://github.com/pubkey/rxdb/issues/7513)

### 16.20.0 (20 October 2025)

- FIX(types) pull handler can return `undefined` as checkpoint.
- FIX Issue running rxdb dev mode plugin on latest react native [#7421](https://github.com/pubkey/rxdb/issues/7421)
- DOCS add info about non allowed top level properties [#7449](https://github.com/pubkey/rxdb/issues/7449)

### 16.19.1 (24 September 2025)

### 16.19.0 (4 September 2025)

- ADD [Supabase Replication Plugin](https://rxdb.info/replication-supabase.html) (beta)

### 16.18.0 (26 August 2025)

- FIX "when a push handler is interrupted mid-way by a reload, after the reload retry doesn't happen" [via discord](https://discord.com/channels/969553741705539624/1059149217718861935/threads/1407063219062702111)
- FIX query hanging after local document inserted [#7349](https://github.com/pubkey/rxdb/pull/7349)
- FIX(sqlite-storage) query $or with null returns wrong results [#7356](https://github.com/pubkey/rxdb/issues/7356)

### 16.17.2 (15 August 2025)

- FIX credentials header in RxServer [#283](https://github.com/pubkey/rxdb-server/pull/283)

### 16.17.1 (15 August 2025)

- UPDATE express to v5 in RxServer

### 16.17.0 (13 August 2025)

- ADD `blockSizeLimit` to memory mapped storage.
- FIX cleanup of a collection must also run the cleanup of the meta data of replications.
- FIX type of SimplePeerConnectionHandlerOptions.webSocketConstructor [#7311](https://github.com/pubkey/rxdb/pull/7311)

### 16.16.0 (16 July 2025)

- FIX updates not working after migration of replication state [#7260](https://github.com/pubkey/rxdb/issues/7260)
- FIX on ReplicationState.pause(),  `ensureNotFalsy()` throws [#7264](https://github.com/pubkey/rxdb/issues/7264)

### 16.15.0 (17 June 2025)

- ADD option to remove and update a document in the same atomic write operation.
- ADD option to disable `WITHOUT ROWID` in the SQLite RxStorage.
- FIX ajv-validation must know about the `date-time` format by default [#7253](https://github.com/pubkey/rxdb/issues/7253)
- FIX db.addCollections fails after it failed for a missing migration strategy [#7226](https://github.com/pubkey/rxdb/pull/7226)
- FIX SQLite storage fails while querying with null [#7236](https://github.com/pubkey/rxdb/pull/7236)

### 16.13.0 (30 May 2025)

- FIX queue start/stop/cancel operations in the replication state to ensure operations do not intersect and cause errors.
- FIX real-time query ignoring the latest changes after deleting and purging data [#7187](https://github.com/pubkey/rxdb/pull/7187)
- ADD `putAttachmentBase64()` and `getDataBase64()` to the attachments API so that attachments can be stored and read in runtimes that do not support `Blob`.
- FIX schema migration failing when returning null [#7204](https://github.com/pubkey/rxdb/pull/7204)

### 16.12.0 (10 May 2025)

- FIX migration-schema error: "more then one meta info found".
- FIX state get changes from other state will get error [#7097](https://github.com/pubkey/rxdb/pull/7097)
- FIX toggleOnDocumentVisible isVisible not always truthy [#7095](https://github.com/pubkey/rxdb/pull/7095)
- IMPROVE error message when `crypto.subtle.digest` is not defined.

### 16.11.0 (16 April 2025)

- FIX MigrationStrategies type not generic [#7055](https://github.com/pubkey/rxdb/pull/7055)
- FIX Full text search ajv validation issue [#4](https://github.com/pubkey/rxdb-premium-issues/pull/4)
- Full text search with encryption issue [#5](https://github.com/pubkey/rxdb-premium-issues/pull/5)
- Published the [Appwrite Replication Plugin](https://rxdb.info/replication-appwrite.html) in beta mode
- UPDATE the `ws` package to the latest version.

### 16.9.0 (1 April 2025)

- ADD [Localstorage RxStorage](https://rxdb.info/rx-storage-localstorage.html).
- ADD docs about [Partial Sync](https://rxdb.info/replication.html#partial-sync-with-rxdb).
- ADD SQLite Storage example with tauri [#6939](https://github.com/pubkey/rxdb/pull/6939).
- ADD `closeDuplicates` flag as alternative to `ignoreDuplicate` to `createRxDatabase` [#7013](https://github.com/pubkey/rxdb/pull/7013).
- FIX (electron) "Object has been destroyed" error was introduced again in RxDB version 16 [#5370](https://github.com/pubkey/rxdb/issues/5370#issuecomment-2748971414).
- FIX Memory-mapped storage can have duplicate documents if a write happens during cleanup.
- FIX migrate schema with multiple connected storages causes error [#7008](https://github.com/pubkey/rxdb/pull/7008)

### 16.8.1 (14 March 2025)

- FIX col.find() ignores the primaryKey index if another index was defined [#6925](https://github.com/pubkey/rxdb/pull/6925)

### 16.8.0 (3 March 2025)

- Add the free core version of the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html)
- Add article about [Why Local-First Software Is the Future and its Limitations](https://rxdb.info/articles/local-first-future.html)

### 16.7.0 (23 February 2025)

- Fix Firestore replication ignoring initialCheckpoint [#6850](https://github.com/pubkey/rxdb/pull/6850)
- UPDATE foundation-db to the latest version [#6876](https://github.com/pubkey/rxdb/pull/6876)
- ADD Allow to use firestore rules on attributes [#6896](https://github.com/pubkey/rxdb/pull/6896)

### 16.6.1 (9 February 2025)

### 16.6.0 (7 February 2025)

- FIX FilesystemNode storage imported stuff from the IndexedDB storage which could break builds.
- FIX [broken cjs import on the flexsearch plugin](https://discord.com/channels/969553741705539624/1333530507215900692)

### 16.5.0 (4 February 2025)

- ADD option `toggleOnDocumentVisible` to `replicateRxCollection()`. [See](https://github.com/pubkey/rxdb/issues/6810)
- ADD `RxReplicationState.pause()`
- ADD `RxReplicationState.isPaused()`
- ADD tests to replication to ensure running the same replication in multiple tabs at once does not fail.

### 16.4.0 (1 February 2025)

- ADD option to set custom formats in the [schema validators](https://rxdb.info/schema-validation.html)
- CHANGE enable Ajv strict mode.
- REMOVE `console.log('exposeWorkerRxStorage()');` from the worker RxStorage.
- ADD dev-mode check for `undefined` properties in queries. [#6792](https://github.com/pubkey/rxdb/issues/6792)

### 16.3.0 (22 January 2025)

- Run the check for `maxLength` on primary keys also in non-dev mode because people often forget to set this.
- Make error messages prettier and more readable.

### 16.2.0 (16 January 2025)

- ADD `RxCollection.insertIfNotExists()`
- Allow uppercase chars at the middle of collection names like `fooBar`.
- FIX RxServer to not have `process is not defined` [#6764](https://github.com/pubkey/rxdb/issues/6764)

### 16.1.0 (11 January 2025)

- Include RxDB version details in MongoDB handshake [#6722](https://github.com/pubkey/rxdb/pull/6722)
- ADD Allow connectionParams to be provided as part of wsOptions for replication-graphql [#6741](https://github.com/pubkey/rxdb/pull/6741)

### 16.0.0 (2 January 2025)

🚀 **RxDB v16 is released**

- A list of changes for RxDB v16 can be found [here](https://rxdb.info/releases/16.0.0.html)

### 15.39.0 (21 November 2024)

- FIX bulkInsert with primary keys set in preInsert hook broken in v15.38.3 [#6608](https://github.com/pubkey/rxdb/pull/6608)
- ADD possibility to pass graphql-ws options into the replication options [#6598](https://github.com/pubkey/rxdb/pull/6598)

### 15.38.3 (18 November 2024)

- FIX findByIds not working with modify and patch [#6592](https://github.com/pubkey/rxdb/pull/6592)
- FIX bulk inserting 2 docs with same primary key should throw [#6589](https://github.com/pubkey/rxdb/pull/6589)

### 15.38.2 (14 November 2024)

- CHANGE use variable random string lengths in the tests to ensure this works.

### 15.38.1 (13 November 2024)

- FIX random string creation in tests could end up with strings longer than the provided `length`

### 15.38.0 (13 November 2024)

- FIX bad RxState after cleanup [#6503](https://github.com/pubkey/rxdb/pull/6503)
- FIX RxServer cors settings only applies to OPTIONS when using ExpressAdapter [#6523](https://github.com/pubkey/rxdb/issues/6523)
- ADD random emojis and umlauts to all random strings in the tests to ensure this works correctly.
- REMOVE faker dependency for tests and instead use random strings with emojis and umlauts.

- ~FIX [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html) not working anymore after a cleanup has run on documents with umlauts in the primaryKey or index fields.~ ⬅️ This has been moved to RxDB v16 because it would be a breaking change.

### 15.37.0 (5 November 2024)

- FIX position of dev-mode iframe [#6516](https://github.com/pubkey/rxdb/pull/6516)
- FIX `$nin` queries not working correctly with the SQLite RxStorage
- FIX (worker storage) when creating the same database in the worker and on the main thread, the main thread never resolves. [via discord](https://discord.com/channels/969553741705539624/1296068420311187518)

### 15.36.1 (16 October 2024)

- ADD SQLite RxStorage support for Expo SDK 51 with the async API `getSQLiteBasicsExpoSQLiteAsync()`

### 15.36.0 (16 October 2024)

- ADD option to define the RxDB Premium token in an `.env` file

### 15.35.0 (15 October 2024)

- 🆕📢 New Article: [LocalStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](https://rxdb.info/articles/localstorage-indexeddb-cookies-opfs-sqlite-wasm.html)
- FIX RxState.property$ should emit stable reference [#6462](https://github.com/pubkey/rxdb/pull/6462)

### 15.34.1 (2 October 2024)

- ADD proper error message if people miss out the `usesRxDatabaseInWorker` settings in OPFS.

### 15.34.0 (1 October 2024)

- FIX OPFS Storage based RxDatabase cannot be created inside of worker [via discord](https://discord.com/channels/969553741705539624/1290258375359336549)
- IMPROVE performance of nested property access [#6406](https://github.com/pubkey/rxdb/pull/6406)
- FIX firestore replication of multiple document with the same serverTimestamp [#6436](https://github.com/pubkey/rxdb/pull/6436)

### 15.33.0 (10 September 2024)

- ADD tutorial for a [local-first Vector Database](https://rxdb.info/articles/javascript-vector-database.html)
- FIX RxPipeline tries to store metadata that does not match the json schema.
- ADD utilities function for vector search.

### 15.32.0 (26 August 2024)

- ADD [Fulltext Search Plugin](https://rxdb.info/fulltext-search.html)
- FIX `RangeError: Invalid count value` error in the OPFS and filesystem storage on cleanups.

### 15.31.4 (22 August 2024)

### 15.31.3 (21 August 2024)

### 15.31.2 (21 August 2024)

- FIX `postCleanup` hook not running

### 15.31.1 (19 August 2024)

- ADD `postCleanup` hook.

### 15.31.0 (14 August 2024)

- ADD [RxPipeline Plugin](https://rxdb.info/rx-pipeline.html).
- FIX (denoKV RxStorage) retry writes when db is locked.

### 15.30.2 (5 August 2024)

- FIX `node:sqlite` couldn't be found in react native [#6291](https://github.com/pubkey/rxdb/issues/6291)

### 15.30.1 (3 August 2024)

- FIX `node:sqlite` couldn't be found in react native [#6291](https://github.com/pubkey/rxdb/issues/6291)

### 15.30.0 (2 August 2024)

- FIX quotes problem on windows with the scripts of the `package.json`
- CHANGE `getSQLiteBasicsNodeNative()` requires the constructor as param
- FIX key-compression broken with boolean indexes on dexie [#6267](https://github.com/pubkey/rxdb/pull/6267)
- FIX type of `RxQuery.$` must be `Observable` [#6285](https://github.com/pubkey/rxdb/issues/6285)

### 15.29.0 (29 July 2024)

- ADD support for the `node:sqlite` module to the SQLite RxStorage
- FIX several problem with the memory-mapped RxStorage in ReactNative

### 15.28.1 (19 July 2024)

- ADD storage bucket support to the [IndexedDB RxStorage](https://rxdb.info/rx-storage-indexeddb.html).
- FIX error when calling bulkUpsert() with multiple docs where one fails and one suceeds.

### 15.28.0 (9 July 2024)

- CHANGE RxStorage interface: For better performance on remote storages, `RxStorageInstance.bulkWrite()` must only return errors, not the written documents data.

### 15.27.0 (7 July 2024)

- FIX Wrong Reactivity generics passed by RxCollection extending RxCollectionBase [#6188](https://github.com/pubkey/rxdb/issues/6188)
- IMPROVE performance of ChangeEventBuffer by processing events in bulks.
- IMPROVE performance of DocCache by processing events in bulks.
- IMPROVE performance of ChangeEventBuffer and DocCache by lazily processing tasks.

### 15.26.0 (3 July 2024)

- IMPROVE performance of `.appendToArray()`
- IMPROVE performance of writes to the memory RxStorage
- ADD iframe tracking to dev-mode plugin.

### 15.25.0 (28 June 2024)

- FIX RxState sometimes does writes to the storage that do not match the schema.
- FIX Query Builder does not work on queries created by `.findByIds()` [#6148](https://github.com/pubkey/rxdb/issues/6148)
- FIX (IndexedDB RxStorage) When used with Sharding and Workers, it sometimes errors on the first query after db creation.

### 15.24.0 (9 June 2024)

- Opened the [RxDB User Survey 2024](https://rxdb.info/survey)
- FIX rx-state multi instance observable broken [#6084](https://github.com/pubkey/rxdb/pull/6084)

### 15.23.0 (29 May 2024)

- FIX type resolving in webpack [#6051](https://github.com/pubkey/rxdb/pull/6051)

### 15.22.0 (23 May 2024)

- Add missing extensions error field to errorToPlainJson [#6029](https://github.com/pubkey/rxdb/pull/6029)
- ADD dedicated [errors page](https://rxdb.info/errors.html)
- FIX randomly failing replication test
- ADD non-premium console.log on the [LokiJS RxStorage](https://rxdb.info/rx-storage-lokijs.html#disabling-the-non-premium-console-log)

### 15.21.3 (20 May 2024)

- ADD publish the npm package with the [provenance statements](https://docs.npmjs.com/generating-provenance-statements)

### 15.21.0 (18 May 2024)

- FIX `collection.remove()` must end up with the correct RxCollection state across tabs. [5721](https://github.com/pubkey/rxdb/issues/5721)
- ADD `RxCollection.onRemove` hooks to detect the removing of a RxCollection across tabs.
- IMPROVE performance of insert to [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html)
- ADD non-premium console.log on the [Dexie.js RxStorage](https://rxdb.info/rx-storage-dexie.html#disabling-the-non-premium-console-log)

### 15.20.0 (12 May 2024)

- ADD `RxQuery.patch()` `RxQuery.incrementalPatch()` `RxQuery.modify()` `RxQuery.incrementalModify()` and `RxQuery.incrementalRemove()`.
- FIX `RxDocument.update()` must return the latest revision of the `RxDocument`.
- ADD(GraphQL replication) change GraphQL query builder functions to generate output fields for nested queries [#5976](https://github.com/pubkey/rxdb/pull/5976)
- ADD `queryModifier` to SQLite RxStorage
- IMPROVE performance of insert-many to the memory RxStorage by 40%.
- IMPROVE performance of `getHeightOfRevision()`.
- ADD check to throw helpfull error message when a Date() object is passed instead of plain json data.

### 15.19.0 (29 April 2024)

- ADD the new [Memory-Mapped RxStorage](https://rxdb.info/rx-storage-memory-mapped.html), a better alternative for the Memory-Synced RxStorage.

### 15.18.6 (29 April 2024)

### 15.18.5 (29 April 2024)

### 15.18.4 (27 April 2024)

### 15.18.3 (25 April 2024)

### 15.18.2 (25 April 2024)

- Memory RxStorage: Add `categorizedByWriteInput` property that can be used by other plugins.

### 15.18.1 (18 April 2024)

- FIX CouchDB replication error `Cannot read properties of undefined (reading '_attachments')`

### 15.18.0 (17 April 2024)

- FIX memory-synced storage must be able to query encrypted fields on the in-memory side.
- RxServer: `updatedAt` must be `lwt` [#61](https://github.com/pubkey/rxdb-server/pull/61)
- RxServer: Fix using `parseFloat` instead of `parseInt` [#5883](https://github.com/pubkey/rxdb/issues/5883)

### 15.17.0 (8 April 2024)

- ADD `RxReplicationState.remove()` to delete the metadata of a specific replication.
- FIX IndexedDB RxStorage: Rerun database creation when IndexedDB database was closed by [safari bug](https://bugs.webkit.org/show_bug.cgi?id=197050)
- FIX vite bundling error with WebRTC replication [#5841](https://github.com/pubkey/rxdb/issues/5841)
- ADD replication-webrtc: allow passing config to simple-peer [#5838](https://github.com/pubkey/rxdb/pull/5838)

### 15.16.0 (28 March 2024)

- Update dexie.js to version `4.0.1`
- Deprecate LokiJS RxStorage

### 15.15.1 (27 March 2024)

### 15.15.0 (27 March 2024)

- ADD `PreactSignalsRxReactivityFactory` to use [custom reactivity](https://rxdb.info/reactivity.html) with **preact signals** instead of observables.
- ADD `VueRxReactivityFactory` to use [custom reactivity](https://rxdb.info/reactivity.html) with **vue shallow refs** instead of observables.
- ADD(reactivity) pass reference to `RxDatabase` to `fromObservable()`

### 15.14.0 (25 March 2024)

- ADD [Fastify adapter to RxServer](https://rxdb.info/rx-server.html)
- ADD [Koa adapter to RxServer](https://rxdb.info/rx-server.html)

### 15.13.4 (24 March 2024)

### 15.13.3 (24 March 2024)

### 15.13.2 (24 March 2024)

### 15.13.1 (24 March 2024)

### 15.13.0 (24 March 2024)

- REFACTOR RxServer package. (Includes breaking changes of the beta RxServer!)

### 15.12.0 (16 March 2024)

- [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html) add support to use Webassembly SQLite in the browser
- FIX(Lokisjs RxStorage) always use slice() for applying offset and limit [#5757](https://github.com/pubkey/rxdb/pull/5757)
- FIX randomly failing lokijs and denokv test [#5765](https://github.com/pubkey/rxdb/pull/5765)

### 15.11.1 (10 March 2024)

### 15.11.0 (10 March 2024)

- ADD [RxState](https://rxdb.info/rx-state.html): A convenient state library to store, fetch and observe complex json data that is persisted into RxDB.
- ADD automatically extend the RxDocument type so it knows about the `RxDocument.myField$` observables.
- ADD check to ensure `Infinity` is not used when defining index sizes in the `RxJsonSchema`
- FIX do not automatically set `multiInstance: false` for shared worker storage databases.

### 15.10.0 (27 February 2024)

- IMPROVE [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html) performance.
- ADD `usesRxDatabaseInWorker` option to the [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html).
- ADD `getRxStorageOPFSMainThread()` to run OPFS from the main thread instead of a worker for less latency.

### 15.9.1 (21 February 2024)

- FIX creating two databases with the same name but different storage must work.

### 15.9.0 (21 February 2024)

- ADD `awaitWritePersistence` option to memory-synced storage.

### 15.8.1 (14 February 2024)

- FIX [#5624](https://github.com/pubkey/rxdb/issues/5624) Maximum call stack size exceeded during encryptString

### 15.8.0 (10 February 2024)

- ADD support for [custom reactivity factories](https://rxdb.info/reactivity.html) like angular signals or vue template refs.

### 15.7.0 (7 February 2024)

- FIX key-compression broken on keys with brackets [#5605](https://github.com/pubkey/rxdb/issues/5605)

### 15.6.2 (7 February 2024)

- FIX using encryption plugins inside of worker was broken
- FIX(premium) missing type `SharedWorker`

### 15.6.1 (1 February 2024)

- FIX(lokijs) `$in` operator not working on arrays.

### 15.6.0 (1 February 2024)

- FIX firestore replication not working with schema validation [#5572](https://github.com/pubkey/rxdb/issues/5572)
- FIX Replication observation mode ignored when push handler is waiting [#5571](https://github.com/pubkey/rxdb/issues/5571)
- FIX migration from v14 -> v15 is broken when IndexedDB is used inside of worker. [5565](https://github.com/pubkey/rxdb/issues/5565)

### 15.5.0 (30 January 2024)

- ADD [RxServer](https://rxdb.info/rx-server.html) 🎉
- ADD Optionally supress dev mode Warning [#5556](https://github.com/pubkey/rxdb/issues/5556)

### 15.4.3 (28 January 2024)

### 15.4.2 (24 January 2024)

- ADD(worker storage) support for directly imported `Worker` and `SharedWorker` functions as `workerInput`.

### 15.4.1 (24 January 2024)

- ADD export test utilities so other projects can use them

### 15.4.0 (22 January 2024)

- ADD helpers for the new server plugin
- ADD `RxJsonSchema.internalIndexes`
- ADD(opfs-storage) allow to set `jsonPositionSize` to increase the maxium database size to be bigger than 100 MegaByte.

### 15.3.0 (15 January 2024)

- ADD tutorial on [how to start a HTTP replication with a custom server](https://rxdb.info/replication-http.html)
- FIX `.count()` broken on key-compression plugin [#5492](https://github.com/pubkey/rxdb/pull/5492)
- UPDATE dexie to version `4.0.1-beta.6` [#5469](https://github.com/pubkey/rxdb/pull/5469)

### 15.2.0 (5 January 2024)

- FIX(dexie.js) migration from v14 to v15 not working.
- ADD  initialCheckpoint for Couchdb [#5461](https://github.com/pubkey/rxdb/pull/5461)

### 15.1.0 (2 January 2024)

- Add `operationName` to graphQL requests [#5418](https://github.com/pubkey/rxdb/pull/5418)
- Custom fetch to support axios for the graphQL replication [#5421](https://github.com/pubkey/rxdb/pull/5421)
- FIX CRDT not working with undefined fields [#5423](https://github.com/pubkey/rxdb/pull/5423)

### 15.0.0 (20 December 2023)

🚀 **RxDB v15 is released**

- A list of changes for RxDB v15 can be found [here](https://rxdb.info/releases/15.0.0.html)

### 14.17.1 (24 September 2023)

- Ensure the test suite runs in the [bun runtime](https://bun.sh/)

### 14.17.0 (18 September 2023)

- Expose path in validate-z-schema error logs [#4900](https://github.com/pubkey/rxdb/pull/4900)
- ADD options for the worker storages [#4925](https://github.com/pubkey/rxdb/issues/4925)
- ADD the [MongoDB RxStorage](https://rxdb.info/rx-storage-mongodb.html)

### 14.16.0 (21 August 2023)

- FIX primaryKey with value "constructor", breaks findOne()
- FIX Queries with `$lt` selector on primaryKey broken [#4751](https://github.com/pubkey/rxdb/pull/4751)
- UPDATE [mingo](https://github.com/kofrasa/mingo) to `6.4.4`

### 14.15.1 (27 July 2023)

- FIX using `.count()` with `allowSlowCount: true` can return wrong results.

### 14.15.0 (18 July 2023)

- FIX count() is incorrect [#4755](https://github.com/pubkey/rxdb/issues/4755)

### 14.14.2 (10 July 2023)

- FIX #4804 requestIdlePromise broken in react-native (#4813)
- FIX #4781 GraphQL Replication Cancel With Database Destroy

### 14.14.1 (23 June 2023)

- Fix returning deleted items in find queries [#4773](https://github.com/pubkey/rxdb/pull/4773)

### 14.14.0 (7 June 2023)

- ADD [NATS replication](https://rxdb.info/replication-nats.html)

### 14.13.0 (2 June 2023)

- Add new hooks in the replication write [#4754](https://github.com/pubkey/rxdb/pull/4754)
- REFACTOR(docs) [quickstart page](https://rxdb.info/quickstart.html)
- REFACTOR(docs) [landing page](https://rxdb.info/)

### 14.12.1 (30 May 2023)

- Fix prevent delete _rev from row.doc [#4752](https://github.com/pubkey/rxdb/pull/4752)
- IMPROVE landingpage hero section [#4753](https://github.com/pubkey/rxdb/pull/4753)

### 14.12.0 (23 May 2023)

- FIX(couchdb replication) Retries must respect `retryTime` to not cause the UI to stuck [related #4612](https://github.com/pubkey/rxdb/pull/4612)
- FIX(OPFS RxStorage) various bugs with umlauts
- REMOVE outdated tests [related #4741](https://github.com/pubkey/rxdb/pull/4741)
- FIX checkSchema for anyOf and items array [#4741](https://github.com/pubkey/rxdb/pull/4741)

### 14.11.5 (19 May 2023)

### 14.11.4 (17 May 2023)

### 14.11.3 (16 May 2023)

### 14.11.2 (15 May 2023)

### 14.11.1 (4 May 2023)

- FIX remove `pouchdb-selector-core` dependency [#4722](https://github.com/pubkey/rxdb/issues/4722)

### 14.11.0 (26 April 2023)

- ADD Links to [RxDB User Survey 2023](https://rxdb.info/survey.html)
- FIX better support for as const schemas [#4686](https://github.com/pubkey/rxdb/pull/4686)

### 14.10.0 (25 April 2023)

- ADD [Filesystem Node RxStorage](https://rxdb.info/rx-storage-filesystem-node.html)

### 14.9.0 (20 April 2023)

- ADD [attachment compression plugin](https://rxdb.info/rx-attachment.html#attachment-compression)
- REFACTOR Use custom `appendToArray()` instead of slow `Array.concat()`

### 14.8.3 (16 April 2023)

- FIX(data-migrator) use `count()` instead of `query()` to count documents.
- FIX(data-migrator) send correct `writeRow.previous` to old storage for deletion.

### 14.8.2 (15 April 2023)

### 14.8.1 (15 April 2023)

### 14.8.0 (15 April 2023)

- FIX(docs) `eventReduce: false` is the default. [#4614](https://github.com/pubkey/rxdb/pull/4614) You have to manually enable eventReduce.
- ADD(storage-opfs) attachments support.
- CHANGE `RxStorageInstance.getAttachmentData()` add `digest` parameter.

### 14.7.2 (11 April 2023)

### 14.7.0 (11 April 2023)

- ADD [OPFS RxStorage](https://rxdb.info/rx-storage-opfs.html) for browsers (premium).
- ADD Check to ensure that the primaryKey does not contain a double-quote.

### 14.6.5 (10 April 2023)

### 14.6.4 (8 April 2023)

### 14.6.3 (8 April 2023)

### 14.6.2 (7 April 2023)

- FIX(remote-storage) `mode: 'one'` option must reuse the RemoteMessageChannel
- IMPROVE performance of index creation on some storages.

### 14.6.1 (6 April 2023)

- FIX `requestIdlePromise()` must run in a queue.
- ADD Export ReplicationOptions type [#4606](https://github.com/pubkey/rxdb/pull/4606)
- ADD `mode` option to remote storage

### 14.6.0 (31 March 2023)

- FIX wrong index generation on some number fields that do not have decimals.

### 14.5.2 (30 March 2023)

- ADD method `getPrimaryKeyFromIndexableString()`
- REFACTOR utils for `Map` and `WeakMap` caching
- FIX: lost RxDocument in preSave from v14.0.0 [#4581](https://github.com/pubkey/rxdb/pull/4581)

### 14.5.1 (28 March 2023)

- ADD `getIndexStringLength()` helper method

### 14.5.0 (27 March 2023)

- ADD (dev-mode) ensure it throws on malformated primary keys
- UPDATE typescript to [version 5](https://devblogs.microsoft.com/typescript/announcing-typescript-5-0/)
- ADD(replication-firestore): add filtered replication [#4590](https://github.com/pubkey/rxdb/pull/4590)
- FIX(typescript) schema type not working with readonly array [#4579](https://github.com/pubkey/rxdb/pull/4579)

### 14.4.0 (24 March 2023)

- FIX multiple problems in the query planner
- ADD 'includeWsHeaders' property for GraphQL replication [#4533](https://github.com/pubkey/rxdb/pull/4533)
- UPDATE [broadcast-channel](https://github.com/pubkey/broadcast-channel) to version `5.0.0`
- FIX query-builder copies RxQuery's other param [#4587](https://github.com/pubkey/rxdb/pull/4587)

### 14.3.7 (18 March 2023)

### 14.3.6 (15 March 2023)

### 14.3.5 (15 March 2023)

### 14.3.4 (15 March 2023)

### 14.3.3 (14 March 2023)

### 14.3.2 (13 March 2023)

### 14.3.1 (13 March 2023)

### 14.3.0 (13 March 2023)

- FIX RxDocument getter should return the same object on property paths [#4548](https://github.com/pubkey/rxdb/pull/4548)
- OPTIMIZE use `findDocumentsById()` on queries that do only do an `$in` operator on the primary key.
- FIX `$or` query with other operator on dexie.js

### 14.2.3 (10 March 2023)

### 14.2.1 (9 March 2023)

- ADD docs for remote storage `customRequestHandler`

### 14.2.0 (8 March 2023)

- CHANGE increase the default batch size of the migration plugin from `10` to `200`.
- FIX `awaitInitialReplication()` must not resolve on error-only replication handlers.

### 14.1.9 (4 March 2023)

### 14.1.8 (2 March 2023)

### 14.1.6 (2 March 2023)

### 14.1.5 (2 March 2023)

### 14.1.3 (1 March 2023)

### 14.1.2 (26 February 2023)

- FIX ensure writing many documents at once works with every RxStorage.

### 14.1.1 (24 February 2023)

- REMOVE broken dev dependency [wrtc](https://www.npmjs.com/package/wrtc)
- FIX(SQLite) broken pragma calls on iOS

### 14.1.0 (23 February 2023)

- CHANGE premium plugin users can still use the code after the license has expired.
- ADD(utils) export `RXDB_VERSION` variable.
- REFACTOR(RxStorageStatics) use the same query matcher and sort function everywhere, not dependend by storage implementation.

### 14.0.5 (22 February 2023)

- SQLite: Added logger function
- ADD capacitor build to angular example

### 14.0.4 (19 February 2023)

- websocket-replication: pass all websocket options to constructor [#4449](https://github.com/pubkey/rxdb/pull/4449)
- FIX Firebase Replication Issues [#4405](https://github.com/pubkey/rxdb/pull/4405)

### 14.0.3 (15 February 2023)

### 14.0.2 (15 February 2023)

### 14.0.1 (13 February 2023)

- FIX(websocket remote storage) custom request not working with multiple clients

### 14.0.0 (8 February 2023) BREAKING [read the announcement](https://rxdb.info/releases/14.0.0.html)

- Remove the deprecated PouchDB RxStorage.
- REMOVE old `replication-couchdb` plugin. Rename `replication-couchdb-new` to `replication-couchdb`.
- Remove depricated `skipIfSame` from `putAttachment()`
- CHANGE use plain json errors inside of RxError parameters to make debugging easier.

- CHANGE Make RxDocuments immutable
- ADD `RxDocument.getLatest()`
- CHANGE `RxCollection.findByIds()` now returns a `RxQuery`.
- REMOVED `RxCollection.findByIds$`, use `RxCollection.findByIds().$` instead.
- CHANGE Prefix storage plugins with `storage-` like `rxdb/plugins/storage-dexie`.
- RENAME `atomicUpdate()` to `incrementalModify()`
- RENAME `atomicPatch()` to `incrementalPatch()`
- RENAME `atomicUpsert()` to `incrementalUpsert()`
- ADD `RxDocument().incrementalUpdate()`
- ADD `RxDocument.incrementalRemove()`
- ADD non-incremental `RxDocument` methods `patch()` and `modify()`
- ADD typings to the query selector
- CHANGE start replication via pure functions instead of RxCollection methods.
- CHANGE `RxDocument.$` emits `RxDocument` instances instead of the plain document data.
- ADD `push.initialCheckpoint` to start a replication from a given checkpoint.

- CHANGE Do not use hash for revisions but use database instance token instead.
- CHANGE crunch multiple incremental (aka 'atomic') operations into a single database write. Also batch writes to multiple documents into a single write.
- REMOVE deprecated `babel-plugin-transform-async-to-promises` plugin.
- CHANGE to reduce bundle size and improve performance, the following JavaScript features will no longer be transpiled:
  - [async/await](https://caniuse.com/async-functions)
  - [Arrow functions](https://caniuse.com/arrow-functions)
  - [for...of](https://caniuse.com/?search=for...of)
  - [shorthand properties](https://caniuse.com/mdn-javascript_operators_object_initializer_shorthand_property_names)
  - [Spread operator](https://caniuse.com/?search=spread%20operator)
  - [destructuring](https://caniuse.com/?search=destructuring)
  - [default parameters](https://caniuse.com/?search=default%20parameters)
  - [object spread](https://caniuse.com/?search=Object%20spread)

Bugfixes: 
- CHANGE (memory RxStorage) do not clean up database state on closing of the storage, only on `remove()`.
- FIX CouchDB replication: Use correct default fetch method.
- FIX schema hashing should respect the sort order [#4005](https://github.com/pubkey/rxdb/pull/4005)
- FIX replication does not provide a `._rev` to the storage write when a conflict is resolved.
- FIX(remote storage) ensure caching works properly even on parallel create-calls
- FIX(replication) Composite Primary Keys broken on replicated collections [#4190](https://github.com/pubkey/rxdb/pull/4190)
- FIX(sqlite) $in Query not working SQLite [#4278](https://github.com/pubkey/rxdb/issues/4278)
- FIX CouchDB push is throwing error because of missing revision [#4299](https://github.com/pubkey/rxdb/pull/4299)
- ADD dev-mode shows a `console.warn()` to ensure people do not use it in production.
- Remove the usage of `Buffer`. We now use `Blob` everywhere.
- FIX import of socket.io [#4307](https://github.com/pubkey/rxdb/pull/4307)
- FIX Id length limit reached with composite key [#4315](https://github.com/pubkey/rxdb/issues/4315)
- FIX `$regex` query not working on remote storage.
- FIX SQLite must store attachments data as Blob instead of base64 string to reduce the database size.
- FIX CouchDB replication conflict handling
- CHANGE Encryption plugin was renamed to `encryption-crypto-js`
- FIX replication state meta data must also be encrypted.
- FIX crash with null in selector [#4369](https://github.com/pubkey/rxdb/pull/4369)
- FIX storage instances MUST NOT mutate the given database- and collection-name.
- REMOVE deprecated `babel-plugin-transform-async-to-promises` plugin.
- ADD Ability to use a responseModifier for GraphQL push replication [#4385](https://github.com/pubkey/rxdb/pull/4385)
- FIX Add null check for isRxDocument [#4406](https://github.com/pubkey/rxdb/pull/4406)

### 13.17.1 (30 December 2022)

- FIX Add missing mingo array operators [#4203](https://github.com/pubkey/rxdb/pull/4203) Thanks [@swnf](https://github.com/swnf)
- FIX(sqlite) `$elemMatch` query did not work correctly on object arrays.
- CHANGE(sqlite) do not use `ORDER BY` on count queries for better performance.

### 13.17.0 (29 December 2022)

- FIX(lokijs) wrong query result when sorting on a nested field.
- IMPROVE usage of the [mingo query library](https://github.com/kofrasa/mingo) by only adding the operators to the build that are really needed.
- CHANGE use faster deep clone method.

### 13.16.1 (27 December 2022)

### 13.16.0 (26 December 2022)

- ADD [Vite Vanilla Typescript Example](https://github.com/pubkey/rxdb/tree/master/examples/vite-vanilla-ts) Thanks [@SebasG22](https://github.com/SebasG22)
- ADD [Use exports field in package.json](https://github.com/pubkey/rxdb/pull/4196) Thanks [@SebasG22](https://github.com/SebasG22) and [@swnf](https://github.com/swnf)

### 13.15.3 (13 December 2022)

- ADD `$regex` support to the [SQLite RxStorage](https://rxdb.info/rx-storage-sqlite.html)

### 13.15.2 (11 December 2022)

- FIX(SQLite) `getSQLiteBasicsQuickSQLite` must use `executeAsync`

### 13.15.1 (11 December 2022)

### 13.15.0 (10 December 2022)

- ADD [SharedWorker RxStorage Plugin](https://rxdb.info/rx-storage-shared-worker.html)

### 13.14.3 (9 December 2022)

- FIX Ensure equal behavior across all storages on call to `.close()` after `.remove()`.

### 13.14.2 (9 December 2022)

### 13.14.1 (9 December 2022)

### 13.14.0 (9 December 2022)

- ADD [Remote RxStorage Plugin](https://rxdb.info/rx-storage-remote.html)

### 13.13.7 (6 December 2022)

- REFACTOR the `electron` plugin to improve ipcRenderer communications.
- REMOVE `is-electron` dependency.

### 13.13.6 (5 December 2022)

- REFACTOR the remote RxStorage for electron ipcRenderer

### 13.13.5 (2 December 2022)

### 13.13.4 (2 December 2022)

### 13.13.3 (2 December 2022)

### 13.13.2 (30 November 2022)

### 13.13.1 (30 November 2022)

- UPDATE `isomorphic-ws` to `5.0.0`

### 13.13.0 (30 November 2022)

- ADD [Firestore Replication Plugin](https://rxdb.info/replication-firestore.html)
- FIX run the unit tests for the migration plugin on all storages.

### 13.12.0 (29 November 2022)

- ADD [electron ipcRenderer plugin](./docs-src/electron.md) which can be used in Electron.js to run the RxStorage in the main process and the RxDatabase in the renderer processes.
- Removed the electron-remote example because `@electron/remote` is deprecated.
- FIX emit false on active$ after replication is done [#4136](https://github.com/pubkey/rxdb/pull/4136) Thanks [@maxnowack](https://github.com/maxnowack)
- Deprecated the PouchDB RxStorage, [read this](https://rxdb.info/questions-answers.html#why-is-the-pouchdb-rxstorage-deprecated)

### 13.11.1 (23 November 2022)

- FIX Throw proper error message when a boolean index is used in the Dexie.js RxStorage.

### 13.11.0 (19 November 2022)

- ADD [replication-webrtc](./docs-src/replication-webrtc.md) which can be used to replicate data peer-to-peer without a backend server.

### 13.10.1 (10 November 2022)

### 13.10.0 (10 November 2022)

- ADD [replication-couchdb-new plugin](./docs-src/replication-couchdb-new.md) which can be used to replicate **any** [RxStorage](https://rxdb.info/rx-storage.html) with a CouchDB endpoint.
- ADD skip replication `retryTime` if `navigator.onLine` becomes `true`.
- FIX `active$` should emit during replication [#4117](https://github.com/pubkey/rxdb/pull/4117) Thanks [@maxnowack](https://github.com/maxnowack)

### 13.9.0 (7 November 2022)

- REFACTOR use faster `areRxDocumentArraysEqual` instead of doing a deep-equal check.
- ADD check to easier debug wrongly behaving backend during replication.
- FIX error `dev-mode added multiple times` is removed because it is annoying when using react hot-swap. Instead `addRxPlugin()` will now only throw if a different plugin is added that has the same name as a plugin that was added before.
- REFACTOR create the `digest` of an attachment inside of the `RxStorage`, not in RxDB. This makes the behavior equal to CouchDB and solves a lot of problems caused by different hashing or base64 encoding of the RxStorage implementations. (Fixes [#4107](https://github.com/pubkey/rxdb/pull/4107)) Thanks [@Elendiar](https://github.com/Elendiar)
- FIX GraphQL replication: should stop syncing if we receive less docs than pull.batchSize [#4110](https://github.com/pubkey/rxdb/pull/4110) Thanks [@jwallet](https://github.com/jwallet)

### 13.8.3 (3 November 2022)

- FIX TS Error in Plugin "Replicate-GraphQL" : GraphQL Websocket on "isomorphic-ws" import [#4104](https://github.com/pubkey/rxdb/pull/4104) Thanks [@jwallet](https://github.com/jwallet)

### 13.8.2 (1 November 2022)

- UPDATE `fake-indexeddb` to version `4.0.0`
- REFACTOR use `webpack` instead of `browserify` in karma tests.
- REMOVE `graphql-client` dependency [#3497](https://github.com/pubkey/rxdb/pull/3497)

### 13.8.1 (1 November 2022)

- FIX wrong query results in some cases with many operators.
- REMOVE `deep-freeze` npm dependency because it has no author.

### 13.8.0 (31 October 2022)

- Added [RxCollection.count()](https://rxdb.info/rx-query.html#count) queries. [#4096](https://github.com/pubkey/rxdb/pull/4096)
- REFACTOR index boundary usage for better performance.
- FIX critical bug in query correctness. **IMPORTANT:** If you use the RxStorage [IndexedDB](https://rxdb.info/rx-storage-indexeddb.html) or [FoundationDB](https://rxdb.info/rx-storage-foundationdb.html), you have to rebuild the indexes by increasing your schema version and running a migration. [#4098](https://github.com/pubkey/rxdb/pull/4098)
- FIX Typo in CRDT Plugin: `RxDDcrdtPlugin` is now `RxDBcrdtPlugin` [#4094](https://github.com/pubkey/rxdb/pull/4094) Thanks [@jwallet](https://github.com/jwallet)

### 13.7.0 (24 October 2022)

- ADD [CRDT Plugin](./docs-src/crdt.md)
- FIX calling `.remove()` on an `RxDocument` must update the internal data of the document with the deleted state.
- FIX Stop retries when replication gets canceled [#4088](https://github.com/pubkey/rxdb/pull/4088) Thanks [@Whoops](https://github.com/Whoops)

### 13.6.0 (19 October 2022)

- ADD example [how to use RxDB with Flutter](https://github.com/pubkey/rxdb/tree/master/examples/flutter)
- FIX many typos from the [TYPOFIX event](https://github.com/pubkey/rxdb/issues/4024)
- FIX Cannot read properties of null [#4055](https://github.com/pubkey/rxdb/pull/4055) Thanks [@Albert-Gao](https://github.com/Albert-Gao)
- FIX(sqlite) do not run pragma inside of transaction

### 13.5.1 (15 October 2022)

- ADD in `fastUnsecureHash()` use polyfill if `TextEncoder` is not available

### 13.5.0 (12 October 2022)

- FIX many typos from the [TYPOFIX event](https://github.com/pubkey/rxdb/issues/4024)
- FIX `lastOfArray()` may return undefined if array is empty [#4011](https://github.com/pubkey/rxdb/pull/4011) Thanks [@AlexErrant](https://github.com/AlexErrant)
- FIX Remove legacy triple slash directives [#4023](https://github.com/pubkey/rxdb/pull/4023) Thanks [@jeromepochat](https://github.com/jeromepochat)
- FIX randomly failing replication test

### 13.4.5 (7 October 2022)

- REFACTORED the landingpage to have less blinking and no more autoplay audio.

### 13.4.4 (4 October 2022)

- ADD new premium plugin `RxStorage Localstorage Meta Optimizer`

### 13.4.2 (3 October 2022)

### 13.4.1 (2 October 2022)

- REFACTOR stuff for a new optimization plugin

### 13.4.0 (28 September 2022)

- FIX image attachments not working correctly in the browser
- FIX Push batchSize in not respected [#3994](https://github.com/pubkey/rxdb/issues/3994)
- FIX boolean indexes not working [#3994](https://github.com/pubkey/rxdb/issues/3994)

### 13.3.0 (26 September 2022)

- FIX(sqlite) use dollar params instead of named params
- CHANGE run performance tests without the `dev-mode` plugin
- IMPROVE performance of document writes by not using try-catch in a hot path.
- FIX `RxDatabase.remove()` must properly remove the collection storage together with the replication states.

### 13.2.0 (22 September 2022)

- FIX respect the `prefers-reduced-motion` media query to not show blinking animations to neurodiverse people at the landingpage.
- ADD `pull.responseModifier` to the graphql replication plugin so that you can aggregate the checkpoint from the returned graphql response.

### 13.1.0 (19 September 2022)

- FIX saving multiple attachments broke previously stored attachments on some storages.
- UPDATE graphql websocket dependencies [#3980](https://github.com/pubkey/rxdb/pull/3980) Thanks [@herefishyfish](https://github.com/herefishyfish)
- FIX on `RxCollection.remove()` the related storages like the meta of replications, must also be removed.

### 13.0.3 (17 September 2022)

- FIX sorting via `event-reduce` did not work when `key-compression` plugin was used.

### 13.0.2 (16 September 2022)

- FIX `event-reduce` did not work when `key-compression` plugin was used.

### 13.0.1 (16 September 2022)

### 13.0.0 (16 September 2022) BREAKING [read the announcement](./docs-src/releases/13.0.0.md)

- FIX `graphQLSchemaFromRxSchema()` must not create broken schema when there are no `headerFields`

- ADD credentials settings to the GraphQL replication plugin [#3976](https://github.com/pubkey/rxdb/pull/3976) Thanks [@marcoklein](https://github.com/marcoklein)

- RENAMED the `ajv-validate` plugin to `validate-ajv` to be in equal with the other validation plugins.
- The `is-my-json-valid` validation is no longer supported until [this bug](https://github.com/mafintosh/is-my-json-valid/pull/192) is fixed.
- REFACTORED the [schema validation plugins](./docs-src/schema-validation.md), they are no longer plugins but now they get wrapped around any other RxStorage.
  - It allows us to run the validation inside of a [Worker RxStorage](./docs-src/rx-storage-worker.md) instead of running it in the main JavaScript process.
  - It allows us to configure which `RxDatabase` instance must use the validation and which does not. In production it often makes sense to validate user data, but you might not need the validation for data that is only replicated from the backend.
- REFACTORED the [key compression plugin](./docs-src/key-compression.md), it is no longer a plugin but now a wrapper around any other RxStorage.
  - It allows to run the key-comresion inside of a [Worker RxStorage](./docs-src/rx-storage-worker.md) instead of running it in the main JavaScript process.

- REFACTORED the encryption plugin, it is no longer a plugin but now a wrapper around any other RxStorage.
  - It allows to run the encryption inside of a [Worker RxStorage](./docs-src/rx-storage-worker.md) instead of running it in the main JavaScript process.
  - It allows do use asynchronous crypto function like [WebCrypto](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- Store the password hash in the same write request as the database token to improve performance.

- REMOVED many unused plugin hooks because they decreased the performance.

- REMOVED support for temporary documents [see here](https://github.com/pubkey/rxdb/pull/3777#issuecomment-1120669088)
- REMOVED RxDatabase.broadcastChannel The broadcast channel has been moved out of the RxDatabase and is part of the RxStorage. So it is not longer exposed via `RxDatabase.broadcastChannel`.

- In the RxDB internal `_meta.lwt` field, we now use 2 decimals number of the unix timestamp in milliseconds.

- REMOVE RxStorageStatics `.hash` and `.hashKey`

- CHANGE removed default usage of `md5` as default hashing. Use a faster non-cryptographic hash instead.
  - ADD option to pass a custom hash function when calling `createRxDatabase`.

- Removed the `liveInterval` option of the replication. It was an edge case feature with wrong defaults. If you want to run the pull replication on internval, you can send a `RESYNC` event manually in a loop.

- CHANGE use `Float` instead of `Int` to represent timestamps in GraphQL.

- REPLACED `RxReplicationPullError` and `RxReplicationPushError` with normal `RxError` like in the rest of the RxDB code.
- REMOVED the option to filter out replication documents with the push/pull modifiers [#2552](https://github.com/pubkey/rxdb/issues/2552) because this does not work with the new replication protocol.
- CHANGE default of replication `live` to be set to `true`. Because most people want to do a live replication, not a one time replication.

- CHANGED Attachment data is now always handled as `Blob` because Node.js does support `Blob` since version 18.0.0 so we no longer have to use a `Buffer` but instead can use Blob for browsers and Node.js
- FIXED multiple problems with encoding attachments data. We now use the `js-base64` library which properly handles utf-8/binary/ascii transformations.

- RENAMED the `server` plugin is now called `server-couchdb` and `RxDatabase.server()` is now `RxDatabase.serverCouchDB()`
- ADDED the [websocket replication plugin](./docs-src/replication-websocket.md)
- ADDED the [FoundationDB RxStorage](./docs-src/rx-storage-foundationdb.md)

- FIX `couchdb-server` plugin missed out events from the replication.

- ADD Support JsonSchema for nested additionalProperties [#3952](https://github.com/pubkey/rxdb/pull/3952) Thanks [@swnf](https://github.com/swnf)

- REFACTORED the layout of `RxChangeEvent` to better match the RxDB requirements and to fix the 'deleted-document-is-modified-but-still-deleted' bug.

### 12.7.16 (18 July 2022)

### 12.7.15 (18 July 2022)

### 12.7.14 (18 July 2022)

### 12.7.13 (18 July 2022)

### 12.7.12 (17 July 2022)

- CHANGE use eslint rule `require-await` to reduce build size.

### 12.7.11 (17 July 2022)

### 12.7.10 (17 July 2022)

### 12.7.9 (17 July 2022)

### 12.7.8 (15 July 2022)

### 12.7.7 (15 July 2022)

### 12.7.6 (15 July 2022)

### 12.7.5 (15 July 2022)

- FIX unify checkpoint behavior across all RxStorage implementations.
- FIX github release bot to only post non-patch releases to discord.

### 12.7.4 (15 July 2022)

- ADD export type `CategorizeBulkWriteRowsOutput`
- CHANGE `RxStorageInstance.getChangedDocumentsSince()` only returns the last checkpoint, not one for each document.

### 12.7.3 (14 July 2022)

- ADD export type `RxStorageDefaultCheckpoint`

### 12.7.2 (14 July 2022)

### 12.7.1 (14 July 2022)

### 12.7.0 (14 July 2022)

- FIX [#3839](https://github.com/pubkey/rxdb/pull/3839) executing insert -> remove -> insert -> remove does not work. Thanks [@nisarpeitang](https://github.com/nisarpeitang)
- ADD `checkpoint` to the internal used events that are emitted in the `RxStorageInstance.changestream()`.
- FIX randomly failing test with dexie.js RxStorage.
- ADD `custom` parameter to `RxStorageInstance.bulkWrite()`

### 12.6.14 (7 July 2022)

- Moved from gitter to [discord](https://discord.gg/gNAuePsN)
- ADD `bulkSize` option to [Memory Synced RxStorage](https://rxdb.info/rx-storage-memory-synced.html)

### 12.6.13 (6 July 2022)

- ADD `getPouchDBOfRxCollection()` to easy access the PouchDB instance of a RxCollection.

### 12.6.11 (5 July 2022)

- Add the [Memory Synced RxStorage](https://rxdb.info/rx-storage-memory-synced.html) to the premium plugins.

### 12.6.10 (5 July 2022)

### 12.6.9 (4 July 2022)

- Add conflict handling to RxCollection.

### 12.6.8 (2 July 2022)

### 12.6.7 (1 July 2022)

### 12.6.6 (1 July 2022)

### 12.6.5 (30 June 2022)

- ADD `isRxDatabaseFirstTimeInstantiated()`

### 12.6.4 (30 June 2022)

### 12.6.3 (29 June 2022)

### 12.6.2 (29 June 2022)

### 12.6.1 (29 June 2022)

- FIX RxStorageReplication must work with local documents.

### 12.6.0 (29 June 2022)

- The worker RxStorage will no longer reuse the worker so that multiple RxDatabase instances can use different workers for better performance.
- Cross-Tab event propagation is now handled by the RxStorage implementations, not by the RxDatabase. This allows to better combine RxStorages and plugins/wrappers.

### 12.5.4 (23 June 2022)

- Only check if final field have been changed in dev-mode.
- Fix `atomicUpsert()` broken when document was replicated before. [#3856](https://github.com/pubkey/rxdb/pull/3856). Thanks [@AntonOfTheWoods](https://github.com/AntonOfTheWoods)
- Refactor revision handling
- Fix the `_rev` that is passed to an RxStorage must be respected by the RxStorage.

### 12.5.3 (15 June 2022)

### 12.5.1 (15 June 2022)

### 12.5.0 (15 June 2022)

- UPDATE Node.js to version `18.3.0`
- FIX: RxStorage should never emit an eventBulk with an empty events array.
- Update PouchDB to `7.3.0` Thanks [@cetsupport](https://github.com/cetsupport).
- CHANGE (RxStorage) revision hash must not include the `_meta` field.
- Added new Stream replication for internal usage in plugins.

### 12.4.3 (27 May 2022)

- SQLite RxStorage: Add support for specific query indexes.

### 12.4.2 (23 May 2022)

- FIX query planner did not pick the correct index on `$eq` operations.
- IMPROVE performance of the memory RxStorage
- IMPROVE performance of custom index creation

### 12.4.1 (12 May 2022)

- ADD query optimizer to premium plugins.

### 12.4.0 (12 May 2022)

- REFACTOR if no sort order is set on a query, use a better matching sort order and not just the primary key.

### 12.3.2 (10 May 2022)

### 12.3.1 (10 May 2022)

### 12.3.0 (10 May 2022)

- OPTIMIZE `isFindOneByIdQuery()` should be `true` when only the primary field is queried with an `$eq`
- REWRITE query planner to use better indexeses in dexie.js and memory storage.

### 12.2.0 (9 May 2022)

- ADD attachment support to SQLite `RxStorage`
- ADD attachment support to IndexedDB `RxStorage`
- FIX collections with a dash in the name where not properly removed [#3785](https://github.com/pubkey/rxdb/pull/3785) Thanks [@mmouterde](https://github.com/mmouterde)
- FIX data still there despite remove and destroy calls [#3788](https://github.com/pubkey/rxdb/pull/3788) Thanks [@mmouterde](https://github.com/mmouterde)

### 12.1.0 (6 May 2022)

- ADD `notifyAboutRemoteChange()` to the GrapQL replication and replication primitives.
- ADD attachment support to memory `RxStorage`.
- FIX default of `waitForLeadership` in replication primitives must be `true`

### 12.0.8 (4 May 2022)

- IMPROVE memory storage performance.

### 12.0.7 (3 May 2022)

### 12.0.6 (3 May 2022)

### 12.0.5 (3 May 2022)

### 12.0.4 (3 May 2022)

### 12.0.3 (3 May 2022)

### 12.0.2 (2 May 2022)

- FIX dexie.js storage does not work with keyCompression when having a nested schema.

### 12.0.1 (28 April 2022)

- Added `autoStart` option to the replication plugins [#3775](https://github.com/pubkey/rxdb/pull/3775) Thanks [@mmouterde](https://github.com/mmouterde)
- Fix [#778](https://github.com/pubkey/rxdb/pull/3778) Storing string array was broken in the dexie storage. Thanks [@mmouterde](https://github.com/mmouterde)

### 12.0.0 (26 April 2022) BREAKING [read the announcement](./docs-src/releases/12.0.0.md)

- All indexes that do not contain the primaryKey, get the primary key added.
- You can now set a custom index when doing a query.
- Unified the replication primitives and the GraphQL replication plugin.
- Removed the deprecated in-memory plugin.
- Added cleanup plugin
- Refactor local documents plugin to only create a storage instance for local documents when needed.
- Removed the `core` plugin. The default export `from 'rxdb'` now exports only the RxDB core without plugins.

- The Dexie.js RxStorage is no longer in beta mode.
- Added the in memory storage plugin.
- Added `RxDocument().toMutableJSON()`
- Added `RxCollection().bulkUpsert()`
- Added optional `init()` function to `RxPlugin`.
- dev-mode: Add check to ensure all top-level fields in a query are defined in the schema.
- Support for array field based indexes like `data.[].subfield` was removed, as it anyway never really worked.
- Refactored the usage of RxCollection.storageInstance to ensure all hooks run properly.
- Refactored the encryption plugin so no more plugin specific code is in the RxDB core.
- Removed the encrypted export from the json-import-export plugin. This was barely used and made everything more complex. All exports are no non-encrypted. If you need them encrypted, you can still run by encryption after the export is done.
- RxPlugin hooks now can be defined as running `before` or `after` other plugin hooks.
- Attachments are now internally handled as string instead of `Blob` or `Buffer`
- Fix (replication primitives) only drop pulled documents when a relevant document was changed locally.
- Fix dexie.js was not able to query over an index when `keyCompression: true`

Changes to `RxStorageInterface`:
- `RxStorageInstance` must have the `RxStorage` in the `storage` property.
- The `_deleted` field is now required for each data interaction with `RxStorage`.
- Removed `RxStorageInstance.getChangedDocuments()` and added `RxStorageInstance.getChangedDocumentsSince()` for better performance.
- Added `doesBroadcastChangestream()` to `RxStorageStatics`
- Added `withDeleted` parameter to `RxStorageKeyObjectInstance.findLocalDocumentsById()`
- Added internal `_meta` property to stored document data that contains internal document related data like last-write-time and replication checkpoints.

### 11.6.0 (4 February 2022)

Bugfixes:
  - [#3666](https://github.com/pubkey/rxdb/issues/3666) RxDB with lokijs works bad in Safari and FF when using multiple tabs

Other:
  - Replication primitives must throw an error if `_deleted` field is missing. [#3671](https://github.com/pubkey/rxdb/pull/3671)

### 11.5.1 (30 January 2022)

Bugfixes:
  - `RxStorage.statics.getQueryMatcher()` must not match documents with `_deleted: true`.
  - Fixed multiple problems with `RxCollection.findByIds$()` [#3659](https://github.com/pubkey/rxdb/pull/3659) Thanks [@Hideman85](https://github.com/Hideman85)

### 11.5.0 (30 January 2022)

Features:
  - Improve emitted errors of the GraphQL replication [#3630](https://github.com/pubkey/rxdb/pull/3630) Thanks [@nirvdrum](https://github.com/nirvdrum)
  - Added Dexie.js based `RxStorage`. [Read the docs](https://rxdb.info/rx-storage-dexie.html)

### 11.4.0 (28 January 2022)

Bugfixes:
  - `RxDocument.toJSON()` is leaking meta field `_deleted`. [#3645](https://github.com/pubkey/rxdb/pull/3645) Thanks [@Bessonov](https://github.com/Bessonov)

Features:
  - Allow truthy values for the GraphQL replication `deletedFlag` field. [#3644](https://github.com/pubkey/rxdb/pull/3644) Thanks [@nirvdrum](https://github.com/nirvdrum)

Other:
  - `.findOne(documentId)` should use `RxStorage().findDocumentsById()` instead of `RxStorage().query()`

### 11.3.0 (17 January 2022)

Bugfixes:
  - GraphQL replication: Unnecessary local document writes fill up the database [#3627](https://github.com/pubkey/rxdb/pull/3627) Thanks [@hdwatts](https://github.com/hdwatts)

### 11.2.0 (12 January 2022)

Bugfixes:
  - Replication Primitives: Local writes while running the `pull` must not be lost but send to the remote.
  - Replication Primitives: Should not stack up failed runs and then run many times.
  - Support composite indices in schema literal types [#3609](https://github.com/pubkey/rxdb/pull/3609) Thanks [@nirvdrum](https://github.com/nirvdrum)

### 11.1.0 (6 January 2022)

Features:
  - Added `toTypedRxJsonSchema` and `ExtractDocumentTypeFromTypedRxJsonSchema` to generate the document types from the schema.

### 11.0.0 (3 January 2022) BREAKING [read the announcement](./docs-src/releases/11.0.0.md)

BREAKING:
  - RxStorage: The non async functions `prepareQuery`, `getSortComparator` and `getQueryMatcher` have been moved out of `RxStorageInstance` into `RxStorage`. This was needed to have better WebWorker support. This will not affect you do not use a custom `RxStorage` implementation.
  - LokiJS: Do not use the `IdleQueue` of the RxDatabase to handle calls to saveDatabase(), instead wait for CPU idleness of the JavaScript process.
  - `RxStorageInterface`:
    - Replaced all `Map` with plain json objects so that they can be `JSON.stringify`-ed
    - Replaced typings of event stream to use `EventBulk` and process events in bulks to save performance.
    - Move all static methods into the `statics` property so we can code-split when using the worker plugin.
    - `digest` and `length` of attachment data is now created by RxDB, not by the RxStorage. [#3548](https://github.com/pubkey/rxdb/issues/3548)
    - Added the statics `hashKey` property to identify the used hash function.
  - Internally all events are handles via bulks, this saves performance when events are transfered over a WebWorker or a BroadcastChannel.
  - Removed the deprecated `recieved` methods, use `received` instead. [See #3392](https://github.com/pubkey/rxdb/pull/3392)
  - Removed the `no-validate` plugin. To use RxDB without schema validation, just do not add a validation plugin to your custom build.

Bugfixes:
  - Do not throw an error when database is destroyed while a GraphQL replication is running.
  - Compound primary key migration throws "Value of primary key(s) cannot be changed" [#3546](https://github.com/pubkey/rxdb/pull/3546) Thanks [@nothingkid](https://github.com/nothingkid)
  - Allow `_id` as primaryKey [#3562](https://github.com/pubkey/rxdb/pull/3562) Thanks [@SuperKirik](https://github.com/SuperKirik)
  - LokiJS: Remote operations do never resolve when remote instance was leader and died.

Other:
  - LokiJS: All documents are stored with a `$lastWriteAt` field, so we can implement an auto compaction later.
  - Transpile `async`/`await` to promises instead of generators. via [babel-plugin-transform-async-to-promises](https://github.com/rpetrich/babel-plugin-transform-async-to-promises)

### 10.5.4 (30 November 2021)

Bugfixes:
  - LokiJS: Do not call `saveDatabase()` when no persistence adapter is given.
  - Query returns outdated result in second subscription [#3498](https://github.com/pubkey/rxdb/issues/3498) Thanks [@swnf](https://github.com/swnf)
  - Spawning a server when full leveldown-module is used must not throw an error.

### 10.5.3 (19 November 2021)

Bugfixes:
  - PouchDB: `getSortComparator()` broken on some complex `$or` query.

### 10.5.2 (18 November 2021)

Other:
  - GraphQL replication must wait for `requestIdlePromise` to not slow down more important tasks.

Bugfixes:
  - LokiJS: Directly create local state when instance becomes leader.
  - LokiJS: `mustUseLocalState()` should not create multiple local states.

### 10.5.1 (15 November 2021)

Bugfixes:
  - GraphQL replication should affect `requestIdlePromise` and while replication IO is running, the database must not be idle.
  - Creating a collection that has existed before must not cause a database write.
  - LokiJS: Fixed error log when reloading while having the database open in multiple browser tabs.

### 10.5.0 (15 November 2021)

Other:
  - Removed useless runtime check of database name, only check in dev-mode.

Changes:
  - LokiJS: Use custom save handler instead of setting `autosave: true`

### 10.4.1 (13 November 2021)

Other:
  - Decreased build size by not importing `pouchdb-utils`
  - Improve build size and performance by replacing [deep-equal](https://www.npmjs.com/package/deep-equal) with [fast-deep-equal](https://github.com/epoberezkin/fast-deep-equal#readme)
  - Remove module `random-token` and use the same random string generator everywhere.

### 10.4.0 (11 November 2021)

Bugfixes:
  - LokiJS: Ensure events emit exact the same data as with PouchDB.
  - LokiJS: Queries with limit and skip where broken.
  - LokiJS: Fix all bugs and run the whole test suite with LokiJS Storage
  - Fix PouchDB RxStorage sometimes returned wrong sort comparison results.

Other:
  - Updated [event-reduce](https://github.com/pubkey/event-reduce) for more optimizations.
  - Allow dash character `-` in collection and database names.

### 10.3.5 (8 November 2021)

Bugfixes:
  - LokiJS `findDocumentsById()` returned additional `$loki` property.
  - LokiJS `bulkAddRevisions()` must not mutate the input.
  - LokiJS deletes on GraphQL replication must work.

### 10.3.4 (7 November 2021)

Bugfixes:
  - LokiJS: Upserting a deleted document did not work.
  - LokiJS: Storage queries returned additional `$loki` property.

### 10.3.3 (6 November 2021)

Bugfixes:
  - LokiJS Storage must have a deterministic sort order.

### 10.3.2 (5 November 2021)

Bugfixes:
  - Sort queries broken with LokiJS RxStorage.

### 10.3.1 (5 November 2021)

Bugfixes:
  - Fix endless loop when using GrapQL-replication & LokiJS RxStorage.

### 10.3.0 (4 November 2021)

Features:
  - Added LokiJS `RxStorage` plugin.

Bugfixes:
  - Fixed missing closings of `RxStorage` instances when the database or collection is destroyed.

Other:
  - Improved performance of write operations.
  - Removed unnecessary abstraction layer of `LeaderElector`

### 10.2.2 (25 October 2021)

Bugfixes:
  - Migration with attachments removes attachment mime types [#3460](https://github.com/pubkey/rxdb/issues/3460) Thanks [@swnf](https://github.com/swnf)

Other:
  - Improved performance when many queries are created in a short timespan.
  - Database- and collection names can now contain the minus char `-`.

### 10.2.1 (20 October 2021)

Bugfixes:
  - GraphQL replication: push not working with keyCompression.
  - `Buffer` is not available in browsers [#3454](https://github.com/pubkey/rxdb/issues/3454) Thanks [@swnf](https://github.com/swnf)

### 10.2.0 (13 October 2021)

Bugfixes:
  - Observed document data must be deep freezed in dev mode [#3434](https://github.com/pubkey/rxdb/issues/3434) Thanks [@chrisdrackett](https://github.com/chrisdrackett)

Other:
  - We now have set `sideEffects: false` to the default in the package.json so tree shaking can work.
  - Optimized memory usage in the query cache.

Features:
  - Added [replication primitives plugin](./docs-src/replication.md)

### 10.1.0 (27 September 2021)

Other:
  - Refactored the migration plugin for better performance by writing the documents in bulk requests
  - Added svelte example [#3287](https://github.com/pubkey/rxdb/pull/3287) Thanks [@bkeating](https://github.com/bkeating)
  - Improved error messages

Bugfixes:
  - [#3319](https://github.com/pubkey/rxdb/issues/3319) Graphql replication checkpoint was not deleted after running `RxDatabase.remove()`
  - Fixed spelling of `recieved -> received` everywhere. The old getters are still useable but `deprecated` [#3392](https://github.com/pubkey/rxdb/pull/3392). Thanks [chrisdrackett](https://github.com/chrisdrackett)

### 10.0.3 (9 August 2021)

Bugfixes:
  - Calling bulk-methods with an empty array must not throw an error.
  - `RxCollection.remove()` does not delete local documents [#3319](https://github.com/pubkey/rxdb/issues/3319)

### 10.0.0 (20 July 2021) BREAKING [read the announcement](./docs-src/releases/10.0.0.md)

Breaking:
  - Setting a `primaryKey` for a schema is now required.
  - When using the type `RxJsonSchema<DocType>` the `DocType` is now required.
  - A JsonSchema must have the `required` array at the top level and it must contain the primary key.

  - Outgoing data is now `Readonly` typed and [deep-frozen](https://developer.mozilla.org/de/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze) in dev mode

  - `RxDocument.putAttachment()` no longer supports string as data, only `Blob` or `Buffer`.
  - Changed the default of `putAttachment` to `skipIfSame=true`.

  - Removed the deprecated `atomicSet()`, use `atomicPatch()` instead.
  - Removed the deprecated `RxDatabase.collection()` use `RxDatabase().addCollections()` instead.

  - Moved everything pouchdb related to the `pouchdb` plugin.
  - Pouchdb plugins are not longer added via `addRxPlugin()` but `addPouchPlugin()`. (RxDB plugins are still added via `addRxPlugin`).
  - Removed plugin hook `preCreatePouchDb`.
  - Removed the `watch-for-changes` plugin, this is now directly integrated into the pouchdb `RxStorage`.
  - Removed the `adapter-check` plugin. (The function `adapterCheck` has moved to the pouchdb plugin).

  - Calling `RxDatabase.server()` now returns a promise that resolves when the server is started up.
  - Changed the defaults of `PouchDBExpressServerOptions` from the `server()` method, by default we now store logs in the tmp folder and the config is in memory.
  - Renamed `replication`-plugin to `replication-couchdb` to be more consistend in naming like with `replication-graphql`
    - Renamed `RxCollection().sync()` to `RxCollection().syncCouchDB()`

  - Renamed the functions of the json import/export plugin to be less confusing
    - `dump()` is now `exportJSON()`
    - `importDump()` is now `importJSON()`
  - `RxCollection` uses a separate pouchdb instance for local documents, so that they can persist during migrations.

Features:
  - Added support for composite primary keys.

Other:
  - Moved all `should never happen` errors into own error code.

Typings:
  - Improved typings of error codes.

### 9.21.0 (30 June 2021)

Features:
  - Added `dataPath` property to GraphQL replication pull options to allow the document JSON lookup path to configured instead of assuming the document data is always the first child of the response [#2606](https://github.com/pubkey/rxdb/issues/2606) Thanks [@joshmcarthur](https://github.com/joshmcarthur)

Types:
  - `getLocal()` can return `undefined`. Thanks [@chrisdrackett](https://github.com/chrisdrackett)
  - Fixed typings in the dependencies so you can use `noUncheckedIndexedAccess`. Thanks [@seanwu1105](https://github.com/seanwu1105)

### 9.20.0 (15 May 2021)

Bugfixes:
  - Auto-cancel one time couchdb replications to not cause a memory leak
  - Fixed another memory leak when calling the couchdb replication many times.

### 9.19.0 (12 May 2021)

Features:
  - Added the [backup-plugin](https://rxdb.info/backup.html)

Other:
  - Updated `rxjs` to version `7.0.1`

### 9.18.0 (26 April 2021)

Bugfixes:
  - Fixed memory leak in `RxCollection().findByIds$()`

Other:
  - Added collection name when throwing errors in `RxQuery`

### 9.17.1 (21 April 2021)

Other:
  - Added hints abount 2021 user survey.

### 9.17.0 (14 April 2021)

Features:
  - Added possibility to change, update, remove and add `RxAttachment`s inside of a migration strategy.

### 9.16.0 (12 April 2021)

Features:
  - Added `RxDatabase.migrationStates()` which returns an observable to observe the state of all ongoing migrations.
  - Added `startupPromise` to the returned object of `RxDatabase().server()`

Bugfixes:
  - Ensure every background task is done when `RxDatabase.destroy()` resolves. [#2938](https://github.com/pubkey/rxdb/issues/2938)

Other:
  - Added analytics to docs page

### 9.15.0 (25 February 2021)

Bugfixes:
  - Updated `pouchdb-all-dbs` fixes [#2874](https://github.com/pubkey/rxdb/issues/2874)  Thanks [@openscript](https://github.com/openscript)

Other:
  - Determinstic handling of revision keys during data migration
  - Added more information to `RxError` when data migration fails

### 9.14.0 (14 February 2021)

Features:
  - Added `RxReplicationState.awaitInitialReplication()`

Bugfixes:
  - Using the replication plugins must not required to also use leader-election
  - Refactor `QueryCache.triggerCacheReplacement()` to not spawn `setTimeout` regulary. This is needed for server side rendering with angular universal.

Other:
  - Added server side rendering to the [angular example](https://github.com/pubkey/rxdb/tree/master/examples/angular)

### 9.13.0 (10 February 2021)

Features:

  - Added `RxCollection().bulkRemove()` [#2845](https://github.com/pubkey/rxdb/pull/2845) Thanks [@qinyang912](https://github.com/qinyang912)

Other:

  - Improved typings of `insertLocal()` [#2850](https://github.com/pubkey/rxdb/pull/2850) Thanks [@openscript](https://github.com/openscript)
  - Improved typings of `bulkInsert()`

### 9.12.1 (24 January 2021)

Bugfixes:
  - [#2785](https://github.com/pubkey/rxdb/pull/2785) postInsert hook not working when use bulkInsert to insert doc. Thanks [@qinyang912](https://github.com/qinyang912)
  - Setted `sideEffects: true` for main module [#2798](https://github.com/pubkey/rxdb/issues/2798)

Other:
  - (docs) added warning about indexeddb adapter
  - Upgraded typescript to `4.1.3`

### 9.12.0 (3 January 2021)

Features:
  - Allow `primary` and `ref` at the same time in a schema. [#2747](https://github.com/pubkey/rxdb/issues/2747)

Bugfixes:
  - [#2705](https://github.com/pubkey/rxdb/issues/2705) when use bulkInsert to insert doc, the rxDocument property on changeEvent is an object, not a RxDocument instance. Thanks [@qinyang912](https://github.com/qinyang912)
  - When the mutation function of `atomicUpdate()` has thrown once, it was not possible to use it again.

### 9.11.0 (13 December 2020)

Features:
  - Added `putAttachment(skipIfSame)`, if set to `true` a write will be skipped if the attachment already exists with the same data.

Bugfixes:
  - `awaitInitialReplication()` resolves on failed replication [#2745](https://github.com/pubkey/rxdb/pull/2745). Thanks [@dome4](https://github.com/dome4)
  - `insertLocal()` not emitted the state change across tabs

Other:
  - Added `name` identifier to `RxPlugin`
  - Throw error when `dev-mode` plugin is added multiple times because there is no way that this was done intentional likely the developer has mixed core and default usage of RxDB.
  - Fix reported security problem with the query builders mquery api.

### 9.10.1 (23 November 2020)

Other:
  - Additional refactorings to improve collection creation speed

### 9.10.0 (23 November 2020)

Features:
  - Added `RxCollection.getLocal$()` and `RxDatabase.getLocal$()` to observe local documents.
  - Added `RxDatabase.addCollections()` to create multiple collections at once. Is faster and better typed than the now deprecated `RxDatabase.collection()`

Other:
  - Improved typings for `pouchdb.changes()`
  - Moved from travisci to github actions

### 9.9.0 (10 November 2020)

Other:
  - Improved startup performance by doing a index-exist check
  - Added check for `properties` to dev-mode schema check
  - Add better checks for query input in dev-mode

### 9.8.0 (2 November 2020)

Features:
  - Added subscription parameters for `graphQLSchemaFromRxSchema()`
  - Added [RxDocument.atomicPatch()](https://rxdb.info/rx-document.html#atomicpatch)

Bugfixes:
  - (types) Returned values of `syncGraphQL()` did not type-match with `RxGraphQLReplicationState`
  - `RxDocument.atomicUpdate()` now does a retry on 409 write conflicts

Other:
  - Added authentication to graphql example
  - Deprecated `RxDocument.atomicSet()`. Used `atomicPatch` instead, it works better with typescript
  - (docs) added workarounds for 6-connection limit at couchdb replication [#2659](https://github.com/pubkey/rxdb/pull/2659). Thanks [@MuresanSergiu](https://github.com/MuresanSergiu)

### 9.7.1 (22 October 2020)

Bugfixes:
  - Server-Plugin: Replication did not work until there is at least one document.
  - Fix skipping docs in graphql push replication [#2627](https://github.com/pubkey/rxdb/pull/2627) Thanks [@DDoerner](https://github.com/DDoerner)

### 9.7.0 (21 October 2020)

Bugfixes:
  - `RxLocalDocument.$` emitted to often on changes [#2471](https://github.com/pubkey/rxdb/issues/2471)
  - Fix typings of `RxReplicationState.collection`

Features:
  - Allow to skip docs in push/pull modifiers with the graphql-replication. [#2552](https://github.com/pubkey/rxdb/issues/2552) Thanks [@DDoerner](https://github.com/DDoerner)
  - Allow to type the data of `RxLocalDocument` like `myDatabase.getLocal<{foo: string}>('bar')`

Other:
  - Refactored GraphQL replication to run faster [#2524](https://github.com/pubkey/rxdb/pull/2524/) Thanks [@corinv](https://github.com/corinv)

### 9.6.0 (7 September 2020)

Features:
  - Add `RxReplicationState.setHeaders()` [#2399](https://github.com/pubkey/rxdb/pull/2399/) Thanks [@DDoerner](https://github.com/DDoerner)
  - Added `RxCollection.findByIds$()` [see](./docs-src/tutorials/rx-collection.md#findbyids$)

Bugfixes:
  - wrong key handling on compound indexes [#2456](https://github.com/pubkey/rxdb/pull/2456/) Thanks [@dome4](https://github.com/dome4)
  - Nested `$or` queries where broken when they used the primaryKey in the selector

### 9.5.0 (2 August 2020)

Other:
  - Upgraded pouchdb to `7.2.2`
  - Upgraded typescript to `3.9.7`

### 9.4.0 (24 July 2020)

Features:
  - Add cache-replacement-policy for the [QueryCache](https://pubkey.github.io/rxdb/query-cache.html)
  - GraphQL replication async modifier function [#2367](https://github.com/pubkey/rxdb/issues/2367)

Bugfixes:
  - GraphQL replication run increasing requests when offline [#2336](https://github.com/pubkey/rxdb/issues/2336)

### 9.3.0 (26 June 2020)

Features:
  - Added (beta) `RxCollection.findByIds()` to get many documents by their id with a better performance.

Other:
  - Added typings for `pouch.allDocs()`

### 9.2.0 (21 June 2020)

Bugfixes:
  - `ref`-fields must be nullable [#2285](https://github.com/pubkey/rxdb/pull/2285/) Thanks [@kunal15595](https://github.com/DDoerner)
  - RxDatabase names can no longer end with a slash [#2251](https://github.com/pubkey/rxdb/issues/2251) which breaks the server plugin.

Other:
  - Added `"sideEffects": false` to all plugins

### 9.1.0 (31 May 2020)

Features:
  - `RxDatabase.server()` does now accept `pouchdbExpressOptions` to set the log file and other stuff configured [on express-pouchdb](https://github.com/pouchdb/pouchdb-server#api)

Bugfixes:
  - prepareQuery should handle all comparison operators [#2213](https://github.com/pubkey/rxdb/pull/2213/) Thanks [@kunal15595](https://github.com/kunal15595)

Other:
  - Added webpack [tree shaking optimization](https://webpack.js.org/guides/tree-shaking/#clarifying-tree-shaking-and-sideeffects) via `sideEffects: false`

### 9.0.0 (16 May 2020) BREAKING [read the announcement](./docs-src/releases/9.0.0.md)

Features:
  - Added `RxQuery.exec(throwIfMissing: true)`
  - Added helper functions to [GraphQL replication](https://rxdb.info/replication-graphql.html) to generate GraphQL Schemas from the `RxJsonSchema`

Bugfixes:
  - GraphQL replication plugin fires exponentially [#2048](https://github.com/pubkey/rxdb/issues/2048)
  - When a `default` is set in the schema, the default values are also applied after `atomicUpdate()` and `atomicSet()`

Breaking:
  - Indexes are now specified at the top-level of the schema-definition. [#1655](https://github.com/pubkey/rxdb/issues/1655)
  - Encrypted fields are now specified at the top-level of the schema-definition
  - Removed all default exports. Please only import the stuff that you really need.
  - Renamed `RxDB.create()` to `createRxDatabase()`
  - Renamed `removeDatabase()` to `removeRxDatabase()`
  - Renamed `plugin()` to `addRxPlugin()`
  - Replaced plugins `error-messages` and `schema-check` with [dev-mode](https://pubkey.github.io/rxdb/custom-build.html#dev-mode)
  - Moved data migration from core to migration plugin
  - Replaced key-compression implementation with [jsonschema-key-compression](https://github.com/pubkey/jsonschema-key-compression)
  - Renamed `RxDatabase.queryChangeDetection` to `eventReduce` and set default to `true` (no beta anymore)
  - Change `.find()` and `.findOne()` to acccept a full MangoQuery with `sort` and `limit` instead of just the selector
  - Chained queries like `collection.find().where('x').eq('foo')` moved out of the core module into the query-builder plugin
  - The internal `hash()` function does now use a RxDB specific salt
  - Change default of `RxDocument().toJSON(withRevAndAttachments)` to `false`
  - Refactored `RxCollection`
  - Creating a collection will no longer emit an `RxChangeEvent`
  - Removed `RxCollection.docChanges$()` because all events are from the docs
  - Renamed `RxSchema.jsonID` to `RxSchema.jsonSchema`
  - Moved remaining stuff of leader-election from core into the plugin
  - Merged multiple internal databases for metadata into one `internalStore`
  - In dev-mode, the GraphQL-replication will run a schema validation of each document that comes from the server

Other:
  - Removed many runtime type checks that now should be covered by typescript in buildtime
  - The GraphQL replication is now out of beta mode

Docs:
  - Removed examples for `require()` CommonJS loading

### 8.9.0 (14 March 2020)

Other:
  - The server plugin now exposes the `pouchApp` [#1992](https://github.com/pubkey/rxdb/pull/1992) Thanks [@Julusian](https://github.com/Julusian)

Features:
  - Added option to replicate revisions with graphql-replication [#2000](https://github.com/pubkey/rxdb/pull/2000) Thanks [@gautambt](https://github.com/gautambt)

### 8.8.0 (5 March 2020)

Other:
  - Upgraded PouchDB and other dependencies

### 8.7.5 (6 January 2020)

Other:
  - Added a new example for electron with the remote API. Thanks [@SebastienWae](https://github.com/SebastienWae)
  - Fixed Typing error on `database.dump()` [#1754](https://github.com/pubkey/rxdb/issues/1754). Thanks [@PVermeer](https://github.com/PVermeer)

Bugfixes:
  - Updates to documents fail with GraphQL replication. [#1812](https://github.com/pubkey/rxdb/issues/1812). Thanks [@gautambt](https://github.com/gautambt)
  - `RxQuery.doesDocumentDataMatch()` was wrong on queries with `$and` which lead to a wrong result with QueryChangeDetection

### 8.7.4 (2 December 2019)

Other:
  - Improved performance of `QueryChangeDetection` by using [array-push-at-sort-position](https://github.com/pubkey/array-push-at-sort-position) instead of re-sorting the whole results of a query
  - Improved performance by removing unnecessary calls to deep-clone

### 8.7.3 (10 November 2019)

Features:
  - Added `RxCollection.bulkInsert()`

Bugfixes:
  - Fix replication of migrated schemas in the server plugin

### 8.7.2 (24 October 2019)

Bugfixes:
  - GraphQL replication sometimes not pushes when a big amount of documents has been pulled before
  - Fixed typings of PouchdbReplicationOptions

Other:
  - Upgrade pouchdb to `7.1.1`
  - Refactor some internals

### 8.7.1 (18 October 2019)

Other:
  - Json-Import now uses `bulkDocs` for better performance
  - Refactored prototype merging so it can be optimised later
  - Moved some check into the check-plugin to optimize production build size
  - Refactor schema-validation-plugins since sub-path validation is no longer needed

### 8.7.0 (11 October 2019)

Features:
  - RxDB server can now be used with an existing express-app. [#1448](https://github.com/pubkey/rxdb/issues/1448) Thanks [@dstudzinski](https://github.com/dstudzinski)
  - Wrapped pouchdb conflict error into `RxError`

Other:
  - Fixed typings of `RxError` parameters
  - Fix GraphQL-example to propper use Websocket-Pub-Sub

### 8.6.0 (4 October 2019)

- Migrated to typescript.
- Fixed import of `@types/pouchdb-core` and `@types/pouchdb-find`

Bugfixes:
  - Fixed typings of `preCreateRxCollection` [#1533](https://github.com/pubkey/rxdb/issues/1533) Thanks [@yanshiyason](https://github.com/yanshiyason)

### 8.5.0 (18 September 2019)

Features:
  - Add ability to use `server` app as a part of bigger Express app [#1448](https://github.com/pubkey/rxdb/issues/1448) Thanks [@dstudzinski](https://github.com/dstudzinski)

Bugfixes:
  - custom server path not working on `server`-plugin [#1447](https://github.com/pubkey/rxdb/issues/1447) Thanks [@dstudzinski](https://github.com/dstudzinski)
  - Fix CORS headers when the request's credentials mode is 'include' [#1450](https://github.com/pubkey/rxdb/issues/1450) Thanks [@dstudzinski](https://github.com/dstudzinski)

Other:
  - Improved `QueryChangeDetection` to not run on irrelevant changes

### 8.4.0 (1 September 2019)

Bugfixes:
  - Fix imports of encryption-plugin to work with rollup [#1413](https://github.com/pubkey/rxdb/issues/1413) Thanks [@kenshyx](https://github.com/kenshyx)
  - Removed `express-pouchdb` from the dependencies [#884](https://github.com/pubkey/rxdb/issues/884)

### 8.3.1 (23 August 2019)

Features:
  - Added `RxQuery.doesDocumentDataMatch()` [read the docs](https://rxdb.info/rx-query.html#doesdocumentdatamatch)

Bugfixes:
  - Attachments not working in electron renderer with IndexedDb adapter [#1371](https://github.com/pubkey/rxdb/issues/1371) Thanks [@rixo](https://github.com/rixo)
  - json export/import not working when a document has attachments [#1396](https://github.com/pubkey/rxdb/pull/1396) Thanks [@rixo](https://github.com/rixo)

Other:
  - Improved performance of query-change-detection by reusing the result of `massageSelector`

### 8.3.0 (5 August 2019)

Features:
  - Added a plugin for [GraphQL-replication](https://rxdb.info/replication-graphql.html)

Bugfixes:
  - .populate() returns findOne() on empty string. This results in a random find [#1325](https://github.com/pubkey/rxdb/issues/1325) Thanks [@PVermeer](https://github.com/PVermeer)

### 8.2.1 (5 July 2019)

Features:
  - Add a [z-schema](https://github.com/zaggino/z-schema) validator plugin [#1157](https://github.com/pubkey/rxdb/pull/1157). Thanks [@phil-lgr](https://github.com/phil-lgr)

Bugfixes:
  - Collection change event was emitted before the actual change happened [#1225](https://github.com/pubkey/rxdb/pull/1225). Thanks [@milanpro](https://github.com/milanpro)

Typings:
  - ADD typings to access the `PouchSyncHandler` of `RxReplicationState`

### 8.2.0 (21 May 2019)

Bugfixes:
  - Vue devtools broke the application [#1126](https://github.com/pubkey/rxdb/issues/1126)

Typings:
  - `RxDocument.getAttachment()` and `RxDocument.allAttachments()` did not return promises
  - ADD RxJsonSchema<T> generic for better TypeScript experience

### 8.1.0 (22 April 2019)

Bugfixes:
  - Server-plugin did not work with absolute paths and leveldb
  - Vue threw `get is not a function` when a RxDocument was added to a component's state
  - `RxDocument.allAttachments()` did throw an error when the document has no `RxAttachment`
  - `RxDocument.toJSON(false)` does no longer return the `_attachments` attribute

### 8.0.7 (6 April 2019)

Bugfixes:
  - Fix creating a collection mutates to arguments object [#939](https://github.com/pubkey/rxdb/pull/939)
  - Fix not having optional encrypted fields in a document throws an error [#917](https://github.com/pubkey/rxdb/issues/917)

### 8.0.6 (20 March 2019)

Features:
  - `RxDocument().toJSON()` can be called with `.toJSON(false)` and then returns not `_rev` attribute

Bugfixes:
  - (typings) Fix `additionalProperties: boolean` is allowed for nested objects
  - (typings) Fix `RxQuery().toJSON()'` was missing

### 8.0.5 (7 February 2019)

Bugfixes:
  - Calling `remove()` on a deleted RxDocument should return a rejected promise [#830](https://github.com/pubkey/rxdb/issues/830)
  - Passing `auto_compaction` to a collection did not work [via gitter](https://gitter.im/pubkey/rxdb?at=5c42f3dd0721b912a5a4366b)
  - `util` missing in react-native [#890](https://github.com/pubkey/rxdb/pull/890)

### 8.0.4 (13 November 2018)

Bugfixes:
  - Updated the dependencies with some bugfixes

### 8.0.3 (29. October 2018)

Bugfixes:
  - Reopening a database after using the wrong password did not work [#837](https://github.com/pubkey/rxdb/issues/837)

### 8.0.2 (7. October 2018)

Features:
  - Allow to use `_id` as primary field [#824](https://github.com/pubkey/rxdb/pull/824). Thanks [@will118](https://github.com/will118)

Bugfixes:
  - `RxDB.removeDatabase()` did not return a Promise [#822](https://github.com/pubkey/rxdb/pull/822). Thanks [@will118](https://github.com/will118)

### 8.0.1 (21. September 2018)

Bugfixes:
  - Does not compile in TypeScript with strict flag enabled [#448](https://github.com/pubkey/rxdb/issues/448)

### 8.0.0 (18. September 2018) BREAKING [read the announcement](./docs-src/releases/8.0.0.md)

Breaking:
  - Upgraded to [pouchdb 7.0.0](https://pouchdb.com/2018/06/21/pouchdb-7.0.0.html)
  - `disableKeyCompression` is renamed to `keyCompression` which defaults to `false`
  - `RxDatabase.collection()` now only accepts the json-schema as schema-attribute
  - It is no longer allowed to set required fields via `required: true`, use `required: ['myfield']` in compliance with the jsonschema standard
  - QueryChangeDetection is not enabled in the RxDatabase-options `queryChangeDetection: true`
  - Setters and `save()` are only callable on temporary documents
  - Removed `RxDocument.synced$` and `RxDocument.resync()`
  - Middleware-Hooks now have `plainJson` as first parameter and `RxDocument`-instance as second
  - Typings have been modified, [see](./docs-src/tutorials/typescript.md)
  - `postCreateRxDocument`-hooks will not be awaited if they are async

Features:
  - Added `RxDocument.atomicSet()`
  - Added `RxCollection.awaitPersistence()` for in-memory-collections
  - Added `RxReplicationState.denied$` [#763](https://github.com/pubkey/rxdb/issues/763)
  - Added option for CORS to server-plugin
  - `this`-scope of collection-hooks are bound to the collection itself [#788](https://github.com/pubkey/rxdb/issues/788)
  - All methods of `RxDocument` are bound to the instance [#791](https://github.com/pubkey/rxdb/issues/791)
  - Added `RxReplicationState.alive$`, [see](./docs-src/replication.md#alive). Thanks [@rafamel](https://github.com/rafamel)

Bugfixes:
  - checkAdapter doesn't cleanup test databases [#714](https://github.com/pubkey/rxdb/issues/714)
  - inMemory collections don't implement static methods [#744](https://github.com/pubkey/rxdb/issues/744)
  - inMemory collections do not sync up removals [#754](https://github.com/pubkey/rxdb/issues/754)
  - Ensure `final` fields cannot be changed on `RxDocument.atomicUpdate()` and `RxDocument.update()`
  - Fixed a missing dependency on the server-plugin

Other:
  - cross-instance communication is now done with https://github.com/pubkey/broadcast-channel (way better performance)
  - Upgrade to eslint 5 (no more babel-eslint)
  - Upgrade to babel7
  - Refactored `plugins/replication/.watchForChanges()` to fix sometimes-breaking-test with `RxReplicationState.complete$`
  - Split `RxCollection.watchForChanges()` into own plugin
  - Refactored `RxQuery`

### 7.7.1 (August 1, 2018)

Bugfixes:
  - newRxError is not a constructor [#719](https://github.com/pubkey/rxdb/issues/719) thanks [@errorx666](https://github.com/errorx666)
  - Collection name validation is too strict [#720](https://github.com/pubkey/rxdb/issues/720) thanks [@errorx666](https://github.com/errorx666)
  - Field names can't be one character long [#717](https://github.com/pubkey/rxdb/issues/717) thanks [@errorx666](https://github.com/errorx666)
  - Invalid value persists in document after failed update [#734](https://github.com/pubkey/rxdb/issues/734) thanks [@rybaczewa](https://github.com/rybaczewa)

Other
  - Moved `@types/core-js` to dev-dependencies [#712](https://github.com/pubkey/rxdb/issues/712)
  - Added more example the the RxQuery-Docs [#740](https://github.com/pubkey/rxdb/pull/740) thanks [@Celludriel](https://github.com/Celludriel)

### 7.7.0 (July 6, 2018)

Bugfixes:
  - Indexes do not work in objects named "properties" [#697](https://github.com/pubkey/rxdb/issues/697)
  - Wrong pouch-location when folderpath used for collection [#677](https://github.com/pubkey/rxdb/issues/677)
  - Mutating a result-array from `RxQuery.exec()` or `RxQuery.$` does not affect future calls [#698#issuecomment-402604237](https://github.com/pubkey/rxdb/issues/698#issuecomment-402604237)

Other:
  - Updated Angular-Example to 6.0.5 Thanks [@fuerst](https://github.com/fuerst)

### 7.6.1 (May 26, 2018)

Bugfixes:
  - Unhandled promise rejection with DOMException [#644](https://github.com/pubkey/rxdb/issues/644)
  - Prevent bug with replication of internal pouchdb's [#641](https://github.com/pubkey/rxdb/pull/641)
  - LocalDocument observe on field not working [#661](https://github.com/pubkey/rxdb/issues/661)
  - Skip defining getter and setter when property not defined in schema [#646](https://github.com/pubkey/rxdb/pull/646)
  - (typings) Fix `type: 'object'` not correctly recognized (via gitter at 2018 Mai 22 19:20)

### 7.6.0 (May 12, 2018)

Bugfixes:
  - Query cache is not being invalidated by replication [#630](https://github.com/pubkey/rxdb/issues/630)

Other:
  - Updated to rxjs 6.0.0
  - Added integration tests for couchdb

### 7.5.1 (May 3, 2018)

Bugfixes:
  - Indexes are no longer required thx [@gvuyk](https://github.com/gvuyk) [#620](https://github.com/pubkey/rxdb/issues/620)

Other:
  - Fixed typings for `additionalProperties` in schemas
  - Added performance-tests
  - Removed workarround for [pouchdb#6733](https://github.com/pouchdb/pouchdb/issues/6733)

Typings:
  - Added optional type for ORM-Methods

### 7.5.0 (April 24, 2018)

Features:
  - Added `RxCollection.insert$`, `RxCollection.update$`, `RxCollection.remove$` [read the docs](https://rxdb.info/rx-collection.html#observe-)

Other:
  - Added `dangerousRemoveCollectionInfo()` for migrations over rxdb-versions.
  - Improved typings for `RxChangeEvent`

### 7.4.4 (April 18, 2018)

Bugfixes:
  - Wrong index used when no sort specified [#609](https://github.com/pubkey/rxdb/issues/609)

Other:
  - Improved typings of `RxChangeEvent` thx [@hubgit](https://github.com/hubgit)

### 7.4.3 (April 7,2018)

Bugfixes:
  - Sort by sub object is not working [#585](https://github.com/pubkey/rxdb/issues/585)
  - Encrypted attachments not working inside of electron-renderer [#587](https://github.com/pubkey/rxdb/issues/587)
  - Schema fails with sub-sub-index [#590](https://github.com/pubkey/rxdb/issues/590)
  - Default value not applied when the stored value is `undefined` [#596](https://github.com/pubkey/rxdb/issues/596)

### 7.4.2 (March 22, 2018)

Bugfixes:
  - Wrong typings with custom build [#576](https://github.com/pubkey/rxdb/issues/576)

Features:
  - Add option to add pouchSettings to all pouchdb-instances [#567](https://github.com/pubkey/rxdb/pull/567) Thx [@EugeniaM](https://github.com/EugeniaM)

### 7.4.1 (March 11, 2018)

Bugfixes:
  - Remove preinstall-script [#558](https://github.com/pubkey/rxdb/issues/558) thx [@adam-lebon](https://github.com/adam-lebon)

### 7.4.0 (March 9, 2018)

Features:
  - Added `RxDatabase.server()` to quickly spawn couchdb-compatibe endpoint out of RxDB. Read [this](https://pubkey.github.io/rxdb/custom-build.html#server)
  - Use `CustomIdleQueue` for atomic updates to enable [#494](https://github.com/pubkey/rxdb/issues/494)

Bugfixes:
  - Default ignored when `0` [#528](https://github.com/pubkey/rxdb/pull/528) thx [@gvuyk](https://github.com/gvuyk)

### 7.3.3 (February 4, 2018)

Other:
  - Update to pouchdb version 6.4.3
  - Improve performance by using the profiler
  - Added typings for internal `pouchdb`-instance

### 7.3.2 (January 25, 2018)

Features:
  - Upgraded to pouchdb 6.4.2. [Read this](https://pouchdb.com/2018/01/23/pouchdb-6.4.2.html)

Typings:
  - Fix `RxCollection.findOne()` can return `null`

Other:
  - Improved [react-native-example](https://github.com/pubkey/rxdb/tree/master/examples/react-native) thx [@Darkbladecr](https://github.com/Darkbladecr)

### 7.3.1 (January 3, 2018)

Bugfixes:
  - Allow `number`-fields as index [#438](https://github.com/pubkey/rxdb/pull/438)
  - Ensure typescript `strict: true` works [#448](https://github.com/pubkey/rxdb/issues/448)

### 7.3.0 (December 18, 2017)

Features:
  - Added [ajv-validate](https://pubkey.github.io/rxdb/custom-build.html#ajv-validate)-plugin. Thx [@rybaczewa](https://github.com/rybaczewa)

Bugfixes:
  - inMemory() throws error when using primary-key [#401](https://github.com/pubkey/rxdb/issues/401)

Other:
  - Update to pouchdb [6.4.0](https://pouchdb.com/2017/12/16/pouchdb-6.4.0.html)
  - Optimize socket-pull by comparing internal last-change-time
  - do not hide fields with `value: undefined` in error-message [#403](https://github.com/pubkey/rxdb/issues/403)

## 7.2.0 (December 7, 2017)

Warning:
  - Removed automatic import of `pouchdb-adapter-memory` for in-memory-collections. Read [this](https://pubkey.github.io/rxdb/in-memory.html)

Features:
  - Added [options-parameter](https://pubkey.github.io/rxdb/plugins.html#options)
  - Added `postCreateRxDocument` [plugin-hook](https://github.com/pubkey/rxdb/blob/master/src/hooks.js)
  - Added [no-validate-plugin](https://pubkey.github.io/rxdb/custom-build.html#no-validate)
  - Added typings for `RxPlugin`

Bugfixes:
  - Query-Cache not used when declaring queries without mango-chain

Other:
  - Do not throw errors if the same plugin is added multiple times
  - Allow getting the collection via `RxDatabase().collection(name: string)`
  - Allow recreating the collection with different schema, if it has no documents
  - Split out error-messages into separate [own plugin](https://pubkey.github.io/rxdb/custom-build.html#error-messages)

## 7.1.1 (November 27, 2017)

Bugfixes:
  - Error on key-compression when nested value is null
  - Fix typings of `RxDocument.putAttachment()`

## 7.1.0 (November 22, 2017)

Other:
  - Reduced build-size by using [rxjs-lettable-operators](https://github.com/ReactiveX/rxjs/blob/master/doc/lettable-operators.md). Read [this](https://github.com/pubkey/rxdb/blob/master/docs-src/install.md#rxjs) if you have problems.
  - Improved typings [#368](https://github.com/pubkey/rxdb/pull/368) thx [@FlorianKoerner](https://github.com/FlorianKoerner)

## 7.0.1 (November 14, 2017)

Bugfixes:
  - Include `pouchdb-adapter-memory` as dependency [#365](https://github.com/pubkey/rxdb/issues/365)

## 7.0.0 (November 14, 2017)

Breaking:
  - Renamed `ingoreDuplicate` to `ingoreDuplicate` [#314](https://github.com/pubkey/rxdb/issues/314)
  - Improved typings [#329](https://github.com/pubkey/rxdb/pull/329) by [@ihadeed](https://github.com/ihadeed)

Features:
  - Added [attachments](https://pubkey.github.io/rxdb/rx-attachment.html)
  - Added [final fields](https://pubkey.github.io/rxdb/rx-schema.html#final)
  - Added [inMemory](https://pubkey.github.io/rxdb/in-memory.html)-collections
  - Added [local documents](https://pubkey.github.io/rxdb/rx-local-document.html)

Bugfixes:
  - Added error-message when you json-import on a non-existing collection [#319](https://github.com/pubkey/rxdb/issues/319)
  - Allow windows-foldernames (with backslash) as collection-name [343](https://github.com/pubkey/rxdb/issues/343)

Other:
  - Split out idle-queue into own [npm-module](http://npmjs.com/package/custom-idle-queue)
  - Enfore usage of strict-equality via eslint

## 6.0.1 (September 20, 2017)

- Fix `core is not defined` [#296](https://github.com/pubkey/rxdb/issues/296)

## 6.0.0 (September 19, 2017) BREAKING

Breaking:
  - Filenames are now kebab-case
  - `pouchdb-replication`-plugin is now imported by default, do not import it by your own.
  - `RxDB.create()` throws if you create the same database twice. (You can use [ignoreDuplicate](https://pubkey.github.io/rxdb/rx-database.html#ignoreduplicate))

Features:
  - Added [RxDatabase.requestIdlePromise()](https://pubkey.github.io/rxdb/rx-database.html#requestidlepromise)
  - Added [RxDB.checkAdapter()](https://pubkey.github.io/rxdb/rx-database.html#checkadapter)
  - Added [ignoreDuplicate](https://pubkey.github.io/rxdb/rx-database.html#ignoreduplicate)-parameter to `RxDB.create()`

Custom-Build:
  - Custom-build is now out of beta
  - If you use a custom-build, you have to change the import-paths. See [custom-build](https://pubkey.github.io/rxdb/custom-build.html)
  - Replication is now its own module [see](https://pubkey.github.io/rxdb/custom-build.html#replication)
  - Json import/exportis now its own module [see](https://pubkey.github.io/rxdb/custom-build.html#json-dump)

Bugfixes:
  - Allow null-selector [#267](https://github.com/pubkey/rxdb/issues/267)
  - `RxQuery.exec()` throws when out of change-event-buffer-bounds [#278](https://github.com/pubkey/rxdb/issues/278)
  - Fix deprecated warning that sometimes occurs with indexeddb-adapter `db.type()`
  - Add fallback to leader-election when [unload](https://github.com/pubkey/unload) not works (mostly when you use RxDB inside of an iFrame)

Other:
  - Use `RxError`-class to throw Custom errors with the `parameters`-attribute
  - Optimize leader-election to not waste resources when many tabs open
  - Optimize schema-parsing when multiple collections have the same schema
  - Reduced build-size by only using async/await if it makes sense
  - Pre-Parse schema to validator when [requestIdleCallback](https://developer.mozilla.org/de/docs/Web/API/Window/requestIdleCallback) available
  - Optimize socket-cleanup by using `requestIdlePromise`
  - Added plugin-hook for `preCreatePouchDb`

## 5.3.0 (August 25, 2017)

Features:
  - Added [custom builds](https://pubkey.github.io/rxdb/custom-build.html)
  - Added [plugin-support](https://pubkey.github.io/rxdb/plugins.html)
  - Added default exports. Use `import RxDB from 'rxdb'` instead of `import * as RxDB from 'rxdb'`

Bugfixes:
  - `RxQuery.or()` did not work with KeyCompression [#252](https://github.com/pubkey/rxdb/issues/252)

## 5.2.1 (July 17, 2017)

Quickfix because of new [pouchdb-import](https://github.com/pouchdb/pouchdb/issues/6603#issuecomment-315867346)

## 5.2.0 (July 17, 2017)

Features:
  - Added [RxCollection.atomicUpsert](https://pubkey.github.io/rxdb/rx-collection.html#atomicupsert)
  - Added [default values](https://pubkey.github.io/rxdb/rx-schema.html#default)
  - Added generic typings so it's easier to be extended [see](https://github.com/pubkey/rxdb/blob/master/examples/angular2/app/src/RxDB.d.ts)

Other:
  - Split out test-util into its own npm-module [async-test-util](https://github.com/pubkey/async-test-util)
  - Upgrade to pouchdb version [6.3.4](https://github.com/pouchdb/pouchdb/releases/tag/6.3.4)

Bugfixes:
  - Settings values to `null` did not work on temporaryDocuments [#215](https://github.com/pubkey/rxdb/issues/215)
  - `RxDocument.atomicUpdate()` did not run when reusing after a while
  - `RxQuery.toString()` was sometimes not predictable

**WARNING**: If you use RxDB with angular2||zone.js, you might have the error [_global is not defined](https://github.com/angular/zone.js/issues/835). Wait for the next zone.js release before updating RxDB.

## 5.1.0 (July 10, 2017)

Features:
  - Added instanceOf-checks

Bugfixes:
  - AutoMigrated caused infinity-loop [#212](https://github.com/pubkey/rxdb/issues/212)
  - Minor bugs on the typings

Other:
  - Use [requestIdleCallback](https://developer.mozilla.org/de/docs/Web/API/Window/requestIdleCallback) on non-prio-tasks for better performance on browsers
  - Optimise socket-pull-intervall to not waste resources on slow devices
  - split out test-util from util to optimize build-size
  - remove lodash completely

## 5.0.0 (June 20, 2017) BREAKING

Features:
  - Added `RxDocument.atomicUpdate()` [docs](https://pubkey.github.io/rxdb/rx-document.html#atomicUpdate)
  - Added `RxCollection.remove()` [docs](https://pubkey.github.io/rxdb/rx-collection.html#clear)
  - Added `RxDatabase.remove()` [docs](https://pubkey.github.io/rxdb/rx-database.html#remove)
  - Added options for `RxCollection.sync()`: direction and pouchdb-replication-settings [docs](https://pubkey.github.io/rxdb/rx-collection.html#sync)
  - Added query-param for `RxCollection.sync()` to allow selector-based replication [docs](https://pubkey.github.io/rxdb/rx-collection.html#sync)
  - Added TemporaryDocuments `RxCollection.newDocument()` [docs](https://pubkey.github.io/rxdb/rx-collection.html#newDocument)

Breaking:
  - `postCreate`-hooks can no longer be async
  - `RxCollection.sync()` completely changed [docs](https://pubkey.github.io/rxdb/replication.html)

Other:
  - Added .babelrc to .npmignore
  - Added build-tests to travis

## 4.1.0 (June 7, 2017)

Features:
  - Added `postCreate`-[hook](https://pubkey.github.io/rxdb/middleware.html#postCreate) [#165](https://github.com/pubkey/rxdb/issues/165)
  - Added `RxQuery.update()` and `RxDocument.update()` [#143](https://github.com/pubkey/rxdb/issues/143) Thanks [@lgandecki](https://github.com/lgandecki)

Bugfixes:
  - QueryCache returns old RxQuery when `.regex()` is used [#190](https://github.com/pubkey/rxdb/issues/190)
  - `RxDocument.resync()` was broken [174](https://github.com/pubkey/rxdb/issues/174)

Other:
  - Throw error if `RxQuery.sort()` runs on field which is not in the schema [#146](https://github.com/pubkey/rxdb/issues/146)
  - extract `watchForChanges` to allow custom sync-operations [#197](https://github.com/pubkey/rxdb/pull/197)
  - Added [travis-ci](https://travis-ci.org/)

## 4.0.2 (May 17, 2017)

Bugfixes:
  - Ensure es6-build does not contain es7-features
  - Ensure everything works after using UglifyJs

## 4.0.1 (May 17, 2017)

Bugfixes:
  - `jsnext:main` and `module` now point to es6 instead of es7-stage-0 [commit](https://github.com/pubkey/rxdb/commit/d3a14cc417b04e32e2c534908dc62b0bcd654a5f) [issue](https://github.com/pubkey/rxdb/issues/172)
  - Sort on primary fails without non-id primary [commit](https://github.com/pubkey/rxdb/commit/59143a61530069f6e90ae203019d494d507330e9)
  - QueryChangeDetection breaks on no-resort-optimisation [commit](https://github.com/pubkey/rxdb/commit/c7f9b3e601d0bfbbde3ee410f00b017b4490dded)

## 4.0.0 (May 5, 2017) BREAKING

Breaking:
  - RxQuery's are now [immutable](https://pubkey.github.io/rxdb/rx-query.html#notice-rxquerys-are-immutable)
  - RxQuery.$ does not emit `null` when running
  - RxQuery will sort by primary (ASC) as default

Features:
  - Added [QueryChangeDetection](https://pubkey.github.io/rxdb/query-change-detection.html) (in **beta**, disabled by default)

Other:
  - upgraded to pouchdb [v6.2.0](https://pouchdb.com/2017/04/20/pouchdb-6.2.0.html)
  - re-executing queries while nothing happend to the collection, is now fetched

## 3.0.8 (April 20, 2017)

Bugfixes:
  - `findOne().$` did not have `limit:1`
  - `findOne(string).$` streams all documents when `_id` as primary

## 3.0.7 (April 10, 2017)

Bugfixes:
  - Fixed es6-imports for webpack-builds

## 3.0.6 (March 29, 2017)

Features:
  - [Population](https://pubkey.github.io/rxdb/population.html) can now be done on arrays

Other:
  - improved typings

## 3.0.5 (March 21, 2017)

Bugfixes:
  - overwrites default selector on `RxQuery.sort()`

Other:
  - Refactor RxQuery for better performance
  - Refactor mquery for smaller build
  - More tests for RxQuery

## 3.0.4 (March 12, 2017)

Bugfixes:
  - Vuejs runs populate-getter on changedetection [#75](https://github.com/pubkey/rxdb/issues/75)
  - `isDeepEqual` does not work correctly for Arrays [#76](https://github.com/pubkey/rxdb/issues/76)
  - wrong `storageEngine` in the typings

## 3.0.3 (March 6, 2017)

Features:
  - Added RxDocument.[deleted](https://pubkey.github.io/rxdb/rx-document.html#get-deleted)
  - Added RxDocument.[synced](https://pubkey.github.io/rxdb/rx-document.html#get-synced)
  - moved from [jsonschema](https://www.npmjs.com/package/jsonschema) to [is-my-json-valid](https://www.npmjs.com/package/is-my-json-valid)

Bugfixes:
  - No error on sync when remote document is deleted [680f75bfcbda3f71b6ba0a95ceecdc6b6f30ba58](https://github.com/pubkey/rxdb/commit/680f75bfcbda3f71b6ba0a95ceecdc6b6f30ba58)

## 3.0.2 (March 2, 2017)

Bugfixes:
  - compound-index not being created [#68](https://github.com/pubkey/rxdb/issues/68)

## 3.0.1 (March 2, 2017)

Bugfixes:
  - new document does not get new state on remove-reinsert [#66](https://github.com/pubkey/rxdb/issues/66)

## 3.0.0 (February 27, 2017) BREAKING

Features:
  - added [DataMigration](https://pubkey.github.io/rxdb/data-migration.html)
  - added [ORM/DRM](https://pubkey.github.io/rxdb/orm.html)-capabilities
  - added [RxQuery.remove()](https://pubkey.github.io/rxdb/rx-query.html)
  - added [Population](https://pubkey.github.io/rxdb/population.html)
  - added [RxDocument.deleted$](https://pubkey.github.io/rxdb/rx-document.html#deleted)
  - added [RxDocument.synced$](https://pubkey.github.io/rxdb/rx-document.html#synced)
  - added [RxDocument.resnyc()](https://pubkey.github.io/rxdb/rx-document.html#resync)
  - added [RxCollection.upsert()](https://pubkey.github.io/rxdb/rx-document.html#synced)
  - non-top-level-indexes are now allowed
  - `RxQuery.sort()` now works on non-top-level-indexes

Bugfixes:
  - running `RxDocument().save()` twice did not work

Breaking:
  - Collection-names must match `^[a-z][a-z0-9]*$` Fixes [#45](https://github.com/pubkey/rxdb/issues/45)
  - RxDB.create has new api with destructuring [see](https://pubkey.github.io/rxdb/rx-database.html)
  - RxDatabase.collection() has new api with destructuring [see](https://pubkey.github.io/rxdb/rx-database.html)
  - schema-fieldnames must match the regex: `^[a-zA-Z][[a-zA-Z0-9_]*]?[a-zA-Z0-9]$`
  - `RxDatabase.collection()` only to create collection, use `myDatabase.heroes` to get existing one
  - `RxDB.create()` multiInstance is now true by default
  - `rxjs` and `babel-polyfill` are now peerDependencies

## 2.0.5 (February 25, 2017)

Features:
  - possibility to add `pouchSettings` when creating a collection
  - typings compatible with `noImplicitAny` Typescript projects

## 2.0.4 (February 12, 2017)

Bugfixes:
  - top-level array of document not working [#50](https://github.com/pubkey/rxdb/issues/50)
  - event on document.remove() not fired at query-obserable [#52](https://github.com/pubkey/rxdb/issues/52)

## 2.0.3 (January 31, 2017)

Features:
  - save full schema in internal database once

Bugfixes:
  - Throw when .findOne() is called with number or array
  - ADD babel-polyfill to dependencies [#40](https://github.com/pubkey/rxdb/issues/40)

## 2.0.2 (January 27, 2017)

Bugfixes:
  - Throw when .regex() is used on primary

## 2.0.1 (January 26, 2017)

Refactor:
  - Because IE11 does not support the Proxy-Object, [defineGetter/Setter](https://developer.mozilla.org/de/docs/Web/JavaScript/Reference/Global_Objects/Object/__defineGetter__) is now used
  - Tests now run in all installed browsers

Bugfixes:
  - Fixed tests for IE11

## 2.0.0 (January 23, 2017) BREAKING

Features:
  - key-compression for better space-usage

Breaking:
  - schema-objects are now normalized (order alphabetic) before hashing
  - RxQuery.select() is removed since it has no better performance than getting the whole document
  - RxChangeEvent on sockets do no longer contain the documents-data for performance-reason
  - RxQuery.$ only emits when the result actually changes [#31](https://github.com/pubkey/rxdb/issues/31)

Bugfixes:
  - console.dir on RxDocument now works

## 1.7.7 (January 13, 2017)

Features:
  - add [Proxy-wrapping arround RxDocument](https://pubkey.github.io/rxdb/rx-document.html)

## 1.6.7 (January 11, 2017)

Features:
  - add [middleware-hooks](https://pubkey.github.io/rxdb/middleware.html)

## 1.5.6 (December 22, 2016)

Bugfixes:
  - direct import 'url'-module for react native

## 1.5.5 (December 20, 2016)

Features:
  - refactor socket to save db-io
  - wrap BroadcastChannel-API
  - added [leader-election](https://pubkey.github.io/rxdb/leader-election.html)
  - sync() will only start if db is leader

Bugfixes:
  - cleanup all databases after tests
  - remove broken builds from dist-folder
