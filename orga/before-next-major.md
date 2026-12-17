# Things do to before the next major release

This list contains things that have to be done but will create breaking changes.

## Remove the DenoKV RxStorage

The Deno team joined Cloudflare on October 9, 2026 (https://deno.com/blog/cloudflare). Deno Deploy, which hosts the globally replicated DenoKV, shuts down six months after that, and the Deno runtime only gets bug fixes and security updates for one more year. The DenoKV RxStorage was deprecated for that reason.

In the next major:
- Remove `src/plugins/storage-denokv`, its `exports` entry in `package.json` and its case in `test/unit/config.ts`.
- Remove the `test:deno:denokv` scripts and the `run deno tests:denokv` step in `.github/workflows/main.yml`.
- Remove `docs-src/docs/rx-storage-denokv.md`, its sidebar entry, and the links to it from other docs pages. Add a redirect from `rx-storage-denokv.html` to `rx-storage.html`.

## Make the query matcher and the MongoDB RxStorage return the same results

The MongoDB RxStorage sends the selector and the sort of a query to the MongoDB server. For some queries MongoDB returns other documents than the RxDB query matcher, which is based on [mingo](https://github.com/kofrasa/mingo), and so than every other RxStorage:

- `$eq`, `$ne`, `$in` and `$nin` with an object value: MongoDB also compares the order of the object keys.
- `$gte` and `$lte` with `null`: MongoDB also matches documents where the field is missing.
- `$type`: MongoDB also matches arrays that contain a value of the type, and it does not know the alias `boolean` (only `bool`).
- `$mod`: MongoDB truncates decimal numbers before the division.
- Sort on a field that is missing in one document and `null` in another one: MongoDB sorts both as equal, the RxDB sort comparator puts missing fields first.

The six tests in `test/unit/rx-storage-query-correctness.test.ts` that cover these queries are disabled on the MongoDB RxStorage with `notRunIfTrue`. See https://github.com/pubkey/rxdb/pull/10169 and https://github.com/pubkey/rxdb/pull/10119

This has to be fixed in mingo first, so that mingo evaluates these queries like MongoDB does. It changes the query results of all other RxStorages, which is why it is a breaking change.

In the next major:
- Update mingo (or the RxDB query matcher and sort comparator) so that the results are equal to the ones of MongoDB.
- Change the expected results of these six tests and remove their `notRunIfTrue` for `mongodb`.

## sortObject() performance improvements

https://github.com/pubkey/rxdb/pull/9153

## Schema normalization must not depend on the device locale

`sortObject()` sorts the keys with `localeCompare()` without a fixed locale. The order, and with it the schema hash, depends on the device locale. For example in Czech and Slovak "ch" sorts after "h", so a schema with the keys `chunk_id` and `hint` gets a different hash when the device or app language changes. See https://github.com/pubkey/rxdb/issues/9128

For now `addCollections()` runs a `deepEqual()` check on the stored schema when the hashes differ and does not throw `DB6` when the content is equal.

In the next major:
- Change the normalization in `sortObject()` to no longer use `localeCompare()`, for example a plain code unit comparison (`a < b`). This is faster and does not depend on the locale, but it changes the hash of existing schemas, which is why it is a breaking change.
- Remove the `deepEqual()` fallback check in `addCollections()` again.

## Add end-to-end TypeScript typings for mango queries

https://github.com/pubkey/rxdb/pull/8941

## Replace `simple-peer` with `@thaunknown/simple-peer`

The `simple-peer` package that the [WebRTC replication](https://rxdb.info/replication-webrtc.html), the Google Drive replication and the Microsoft OneDrive replication use is unmaintained. Its last release was `9.11.1` in February 2022 and its repository has over 100 open issues. It depends on `buffer`, `readable-stream`, `randombytes`, `get-browser-rtc`, `queue-microtask`, `err-code` and `debug`, and those Node.js shims are what reaches the users:

- https://github.com/pubkey/rxdb/issues/8605 `ReferenceError: global is not defined` from `randombytes`, which breaks Angular builds.
- https://github.com/pubkey/rxdb/issues/4960 `Cannot read properties of undefined (reading 'call') at _Peer.Readable`.
- https://github.com/pubkey/rxdb/issues/7365 npm audit reports `rxdb -> Depends on vulnerable versions of simple-peer`.
- The error code `RC7` exists only to tell people that `simple-peer` needs `process.nextTick()` to be polyfilled.
- `createSimplePeerWrtc()` exists only to work around `simple-peer` mutating the `RTCSessionDescription` objects of WebRTC polyfills.

[@thaunknown/simple-peer](https://www.npmjs.com/package/@thaunknown/simple-peer) is an API compatible fork that is still released. It is ESM, replaces `readable-stream` and `buffer` with `streamx` and `Uint8Array`, and has a `lite.js` entry point that contains only the data channel code and not the MediaStream handling, which is the only part that RxDB uses.

RxDB only uses `new Peer({initiator, config, trickle})`, the `signal`, `connect`, `data`, `close` and `error` events and `.signal()`, `.send()` and `.destroy()`, so the swap itself is small. These things were found while trying it out and have to be handled:

- **It must be an optional peer dependency**, like `firebase` and `mongodb`. The fork depends on `webrtc-polyfill`, which depends on `node-datachannel`, a native NAPI addon with an install script. As a normal dependency that native install runs on every `npm install rxdb`, browser only apps included. Requiring the install is the main reason why this is a breaking change.
- **It can never be loaded with `require()`.** `webrtc-polyfill` has no `require` condition in its `exports` map, which fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`, and `webrtc-polyfill/lib/Blob.js` starts with a top-level await, which fails with `ERR_REQUIRE_ASYNC_MODULE` on every Node.js version. Raising the `engines` field does not help. It has to be loaded with a dynamic `import()`, which babel and tsx both leave untouched, otherwise `require('rxdb/plugins/replication-webrtc')` breaks in the CommonJS build. The testcases of the Google Drive and OneDrive replication run through tsx and are affected the same way.
- **The `data` event emits `Uint8Array` instead of a Node.js `Buffer`.** All three call sites decode the payload with `toString()` or `+ ''`, which on a `Uint8Array` returns the comma separated byte values instead of the JSON string. They have to decode with a `TextDecoder`, otherwise every message fails to parse.
- **React Native still needs a WebRTC implementation.** The fork removed the `wrtc` option and reads the api from `webrtc-polyfill`, which covers browsers with the native api and Node.js with `node-datachannel`. React Native is neither and `webrtc-polyfill` has no `react-native` export condition. Because the fork reads the api from the global scope once at load time, the `wrtc` option can be kept working by writing it to the global scope right before the lazy `import()`. On top of that, Metro has to be told to resolve `webrtc-polyfill` to its browser build, otherwise it picks the Node.js one with the native module.
- `RC7` and `ensureProcessNextTickIsSet()` can be removed. `streamx` uses `queueMicrotask()`.
- `@types/simple-peer` can be dropped, but the fork ships no types, so the used part of the api has to be declared. Declaring only the used part narrows the public `SimplePeer` type, which breaks the builds of people who call other methods on the peers from `connect$` and `message$`.
- `@thaunknown/simple-peer` has to be added to the ignored modules of the `test:deps` script, next to `ws`, because `dependency-check` only detects static imports.

A full implementation with green CI is at https://github.com/pubkey/rxdb/pull/8900

## Remove the premium re-exports of the reactivity plugins

The `reactivity-vue` and `reactivity-preact-signals` plugins moved from RxDB Premium to the free RxDB core (`rxdb/plugins/reactivity-vue`, `rxdb/plugins/reactivity-preact-signals`). The premium package still has plugins with the same names that only re-export the core plugins, so that existing imports from `rxdb-premium/plugins/reactivity-*` do not break. In the next major version, remove these re-exporting premium plugins and tell users in the changelog to import from `rxdb/plugins/reactivity-vue` and `rxdb/plugins/reactivity-preact-signals` instead.


## Remove the `CE1` dev-mode check for UPDATE events without `previousDocumentData`

`rxChangeEventToEventReduceChangeEvent()` in `src/rx-change-event.ts` throws `CE1` in dev-mode when an RxStorage emits an `UPDATE` event without `previousDocumentData`. It was added together with the removal of the `'UNKNOWN'` fallback from the PouchDB era, so that custom RxStorage implementations which relied on that fallback fail loudly instead of silently producing wrong query results. All RxStorages build their events with `categorizeBulkWriteRows()`, which always sets `previousDocumentData`. In the next major version, remove the check and the `CE1` error code. See https://github.com/pubkey/rxdb/pull/9306

## Remove the legacy subject fallback of the NATS replication

The NATS replication percent-encodes the primary key in the subject with `encodeNatsSubjectToken()`. Before that, documents were stored under the plain subject `<subjectPrefix>.<docId>`. For ids with a `%`, or with a `*` or `>` inside a longer id like `a*b`, the legacy subject differs from the encoded one, so the push handler has a fallback for documents that are still stored under the legacy subject:

- `getNatsLegacyDocumentSubject()`, `getNatsLegacyServerDocumentState()` and `moveNatsLegacyDocument()` in `src/plugins/replication-nats/nats-helper.ts`.
- In the push handler, the move of a legacy document that occupies the encoded subject of another document (the legacy subject of `a%2Eb` is the encoded subject of `a.b`) and the lookup of the legacy subject when the encoded subject has no message.

A legacy document is only moved when it is written again. Removing the fallback before all legacy documents are moved breaks them: the pull still returns them, but the push no longer finds their server state, so the conflict detection does not work and the old message stays in the stream next to the new one. In the next major version, remove the fallback and tell users in the changelog to move the legacy documents first, for example by running a one-time migration that reads all subjects with a `LastPerSubject` consumer and calls `moveNatsLegacyDocument()` for every message whose subject is not `getNatsDocumentSubject(subjectPrefix, docId)`. See https://github.com/pubkey/rxdb/issues/9343

## Make `crypto-js` an optional peer dependency

`crypto-js` is a normal `dependency` pinned at `4.2.0`, so **every** `npm install rxdb` pulls it in, including the installs of everyone who never touches the encryption plugin. It is used in exactly one place, `import pkg from 'crypto-js'` in `src/plugins/encryption-crypto-js/index.ts`, and nothing else in `src/` imports it.

The reason to move it: `crypto-js` is no longer maintained. Its npm page marks it as discontinued, `4.2.0` is the last release and its own README recommends the native crypto module. Since RxDB generates a CycloneDX and an SPDX SBOM for every release and attaches both to the GitHub release, that discontinued package is now listed in a machine readable file for every consumer, and a dependency scanner flags it without anyone reading the docs. Making it optional keeps it out of the dependency tree and out of the SBOM of everyone who does not use the plugin.

It has to be a `peerDependency` with `peerDependenciesMeta.optional`, the same as `firebase`, `mongodb` and `nats`. That is the breaking part: people who use `rxdb/plugins/encryption-crypto-js` have to install `crypto-js` themselves.

These things have to be handled:

- **`crypto-js` has to stay a `devDependency`.** `src/plugins/test-utils/config.ts` imports `wrappedKeyEncryptionCryptoJsStorage`, so the test utils pull the plugin in and the repo's own test suite needs the package present. The test utils also ship inside the npm package, so anyone importing `rxdb/plugins/test-utils` needs `crypto-js` installed as well, which is worth a line in the changelog.
- **Check what `test:deps` does with it.** The script runs `dependency-check` with `--no-dev` over `./dist/cjs/plugins/encryption-crypto-js/index.js`. Verify whether a `peerDependency` counts as satisfying the import. If it does not, add `--ignore-module crypto-js` next to the existing `ws` and `graphql` entries.
- **The import is static and `encryptString()` / `decryptString()` are synchronous.** Without the package installed the plugin throws at import time with a module resolution error rather than an RxDB error. Turning it into a lazy `import()` would make the whole encryption path async, which is a much larger change, so the static import is probably worth keeping. Decide whether a clearer error is needed instead, for example a check in the plugin's `init` that throws a dedicated error code.

Open question, not decided: whether the free plugin should keep using `crypto-js` at all. `encryptString()` calls `AES.encrypt(value, password)` with the password as a string, which makes crypto-js derive the key with the OpenSSL compatible scheme (MD5, one iteration) and produce unauthenticated AES-CBC. `MINIMUM_PASSWORD_LENGTH` is `8`. The [encryption docs](https://rxdb.info/encryption.html) now carry a warning that points security relevant users at `encryption-web-crypto`. Moving the free plugin to the Web Crypto API as well, or deprecating it, is a separate decision and a separate breaking change, because it changes the ciphertext format and makes existing stored data unreadable without a migration.

## Enable enum-compression in the key-compression plugin

`jsonschema-key-compression` can store the value of a property as the index of that value inside of the `enum` of the property. With the enum `['admin', 'editor', 'viewer']` the value `'editor'` is stored as the number `1`. It is opt-in with the fourth parameter of `createCompressionTable()`, exactly because turning it on changes the stored format. See https://github.com/pubkey/jsonschema-key-compression/pull/756

Only enums where every value is a string are compressed, and only when the property name has the same enum at every place where it occurs in the schema, so the gain depends on the schema. On the test object of the library it is 300 to 291 characters raw and 181 to 174 gzipped, and the gain grows with the length of the enum values.

In the next major:
- Pass `true` as the fourth parameter of the `createCompressionTable()` call in `getCompressionStateByRxJsonSchema()` in `src/plugins/key-compression/index.ts`. Nothing else in the plugin has to change, `compressObject()`, `decompressObject()`, `compressQuery()` and `createCompressedJsonSchema()` all read the enum-table from the compression-table.
- Also rename the key-compression plugin to be just called 'compression', because it then no longer compresses only the keys.

Why it is breaking, and what has to be handled:

- **Documents that are already stored keep the string value.** The compressed schema declares `type: 'number'` with the indexes as `enum` for such a field, so an old document no longer validates against it, and a query for `'editor'` is compressed to `1` and does not match it. This needs a schema version bump and a migration strategy that rewrites every document. `decompressObject()` leaves a value that is not an index untouched, so the old string should survive the read of the migration and be written back as an index, but that has to be verified against the storages, not assumed.
- **Indexes over an enum field change their stored values** from strings to numbers. The indexes are rebuilt by the migration anyway, but any code that reads an index value directly, or a `$gt`/`$lt` bound that is sent to the storage for such a field, is affected. The indexes themselves stay correctly ordered, because the library assigns them in the alphabetical order of the values.
- **`$type` and `$mod` are not transformed by `compressQuery()`.** On an enum field they would run against the number instead of the string. Decide whether to document that or to throw in dev-mode.
- **It assumes the data matches the schema.** A document that stores a number where the schema declares a string-enum cannot be told apart from an already compressed value. The schema validation plugins catch this, but they are optional, so this should at least be a dev-mode check or a line in the docs.
- It needs the `jsonschema-key-compression` release that contains enum-compression, which is not released yet.

## Replication: Add `newDocumentRevision` to the push rows

When a push request fails, RxDB sends the rows again. The write could have already reached the remote while only the response got lost, so the remote gets the same write twice. A push row has no identity that the remote could use to detect that:

```ts
{
    assumedMasterState: { id: 'todo1', name: 'Learn RxDB', done: false, _deleted: false },
    newDocumentState: { id: 'todo1', name: 'Learn RxDB', done: true, _deleted: false }
}
```

The fork document already has such an identity, its `_rev` (`<height>-<databaseInstanceToken>`, see `createRevision()` in `src/plugins/utils/utils-revision.ts`). It is stored with the document, so it is the same on each retry, also after the JavaScript process was restarted and when the rows are batched differently. But `writeDocToDocState()` in `src/replication-protocol/helper.ts` strips `_rev` and `_meta` before the rows are given to the push handler.

In the next major, a push row looks like this:

```ts
{
    assumedMasterState: { id: 'todo1', name: 'Learn RxDB', done: false, _deleted: false },
    newDocumentState: { id: 'todo1', name: 'Learn RxDB', done: true, _deleted: false },
    newDocumentRevision: '2-ipivwauvdn'
}
```

The remote stores the last applied revision of each document and skips a row when the `newDocumentRevision` of that document was already applied. This makes the push idempotent per document, which also covers a batch that was only partially written before the request died.

What has to be changed:

- **Type**: Add `newDocumentRevision: string` to `RxReplicationWriteToMasterRow` in `src/types/replication-protocol.d.ts`.
- **Upstream**: Set it in `persistToMaster()` in `src/replication-protocol/upstream.ts` from `fullDocData._rev` where `writeRowsToMaster[docId]` is created.
- **Replication plugin**: The `masterWrite()` wrapper in `src/plugins/replication/index.ts` creates a new row object when a custom `deletedField` is used. It spreads the row, so the field is kept, but add a test for it.
- **Schema migration**: `src/plugins/migration-schema/rx-migration-state.ts` calls `masterWrite()` with its own migrated rows and has to set the field too.
- **Receiving side**: `rxStorageInstanceToReplicationHandler()` in `src/replication-protocol/index.ts` is the remote of the WebRTC and WebSocket replications. Decide if its `masterWrite()` uses the revision to skip duplicates or if the comparison with the `assumedMasterState` is enough there.
- **RxServer**: The [rxdb-server](https://github.com/pubkey/rxdb-server) has to implement the duplicate detection in its replication endpoint and must have tests for it: a push that is sent twice with the same `newDocumentRevision` must only be applied once, also when the server was restarted in between and when the second request has the rows in a different batch.
- **GraphQL**: `graphQLSchemaFromRxSchema()` has to add the field to the `PushRow` input type and `pushQueryBuilderFromRxSchema()` has to send it.
- **Other replication plugins**: CouchDB, Firestore, MongoDB, Supabase, Appwrite, NATS, Google Drive, and Microsoft OneDrive read the rows in their push handlers. Check that the additional field does not end up in the written document and use it for duplicate detection where the backend makes that possible.
- **Tests**: Add a test to `test/unit/replication.test.ts` where the push handler writes the rows and then throws, so that the retry has the same `newDocumentRevision`. Add one that restarts the replication between the failed and the successful push. `getPushHandler()` in `src/plugins/test-utils/replication.ts` can be used as the remote.
- **Docs**: Add a section to `docs-src/docs/replication.md` that covers how to correctly handle duplicate pushes on the remote. It replaces the vague advice in the "Error handling" section to "add a unique write id field to the document". The section must contain:
    - Why duplicates happen (retry after a lost response, restart of the app, partially written batch).
    - A backend example that stores the last applied revision per document and skips a row with a known `newDocumentRevision`, in the same transaction that writes the document.
    - What the remote returns for a skipped row. It must not return it as a conflict, otherwise the client runs the conflict handler for its own write.
    - That the revision must be used together with the primary key and how long the remote has to keep the applied revisions.
    - What to do with writes that have side effects on the remote (counters, payments, emails), because these are the cases where a duplicate does real damage.
- **Other docs**: Add the field to the push endpoint of `docs-src/docs/replication-http.md` and update the push rows that are shown in `replication-graphql.md`, `rx-server.md`, and `migration-schema.md`. Mention it in the release notes of the major as a breaking change for custom backends.

Why it is breaking, and what has to be handled:

- **The rows get a new field.** Remotes that validate the rows strictly reject it, for example a GraphQL input type like `HumanInputPushRow` or a schema validation on the server.
- **The revision is only unique per document.** The remote has to use the primary key together with the revision. The height starts at `1` again when a deleted document was purged by the cleanup plugin and is inserted again with the same primary key on the same device, so the remote must not keep the applied revisions forever.
- **Rows that are changed by the `push.modifier`** keep the revision of the unmodified fork document. Decide if that is documented or if the modifier also gets the revision.
- **Conflicts**: When the conflict handler resolves a conflict, the resolved document is written to the fork with a new revision and pushed as a new row. This must not be detected as a duplicate, which works because the revision height is increased.

A non-breaking variant was tried in [#9463](https://github.com/pubkey/rxdb/pull/9463). It called the `push.handler` with a second argument that contained a random `requestId` which was the same on all retries of a request. It was dropped because the `requestId` was only kept in memory: After a restart of the app the same writes are pushed with a new `requestId`, and the rows can be batched differently so that the same request no longer exists.

---------------------------------
## Define `final` fields on the top level of the schema

Today a field is made final by setting `final: true` inside the definition of that field in `properties`. A `final: true` inside a nested field is accepted by the schema check but has no effect: `getFinalFields()` in `src/rx-schema-helper.ts` only reads the top level properties, so a nested final field can be changed.

In the next major version, change this to the following:

- Final fields are defined on the top level of the schema, like `required` and `encrypted`: `final: ['name', 'foo.bar.xyz']`.
- Final fields do not have to be required. When a final field is not set on the first insert, it cannot be added later.
- Defining `final` inside the definition of a field is no longer possible, also not inside a nested field. To make a nested field final, add its path to the top level list, for example `foo.bar.xyz`.

Until then nothing is changed: no dev-mode check for a nested `final` is added and the docs keep describing the current behavior.


## Maybe later (not sure if should be done)


## Do not allow type mixing

In the RxJsonSchema, a property of a document can have multiple types like

```ts
{
    type?: JsonSchemaTypes | JsonSchemaTypes[];
}
```

This is bad and should not be used. Instead each field must have exactly one type.
Having mixed types causes many confusion, for example when the type is `['string', 'number']`,
you could run a query selector like `$gt: 10` where it now is not clear if the string `foobar` is matching or not.

## RxStorage: Add RxStorage.info() which also calls parents

Having an .info() method helps in debugging stuff and sending reports on problems etc.


## Rename "RxDB Premium" to "RxDB Enterprise"

Most "normal" users do not need premium access so we should name it "RxDB Enterprise" to make it more clear that it is intended to bought by companies.


## Refactor data-migrator

 - Migration strategies should be defined [like in WatermelonDB](https://nozbe.github.io/WatermelonDB/Advanced/Migrations.html) with a `toVersion` version field. We should also add a `fromVersion` field so people could implement performance shortcuts by directly jumping several versions. The current migration strategies use the array index as `toVersion` which is confusing.

## RxStorage: Add a commit sequence to query results and change events

A storage can make a write visible to queries before the change event of that write reaches the RxCollection. This always happens with multiInstance (the event of another tab comes over the BroadcastChannel after the commit) and with the remote storage, so it cannot be fixed by pinning the emit timing in the RxStorage contract. When a query runs in that gap, the event is applied again on top of a result that already contains the write. The result window buffer does not tolerate this and can end up with duplicate documents or a skipped document in the result. See [#9381](https://github.com/pubkey/rxdb/pull/9381), which only covers writes of the same JavaScript process by waiting for pending `bulkWrite()` calls in `_execOverDatabase()`.

Idea:
- Each storage instance keeps a commit sequence number that is incremented in the same transaction as each `bulkWrite()`, for example in a single meta row.
- `query()` and `count()` return the sequence they have read in their read transaction: `{ documents, sequence }`.
- Each `EventBulk` contains the sequence of its write. Events from other tabs and from the remote storage carry the same number because the storage assigned it on commit.
- `__ensureEqual()` drops all events with a sequence that is lower or equal to the sequence of the current result. Then the `pendingWrites` wait and maybe the rerun loop in `_execOverDatabase()` can be removed.
- The existing `EventBulk.checkpoint` cannot be used for this because its `lwt` comes from the clock of each tab and is not ordered by commit across tabs.

Breaking for RxStorage implementations, not for RxDB users. It can be introduced as an optional field in a minor release (storages without it keep the current behavior) and be made required in the next major.

## Attachments: make the storage key of attachment data unambiguous

The memory, Dexie.js, localStorage, and FoundationDB storages build the key of the attachment data as `documentId + '||' + attachmentId`. The document `todo1` with the attachment `b||c.txt` and the document `todo1||b` with the attachment `c.txt` get the same key, so one overwrites or deletes the attachment data of the other.

Todo:
- Build the key with one shared function that cannot give the same key for two different pairs, for example by escaping `|` and `%` in both parts when the attachment id contains `||` or starts with `|`.
- This changes the key of attachments whose id contains `||` or starts with `|`. Data that was stored under the old key is no longer found, which is why it must be done in a major release. Either migrate these keys or state it in the release notes.
- The premium storages must use the same function.

An implementation with tests is in the closed pull request [#9613](https://github.com/pubkey/rxdb/pull/9613).

## RxStorage: make the name of the physical store unambiguous

The Dexie.js, localStorage, and memory storages join the database name, the collection name, and the schema version into the name of the physical store. When a name contains the separator, two different databases use the same store and see each other's documents.

- localStorage uses `<db>--<collection>--<version>`: the database `app--staging` with the collection `todos` collides with the database `app` with the collection `staging--todos`.
- Dexie.js uses `rxdb-dexie-<db>--<version>--<collection>`: `app--0--staging` with `todos` collides with `app` with `staging--0--todos`.
- The memory storage joins with `--memory--`.
- The DenoKV storage joins with `|` and the FoundationDB storage with `.`, which collides only with collection names that dev-mode rejects.

Todo:
- Build a store name that can only be split back into its parts in one way, for example with a length prefix when a name contains the separator.
- Stores of names that contain `--` get another name, so their existing data is no longer found. Either migrate these stores or state it in the release notes.
- Check the premium storages for the same kind of join.

An implementation with tests is in the closed pull request [#9616](https://github.com/pubkey/rxdb/pull/9616).

## Backup plugin: binary attachments and one folder per collection

Two defects in the backup plugin:
- Attachment data is converted to a string and written with the `utf-8` encoding, so every binary attachment (images, PDFs) in the backup is corrupted.
- The folder of a document is `<directory>/<documentId>` without the collection name. Two collections with a document of the same primary key overwrite each other's backup, and deleting the document in one collection removes the backup of the other.

Todo:
- Write attachment blobs as bytes.
- Store documents in `<directory>/<collectionName>/<documentId>/`.
- Existing backup directories have the old layout. Either migrate them or require an empty directory and state it in the release notes.

An implementation with tests is in the closed pull request [#9474](https://github.com/pubkey/rxdb/pull/9474).

## Encryption inside of key-compression stores encrypted fields in plain text

With the wrapper order `wrappedKeyCompressionStorage({ storage: wrappedKeyEncryptionCryptoJsStorage({ storage }) })`, which is the order shown in the RxStorage docs, and `keyCompression: true` in the schema, the fields listed in `encrypted` are stored in plain text. The key-compression plugin compresses the keys of the document but passes the `encrypted` paths of the schema on uncompressed, so the encryption storage does not find the fields. A nested encrypted path makes `addCollections()` throw a `TypeError`.

Todo:
- The key-compression plugin must also compress the `encrypted` paths of the schema that it passes down.
- Documents that released versions stored in plain text must stay readable and get encrypted on their next write. The encryption plugins need a tolerant read for values that are not cipher text.
- The premium Web Crypto encryption plugin gets the compressed paths then and needs the same tolerant read. This is the breaking part.
- Until this is done, the docs should tell users to wrap the key-compression inside of the encryption, or not to combine both.

An implementation with tests is in the closed pull request [#9530](https://github.com/pubkey/rxdb/pull/9530).

## dev-mode: reject indexed number fields whose range is too wide for exact index strings

The index string of a number field is built from its `minimum`, `maximum`, and `multipleOf`. When the range `maximum - minimum` is larger than `Number.MAX_SAFE_INTEGER` (with a minimum other than `0`), or the span is `1e21` or more, the index string loses precision. Different values share an index string and queries return wrong documents.

Todo:
- Throw a schema error in dev-mode at `addCollections()` for such a field. Existing schemas with such a field then no longer start in dev-mode, which is why it must be done in a major release.

An implementation with tests (error `SC44`) is in the closed pull request [#9618](https://github.com/pubkey/rxdb/pull/9618).

## CRDT: the CRDT field must be encrypted when the collection has encrypted fields

The CRDT plugin stores every operation in the CRDT field of the document. When the collection has `encrypted` fields but the CRDT field is not listed in `encrypted`, the values of the encrypted fields are stored in plain text inside of the CRDT operations.

Todo:
- Either treat the CRDT field as encrypted automatically when the schema has encrypted fields, or throw a schema error in dev-mode at `addCollections()` when the CRDT field is not listed in `encrypted`.
- Both need a new schema version with a migration for existing collections, which is why it must be done in a major release.

An implementation of the dev-mode error with tests (error `CRDT5`) is in the closed pull request [#9601](https://github.com/pubkey/rxdb/pull/9601).

## Incremental writes: reject with `VD2` instead of `COL20` on a schema validation error

With a schema validator, data that does not match the schema rejects with `VD2` on `insert()`, `upsert()`, `patch()`, `modify()`, and `update()`. The same write through `incrementalPatch()`, `incrementalModify()`, `incrementalUpdate()`, and `incrementalUpsert()` on an existing document rejects with `COL20`, because the incremental write queue maps every storage error to that code.

Todo:
- Use one shared mapping from a storage write error to an RxError for the direct write path and the incremental write queue.
- Breaking: the error code changes from `COL20` to `VD2` and the error parameters change, also for attachment writes and incremental writes of local documents.

An implementation with tests is in the closed pull request [#9708](https://github.com/pubkey/rxdb/pull/9708).

## RxStorage: memory and localStorage must report a slow count

The memory and localStorage storages report `mode: 'fast'` for a `count()` whose selector is not satisfied by the index, so `collection.count()` does not throw `QU14` in production like it does on the Dexie.js storage and in dev-mode.

Todo:
- Report `mode: 'slow'` with the same condition that the Dexie.js storage uses.
- Decide whether every storage has to report `slow` here. The SQLite trial, MongoDB, FoundationDB, and DenoKV storages return `fast` in every case.
- Breaking: such a `count()` throws `QU14` in production on these storages unless `allowSlowCount: true` is set.

An implementation with tests is in the closed pull request [#9668](https://github.com/pubkey/rxdb/pull/9668).

## Remote websocket storage: reject requests when the connection to the server is lost

When the connection to the server is lost, the client of the remote websocket storage lets pending requests hang forever. After the automatic reconnect every call rejects with `First call must be a create call`, because the server does not know the old connections any more.

Todo:
- Answer all unanswered and all later requests with an RxError and let `close` requests succeed, so that `database.close()` resolves.
- Breaking: the client no longer reconnects by itself. To continue, the database has to be closed and created again with a new storage.

An implementation with tests is in the closed pull request [#9667](https://github.com/pubkey/rxdb/pull/9667).

## Cleanup must not purge tombstones while a replication is paused

With `awaitReplicationsInSync: true`, `awaitInSync()` resolves on a paused replication. The cleanup then purges deleted documents and the deletion is never pushed to the server after `start()`.

Todo:
- Let the cleanup wait until the paused replication is started again or canceled, or the collection is closed. The cleanup of RxState has the same pattern.
- Breaking: `collection.cleanup()` and the automatic cleanup wait while a replication of the collection is paused.

An implementation with tests is in the closed pull request [#9637](https://github.com/pubkey/rxdb/pull/9637).

## Replication must wait for a pending schema migration

With `autoMigrate: false`, a replication that is started before the schema migration has finished replicates into the collection that is not migrated yet. The migration then drops the local changes that are not pushed and deleted documents come back.

Todo:
- Let the start of the replication wait until the migration of the collection is done, with a real signal from the collection (for example a promise `awaitMigration()`).
- Breaking: `awaitInitialReplication()` and `awaitInSync()` stay pending until the migration is done. Code that awaits one of them before it calls `migratePromise()` waits forever.

An implementation with tests is in the closed pull request [#9633](https://github.com/pubkey/rxdb/pull/9633).

## Attachments: `getAttachmentData()` must reject on an outdated digest on all storages

`getAttachmentData()` of the Dexie.js and localStorage storages ignores the `digest` parameter, so `getData()` on an RxAttachment object of an attachment that was replaced returns the new data. The memory storage throws a plain `Error`.

Todo:
- Reject with one RxError on all storages when the digest no longer matches the stored attachment.
- Breaking: `getData()` and `getStringData()` on an outdated RxAttachment object reject on Dexie.js and localStorage, where they returned the new data.

An implementation with tests is in the closed pull request [#9614](https://github.com/pubkey/rxdb/pull/9614).

## Attachments-compression: replicated documents must have the plain digest and length

With `attachments.compression`, a pulled document is stored in the replication state with the internal `c-` digest and the compressed length of its attachments. A backend that compares the `assumedMasterState` answers each later push with a conflict and the local change is dropped.

Todo:
- Give newly written compressed attachments the plain digest and the `length` of the uncompressed data on the RxAttachment and in replicated documents.
- Breaking: newly written compressed attachments get another digest prefix that released versions cannot read, and `RxAttachment.length` is the uncompressed size.

An implementation with tests is in the closed pull request [#9605](https://github.com/pubkey/rxdb/pull/9605).

## `RxQuery.exec()` on a closed or removed collection must reject with `COL21`

`exec()` on a query of a closed or removed collection rejects with a plain `ensureNotFalsy()` error, or resolves with the old cached result when the query was executed before.

Todo:
- Reject with `COL21`.
- Breaking: an `exec()` that resolved with the cached result of a closed collection rejects.

An implementation with tests is in the closed pull request [#9583](https://github.com/pubkey/rxdb/pull/9583).

## Incremental writes on a deleted document must reject like the non-incremental methods

`incrementalModify()`, `incrementalPatch()`, `incrementalUpdate()`, and `incrementalRemove()` write to a document that is already deleted and emit additional `DELETE` events. `modify()`, `patch()`, and `remove()` reject with `DOC11` and `DOC13`. Attachment writes and incremental writes of a deleted local document have the same problem.

Todo:
- Put one check into the `IncrementalWriteQueue`: when the state that a modifier runs on is deleted and the modifier keeps it deleted, reject that write with `DOC11`. `incrementalUpsert()`, `bulkUpsert()`, and `upsertLocal()` must still be able to insert a deleted document again.
- Breaking: these calls reject on a deleted document.
- The attachment case has its own pull request [#9686](https://github.com/pubkey/rxdb/pull/9686), which is covered by this one.

An implementation with tests is in the closed pull request [#9558](https://github.com/pubkey/rxdb/pull/9558).

## Wrong range query results for string bounds with astral characters or more code units than `maxLength`

Range queries on indexed string fields return wrong documents on the storages with custom index strings (memory, localStorage, and others) when the queried value contains astral characters like emojis or is longer than the `maxLength` of the field.

Todo:
- Fix the bounds in the query planner. The stored index strings do not have to change.
- Breaking: `count()` with such a bound becomes a slow count and throws `QU14` without `allowSlowCount: true`.

An implementation with tests is in the closed pull request [#9554](https://github.com/pubkey/rxdb/pull/9554).

## Queries on optional index fields must not return documents without the field

Queries and `count()` on an optional index field return documents that do not have the field, for example with `{ priority: 0 }`, `{ priority: { $lt: 5 } }`, or `{ dueAt: '' }`, on storages that use the custom index strings (memory, localStorage).

Todo:
- The query planner must not treat the selector as satisfied by the index when the index range can contain documents without the field. The stored index strings do not have to change.
- Breaking: `count()` with such a selector becomes a slow count and throws `QU14` without `allowSlowCount: true`. Before, it returned a count that was too high.

An implementation with tests is in the closed pull request [#9531](https://github.com/pubkey/rxdb/pull/9531).

The sort order on an optional index field is also not the same on every code path. The storage sorts by the index string, where a missing number is `0` and a missing string is `''`. Event-reduce and the primary key fast path of `queryCollection()` sort with the mingo comparator, which puts a missing value first, as MongoDB does. With `indexes: ['priority']` and the documents `{ id: 'todo1', priority: -5 }`, `{ id: 'todo2', priority: 5 }` and `{ id: 'todo3' }`, the query `find({ sort: [{ priority: 'asc' }] })` returns:
- `todo1, todo3, todo2` from `exec()`.
- `todo3, todo1, todo2` from `.$` after `todo3` was inserted while the query was subscribed.
- `todo3, todo1, todo2` from `exec()` with the selector `{ id: { $in: ['todo1', 'todo2', 'todo3'] } }`.

With a `limit`, the returned set of documents differs too. Dexie is not affected because it does not allow optional index fields (`DXE1`).

Todo:
- Sort a missing value first on every path. This changes the stored index strings or the query planner ranges on persistent storages, so it needs a migration of the indexes.

## `preSave` hook must get the RxDocument as second parameter

The `preSave` hook gets the plain previous document data as second parameter and not the RxDocument instance as typed and documented, so `rxDocument.toJSON()` or `rxDocument.get()` inside the hook throws a `TypeError`.

Todo:
- Decide whether the runtime follows the type (pass the RxDocument) or the type follows the runtime (plain data), and make `postSave` consistent between `patch()`/`modify()` and the incremental writes.
- Breaking: hooks that use the second parameter as plain data.

An implementation with tests is in the closed pull request [#9552](https://github.com/pubkey/rxdb/pull/9552).

## `importJSON()` must report documents that could not be written

`importJSON()` of the json-dump plugin resolves with the internal storage write response and ignores write errors like a document that fails the schema validation.

Todo:
- Reject when a document of the dump could not be written and resolve with `void` as typed. Conflicts with existing documents are handled by the conflict mode parameter of `importJSON()` that was added in [#9716](https://github.com/pubkey/rxdb/pull/9716), so check what is left to do.
- Breaking: an import that resolved before rejects.

An implementation with tests is in the closed pull request [#9551](https://github.com/pubkey/rxdb/pull/9551).

## Incremental writes must await `postSave` hooks

`incrementalPatch()`, `incrementalModify()`, `incrementalUpdate()`, `incrementalUpsert()`, and `incrementalRemove()` do not wait for async `postSave` hooks. An error that is thrown in a `postSave` hook becomes an unhandled promise rejection and the write call resolves.

Todo:
- Await the `postSave` hooks in the incremental write queue and reject the write call when a hook throws, like the non-incremental methods.
- Breaking: these calls take as long as their `postSave` hooks and can reject.

An implementation with tests is in the closed pull request [#9520](https://github.com/pubkey/rxdb/pull/9520).

## GraphQL replication: schema and query builders must match with `ignoreInputKeys` and `ignoreOutputKeys`

`graphQLSchemaFromRxSchema()` and `pushQueryBuilderFromRxSchema()` do not match when `ignoreInputKeys` or `ignoreOutputKeys` are set.

Todo:
- Build the `PullBulk` documents type from the output schema and do not select the `ignoreOutputKeys` fields in the push mutation.
- Breaking: the generated schema and query change for users of these options, so the server schema has to be generated again.

An implementation with tests is in the closed pull request [#9535](https://github.com/pubkey/rxdb/pull/9535).

## GraphQL replication: `pullStreamBuilderFromRxSchema()` must create a valid query without `headerFields`

Without `headerFields`, `pullStreamBuilderFromRxSchema()` creates a subscription query with a `$headers` variable of a type that is not defined, so the query is invalid against the schema of `graphQLSchemaFromRxSchema()`.

Todo:
- Do not declare `$headers` and do not pass the `headers` argument when no `headerFields` are set.
- Breaking: the generated query string changes.

An implementation with tests is in the closed pull request [#9533](https://github.com/pubkey/rxdb/pull/9533).

## Throw `DB1` when a database with a password is opened without a password

The password check compares the stored password hash only when the new instance has a password. A database that was created with a password can be opened again without one and no `DB1` is thrown.

Todo:
- Run the comparison in both directions. The stored format does not have to change and `removeRxDatabase()` without a password must still work.
- Breaking: code that opens such a database without the password throws.

An implementation with tests is in the closed pull request [#9483](https://github.com/pubkey/rxdb/pull/9483).

## `migrateStorage()` must not delete documents that could not be written to the new storage

`migrateStorage()` does not look at the write errors of the new storage. Every document of a batch is marked as deleted in the old storage and purged. Documents that the new storage rejected, for example with a 422 from a schema validation wrapper, exist nowhere afterwards.

Todo:
- Keep documents with a write error other than 409 in the old storage, migrate the rest of the batch, and reject with an RxError. A 409 still counts as already migrated, so that an interrupted run can resume.
- Breaking: a `migrateStorage()` call that resolved before can reject.

An implementation with tests is in the closed pull request [#9473](https://github.com/pubkey/rxdb/pull/9473).

## Wrong query results for bounds that the custom index string cannot represent exactly

On storages that use the custom index strings (memory, localStorage), the query planner marks a selector as satisfied by the index although the bound string is lossy, so the storage skips the query matcher. For example `{ priority: { $gte: 5.5 } }` on an indexed integer field returns the document with `5`.

Todo:
- Do not mark the selector as satisfied by the index when the bound cannot be represented exactly, so that the query matcher runs.
- Breaking: a `count()` with such a bound becomes a slow count and throws `QU14` without `allowSlowCount: true`. Before, it returned a wrong count.

An implementation with tests is in the closed pull request [#9469](https://github.com/pubkey/rxdb/pull/9469).

## An empty operator object on an indexed field must not return all documents

A query like `{ selector: { field: {} } }` returns all documents when `field` is indexed or the primary key and no documents when it is not indexed. The query planner treats an operator object without operators as fully answered by the index.

Todo:
- Do not mark such a selector as satisfied by the index, so that the query matcher decides and the result is the same with and without an index.
- Breaking: code that builds the operator object conditionally and relies on an empty object meaning "no filter" on an indexed field gets no documents.

An implementation with tests is in the closed pull request [#9617](https://github.com/pubkey/rxdb/pull/9617).

## `upsert()`, `bulkUpsert()`, and `insertIfNotExists()` must not run the `preInsert` hooks for existing documents

`bulkUpsert()` always tries an insert first, and the insert runs the `preInsert` hooks before the storage says whether the row is new. So `upsert()`, `bulkUpsert()`, and `insertIfNotExists()` run the `preInsert` hooks for a document that already exists. A hook that throws to stop inserts blocks the update of an existing document. `incrementalUpsert()` does not run them.

Todo:
- Run the insert hooks only for the documents that are inserted.
- Breaking: collections whose `preInsert` hooks have side effects or throw no longer get them on an upsert of an existing document.

An implementation with tests is in the closed pull request [#9707](https://github.com/pubkey/rxdb/pull/9707).

## `incrementalUpsert()` after remove and cleanup must not write on top of the cached deleted document

`incrementalUpsert()` has a shortcut that takes the document from the document cache, also when it is deleted. After `cleanup()` the storage no longer has that tombstone, so the write uses a previous state that the storage does not know. The storages insert the document then, but it gets a wrong revision height and runs the `preSave` and `postSave` hooks.

Todo:
- Use the shortcut only when the cached document is not deleted. Otherwise run the same path as after a restart, like `upsert()` does.
- Breaking: `incrementalUpsert()` on a removed document that is still in the cache runs the `preInsert` and `postInsert` hooks, where it ran `preSave` and `postSave` before.

An implementation with tests is in the closed pull request [#9638](https://github.com/pubkey/rxdb/pull/9638).

## Deleted documents must not keep attachment stubs

Deleted documents keep their `_attachments` stubs although the storage removes the attachment data on delete. One deleted document that had an attachment makes a schema migration fail with `DM4` on every start, and it also breaks the replication push and a re-insert of the document.

Todo:
- Store deleted documents with an empty `_attachments` object.
- Breaking: a deleted document no longer exposes attachment stubs.

An implementation with tests is in the closed pull request [#9471](https://github.com/pubkey/rxdb/pull/9471).

## No `DELETE` event for a write on an already deleted document

A write that replaces a deleted document with another deleted state, like a replication pull of a changed tombstone, emits a second `DELETE` event on `collection.$` and `remove$` and makes EventReduce drop a document from the results of queries with `skip`.

Todo:
- Do not emit a `DELETE` event on `collection.$`, `database.$`, and `remove$` for a write from a deleted state to another deleted state. `eventBulks$` and the `changeStream()` of the storage stay unchanged.
- Breaking: code that counts on these events.

An implementation with tests is in the closed pull request [#9586](https://github.com/pubkey/rxdb/pull/9586).

## `remove()` must run all `onRemove` handlers and remove the data when one handler throws

`collection.remove()` and `database.remove()` skip the remaining `onRemove` handlers and leave the stored data in place when one `onRemove` handler throws.

Todo:
- Run all handlers, remove the data, and then reject with the first handler error.
- Breaking: the data is removed where it stayed before.

An implementation with tests is in the closed pull request [#9590](https://github.com/pubkey/rxdb/pull/9590).

The same pattern for `close()` and for a remove that comes from another instance is in the closed pull request [#9578](https://github.com/pubkey/rxdb/pull/9578).

## Observables of a closed collection must complete

The observables of a closed or removed RxCollection (`$`, `insert$`, `update$`, `remove$`, `eventBulks$`, `checkpoint$`) do not complete, and they emit the change events of a collection with the same name that is added again with `addCollections()`. Documents of the closed collection also get the data of the new collection from `getLatest()`.

Todo:
- Complete the observables of a collection on `close()` and `remove()`, the same as the streams of RxDatabase do on `close()`. `RxQuery.$` already completes since [#9658](https://github.com/pubkey/rxdb/pull/9658).
- Breaking: subscribers get `complete`.

An implementation with tests is in the closed pull request [#9564](https://github.com/pubkey/rxdb/pull/9564).

## The first value of a later `RxQuery.$` subscriber must be the current result

`query.$` replays the last result object to every later subscriber. When a write is awaited and a second subscriber then subscribes, the shared update of the query can still be running or throttled, so the first value of that subscriber is the result from before the write.

Todo:
- Let each subscriber run the same check as `exec()` once on subscribe. Emit synchronously only when the cached result is current.
- Breaking: the timing of the first value changes. A later subscriber can get its first value asynchronously, and a query that only ran `exec()` gives its first subscriber the value synchronously.

An implementation with tests is in the closed pull request [#9702](https://github.com/pubkey/rxdb/pull/9702).

## CouchDB replication: a push must not overwrite a deletion on the server

The CouchDB replication push creates a document again that was deleted on the CouchDB server and does not handle the deletion as a conflict. It also writes a broken conflict state when the document gets deleted on the server during the push.

Todo:
- Handle a local write to a document that is deleted on the server as a conflict.
- Breaking: with the default conflict handler the local document gets deleted, where it was created again on the server before.

An implementation with tests is in the closed pull request [#9576](https://github.com/pubkey/rxdb/pull/9576).

## CouchDB replication: long polling when `live` is not set

The CouchDB replication does not start the long polling of the changes feed when the `live` option is not set, although `live` defaults to `true`.

Todo:
- Run the long polling when `live` is omitted.
- Breaking: replications that omit `live` start to send `_changes?feed=longpoll` requests.

An implementation with tests is in the closed pull request [#9542](https://github.com/pubkey/rxdb/pull/9542). Its other part, to stop the long polling on `pause()` and to run one loop per replication state, is done in [#9842](https://github.com/pubkey/rxdb/pull/9842).

## Replication: retry with `retryTime: 0` and a growing default retry time

A replication with `retryTime: 0` stops retrying after the first failed pull or push handler call, so `awaitInitialReplication()` and `awaitInSync()` never resolve. The default retry time is a constant 5 seconds.

Todo:
- Retry also with `retryTime: 0`. Without a `retryTime`, start at 200 ms and grow by the factor 1.3 on each consecutive failure up to 5 seconds, like the reconnect of the websocket replication. An explicit `retryTime` stays constant.
- Decide whether the GraphQL, CouchDB, Firestore, MongoDB, Supabase, NATS, Appwrite, Google Drive, and OneDrive plugins, which set their own default of 5 seconds, use the growing default too.
- Breaking: a backend that is down gets more requests in the first 20 seconds, and `replicationState.retryTime` is `undefined` when the option is not set.

An implementation with tests is in the closed pull request [#9527](https://github.com/pubkey/rxdb/pull/9527).

## Replication must not drop a pulled master state while the push of the same document is running

The downstream skips a pulled document whose fork state differs from the assumed master state and still stores the checkpoint. When the push of that document is running and gets accepted, the newer master state is never pulled again and the client reports in-sync with an outdated document.

Todo:
- Let the skip branch wait for the upstream queue and read the fork state and the assumed master state again.
- Breaking: the pull waits for the push of that document. With a push handler that fails forever, the pull stops at that document.

An implementation with tests is in the closed pull request [#9625](https://github.com/pubkey/rxdb/pull/9625).

## Replication: the marker of a resolved conflict must use the stored revision

The upstream stores the revision of the resolved document as `isResolvedConflict` marker before the write. With `replicateRxCollection()` the storage wrapper of the collection replaces `_rev` on that write, so the marker never matches and a resolved push conflict is not pushed again. When the master changed again in between, the client stays on the outdated master state.

Todo:
- Use the `_rev` that was stored as marker.
- Breaking: after every resolved push conflict the resolved document is pushed once more, which is one more push handler call and `sent$` emission per conflict.

An implementation with tests is in the closed pull request [#9623](https://github.com/pubkey/rxdb/pull/9623).

## Replication: a push conflict with an equal master state must not rewrite the fork document

When a push is answered with a conflict although the master already has the pushed state, the upstream writes the same content to the fork again with a new revision. With three instances that replicate with each other, like in the WebRTC replication, that revision change makes one instance answer a correct push with a conflict, and the states are pushed around without end.

Todo:
- For such a conflict, only store the master state in the replication meta data.
- Breaking: `conflict$` emits the existing fork document as `output` and `resolve()` of the conflict handler is not called for a conflict with equal states.

An implementation with tests is in the closed pull request [#9677](https://github.com/pubkey/rxdb/pull/9677).

## GraphQL replication must reopen the pull stream after the websocket client gave up

When the `graphql-ws` client has used up its connection retries or the socket is closed with a fatal close code, the plugin puts the error on the pull stream. An errored stream is not observed any more, so the live pull never continues when the server comes back.

Todo:
- Emit the error on `error$` as an RxError (`RC_STREAM`), wait `retryTime`, open the stream again, and send a `RESYNC`.
- Breaking: `error$` gets one `RC_STREAM` RxError per failed cycle, where it got one plain close or error event before.

An implementation with tests is in the closed pull request [#9676](https://github.com/pubkey/rxdb/pull/9676).

The closed pull request [#9621](https://github.com/pubkey/rxdb/pull/9621) makes the same change of `error$` (an `RC_STREAM` RxError and not the plain error) in the replication plugin.

## CRDT: a schema migration must not keep the old CRDT operations

A schema migration runs the migration strategies on the document data but keeps the stored CRDT operations of the old schema. The migrated document then no longer equals the replay of its operations. In dev-mode the next write throws `SNH`, and without dev-mode a merge rebuilds the state from before the migration.

Todo:
- Replace the operations of a document that the migration changed by one operation that sets the migrated state.
- Breaking: the operation history of such a document is dropped.

An implementation with tests is in the closed pull request [#9688](https://github.com/pubkey/rxdb/pull/9688).

## CRDT: changes of `preInsert` and `preSave` hooks must be part of the CRDT operations

The CRDT operation of a write is built before the `preInsert` and `preSave` hooks run. A change that a hook makes is stored in the document but not in the operations. In dev-mode the next write throws `SNH`, and without dev-mode the change of the hook is reverted on the next merge.

Todo:
- Create the operation after the hooks have run, or append one more operation with the changes of the hooks, for all write paths.
- Breaking: a write whose hook changes data stores one more operation. A `preSave` hook that sets a timestamp on every write doubles the number of stored operations.

An implementation with tests is in the closed pull request [#9689](https://github.com/pubkey/rxdb/pull/9689).

## CRDT: the conflict handler must handle attachments

The conflict handler of the CRDT plugin compares two document states only by the hash of their operations. A change of an attachment adds no operation, so the states count as equal, the attachment is never pushed, and the next pull replaces the document by the master state without the attachment.

Todo:
- Compare the attachments too and merge them per attachment id against the assumed master state.
- Breaking: attachment changes on CRDT collections are replicated, and the handler can throw a new error when it cannot keep an attachment of the master.

An implementation with tests is in the closed pull request [#9690](https://github.com/pubkey/rxdb/pull/9690).

## Storage wrappers must not transform inline attachment data twice

`upsert()`, `bulkUpsert()`, a conflict retry, and the re-insert of a deleted document write the same write row a second time. With the attachments-compression or the encryption storage the attachment data is then compressed or encrypted twice, so `getData()` returns compressed bytes or cipher text. The attachments-compression wrapper replaces `data` and `digest` on the attachment objects of its caller, and `wrapRxStorageInstance()` returns the already transformed row as `writeRow` of a write error.

Todo:
- Let the compression wrapper work on copies, and let `wrapRxStorageInstance()` return the row of the caller in write errors and set the stored `digest` and `length` on the attachments of the caller after the write.
- Breaking: `attachmentWriteDataToNormalData()` then has to use the `length` of the write data, so the encryption storage stores the plain length and not the cipher text length for new writes.
- Attachments that released versions stored compressed twice cannot be told apart from valid data and have to be written again.
- The re-insert case has its own pull request [#9472](https://github.com/pubkey/rxdb/pull/9472), which is covered by this one.

An implementation with tests is in the closed pull request [#9561](https://github.com/pubkey/rxdb/pull/9561).

Related closed pull requests that contain parts of this change: [#9603](https://github.com/pubkey/rxdb/pull/9603) (the digest that a wrapped storage changed is set on the write rows of the caller, so that the encryption and the attachments-compression storage work in both wrapping orders) and [#9556](https://github.com/pubkey/rxdb/pull/9556) (the `length` of the write data is used for the stored attachment).

## RxState: writes of two devices must not get the same operations document id

An RxState stores each write as an operations document with a counter as id (`00000000000000`, `00000000000001`, ...). Instances that share one storage get a conflict error on the same id and retry with the next one. Two devices that replicate `myState.collection` do not share a storage, so when both write before they sync, both create a document with the same id. The replication handles that as a conflict, the default conflict handler keeps the master state, and the fork document is overwritten.

- With `await stateA.set('a', () => 1)` on one device and `await stateB.set('b', () => 2)` on the other one, both states are `{ b: 2 }` after the sync. The write of one device is dropped.
- When one device runs the cleanup while the other one wrote without a connection, and the device that ran the cleanup is the fork side of the replication, the merged document of the cleanup loses the conflict, but the deletions of the older operations documents are replicated. Both devices then only have the one write of the other device and the whole earlier state is lost. When the device that ran the cleanup is the master, its merged document wins and only the write of the other device is dropped.

The in-memory state is built again from the storage after such a replicated change, so `get()` and the observables show the stored state. The writes are still lost.

Todo:
- Give the operations documents ids that are unique per device, for example the counter plus the instance id, so that two devices never write the same document. The order of the operations, `nextRxStateId()`, the `_lastMergedId` comparisons, and the cleanup have to work with these ids.
- Alternative: a conflict handler for the collection of the RxState that keeps the operations of both sides in the resolved document. It has to define the order of a full-state operation (`k: ''`, written by the cleanup and by `set('')`) against the operations of the other side, otherwise the document of the cleanup still drops the other write.
- The cleanup must not delete operations documents before its merged document is accepted by the other side.
- Breaking: the stored format of the operations documents changes, so existing states have to be migrated. With the conflict handler, apps that replicate a state today get another result for a conflict.

There is no implementation yet. The pull request that rebuilds the in-memory state and has tests for both scenarios is [#9816](https://github.com/pubkey/rxdb/pull/9816).

## Database `exportJSON()` must not contain the internal RxState collection

`RxDatabase.exportJSON()` contains the internal `rx-state-*` collection of an RxState. `importJSON()` of that dump into a database without the state throws `JD1`.

Todo:
- Leave the collection of an RxState out of the database dump. The state can be exported with `myState.collection.exportJSON()`.
- On import, skip an `rx-state-*` entry of older dumps when that collection does not exist.
- Breaking: the content of the dump changes. Code that restored a state through the database dump has to export the state on its own.

An implementation with tests is in the closed pull request [#9602](https://github.com/pubkey/rxdb/pull/9602).

## `insertIfNotExists()` must throw an RxError and not the raw storage write error

`insertIfNotExists()` rejects with the plain storage write error object when the write fails for another reason than a conflict, for example on a schema validation error. `insert()` throws an RxError like `VD2` in the same case.

Todo:
- Throw the same RxError as `insert()`. The original storage write error is in `err.parameters.writeError`.
- Breaking: code that reads the plain error object of the rejection.

An implementation with tests is in the closed pull request [#9517](https://github.com/pubkey/rxdb/pull/9517).

## validate-z-schema must validate with draft-07

The `validate-z-schema` plugin creates the z-schema instance without a `version`, and z-schema then uses draft 2020-12. There an array as `items` (tuple) is not valid, so every document of such a schema is rejected. RxDB schemas use the draft-07 forms, like the ajv validator.

Todo:
- Set `version: 'draft-07'`.
- Breaking: a schema that relies on keywords that only exist in draft 2020-12 (`prefixItems`, `dependentRequired`, `unevaluatedProperties`, `$defs`) gets draft-07 semantics.

An implementation with tests is in the closed pull request [#9645](https://github.com/pubkey/rxdb/pull/9645).

## validate-ajv must compile valid schemas with union types, `example`, `allOf`, and tuple items

The ajv plugin creates ajv with `strict: true`. Schemas that are valid for RxDB then fail on every write with a plain ajv `strict mode` error: union types like `['string', 'number']`, the `example` keyword, tuple `items`, or a keyword without a `type` inside of `allOf`.

Todo:
- Turn off `strictTypes` and `strictTuples` and register `example` as keyword. Unknown keywords and formats stay rejected.
- Throw an RxError (`VD4`) when ajv cannot compile a schema, for example because of a `format` that was not registered. The warm-up of the validator in an idle callback must not throw an uncaught error in browsers.
- Breaking: the error for a schema that cannot be compiled changes from the plain ajv error to `VD4`.

An implementation with tests is in the closed pull request [#9648](https://github.com/pubkey/rxdb/pull/9648).

## Leader election: release the leadership only after the closing database has closed its collections

The leader-election plugin releases the leadership in the `preCloseRxDatabase` hook, the first step of `close()`. Another instance becomes leader and starts its pipeline handler while the handler of the closing leader is still running.

Todo:
- Release the leadership after `close()` has finished, which includes the pipelines and replications of the collections.
- Breaking: the next leader is elected later, by the duration of the close.

An implementation with tests is in the closed pull request [#9626](https://github.com/pubkey/rxdb/pull/9626).

## CRDT: a nested path as `crdt.field`

A schema with a nested path as `crdt.field`, like `meta.crdts`, passes `addCollections()`. With dev-mode the first `insert()` then ends in `RangeError: Maximum call stack size exceeded`. Without dev-mode `insert()` and `updateCRDT()` work, but `insertCRDT()` stores a document whose `toJSON()` throws `Converting circular structure to JSON`.

Todo:
- Decide: either support a nested `crdt.field` in the CRDT plugin, or reject it in the schema check of dev-mode (`CRDT6`).
- Breaking: rejecting it stops schemas that start today.

An implementation with tests is in the closed pull request [#9685](https://github.com/pubkey/rxdb/pull/9685).

## A write that waits in an async pre-hook must not reach the storage after close or remove

A write that is waiting in an async `preInsert`, `preSave`, or `preRemove` hook while the collection or database gets closed or removed is still sent to the storage afterwards. On the localStorage storage the document survives `remove()`, on other storages the write rejects with a raw storage error.

Todo:
- Check after the hooks whether the collection is closed and reject the write with `COL21`.
- Breaking: a write that is not awaited and is followed by `close()` in the same tick rejects with `COL21`, also when the hook is synchronous.

An implementation with tests is in the closed pull request [#9655](https://github.com/pubkey/rxdb/pull/9655).

The same check for the write path of an existing document (`beforeDocumentUpdateWrite()`) is in the closed pull request [#9673](https://github.com/pubkey/rxdb/pull/9673).

## `addCollections()` must wait for a pending `remove()` or `close()` of the same collection name

`collection.close()` removes the name from `database.collections` before `remove()` has deleted the storages. An `addCollections()` call in that window creates a new collection, and the running `remove()` then removes its data, so later writes throw `COL21` and documents are lost.

Todo:
- Let `close()` and `remove()` register their promise by collection name and let `addCollections()` wait for it.
- Breaking: `addCollections()` in the same tick as a `remove()` or `close()` that is not awaited resolves after the pending call, where it rejected with `DB3` before.

An implementation with tests is in the closed pull request [#9651](https://github.com/pubkey/rxdb/pull/9651).

## Remove the deprecated type `RxStorageWriteErrorAttachment`

A `bulkWrite()` with a new attachment that has no data rejects the whole write with the error `AT5` since [#9470](https://github.com/pubkey/rxdb/pull/9470). No storage returns a write error with the status `510` any longer, the type `RxStorageWriteErrorAttachment` is only kept so that the change was not breaking.

Todo:
- Remove `RxStorageWriteErrorAttachment` from `src/types/rx-error.d.ts`, from the `RxStorageWriteError` union, and the `510` from `RxStorageWriteErrorBase.status`.
- Breaking: TypeScript code that imports the type or narrows a write error on `status === 510` no longer compiles.

## Remote storages must use the default mode `storage` when `mode` is left out

`RxStorageRemoteSettings.mode` is documented as `[default='storage']`, which is one message channel per `getRxStorage...()` call. `getRxStorageRemoteWebsocket()` and `getRxStorageIpcRenderer()` pass `mode: undefined` on to `getRxStorageRemote()` when the setting is left out, and that overwrites the default. The storage then runs without a mode, so all storages with the same websocket url, or the same Electron key, share one message channel.

Todo:
- Use `'storage'` in `getRxStorageRemote()` when `mode` is `undefined`.
- Check the premium worker and shared-worker storages. When they pass `mode` on the same way, they start one worker per `getRxStorage...()` call afterwards.
- Breaking: one message channel per `getRxStorage...()` call instead of one per url or key, which means more websocket connections.

An implementation with tests is in the pull request [#9837](https://github.com/pubkey/rxdb/pull/9837) (first commit).

## RxServer: the REST `/set` route must replace documents instead of patching them

The REST endpoint of the [rxdb-server](https://github.com/pubkey/rxdb-server) writes existing documents in `/set` with `doc.patch()` (`src/plugins/server/endpoint-rest.ts`). Fields that the client leaves out keep their stored value, so a client cannot remove an optional field through `/set`, and `/set` behaves differently than its name and than `RxRestClient.set()` suggest.

Todo:
- Before the major release, add a `/patch` route to the REST endpoint and `RxRestClient.patch()` with the current `/set` behavior, so that clients that send partial documents have a way to keep working. This is not breaking and can be done in a normal release. The `/patch` route needs the same checks as `/set`: the stored-document check (also for deleted documents), the `queryModifier` matcher on the merged document, the `changeValidator`, and the merge of `serverOnlyFields`.
- In the major, change `/set` to replace the whole document: write the client document as the new state and only keep the `serverOnlyFields` of the stored document (`mergeServerDocumentFields()`).
- Pass the full new document state to the `changeValidator` of `/set`, not only the fields the client sent.
- Update the REST paths in `docs-src/docs/rx-server.md`: `set` replaces documents, `patch` updates the given fields.
- Breaking: clients that send partial documents to `/set` delete the fields they leave out. They have to send full documents or switch to `/patch`.

## Update the Fulltext Search plugin from FlexSearch 0.7 to 0.8

The premium [Fulltext Search](https://rxdb.info/fulltext-search.html) plugin depends on `flexsearch` `0.7.43`. FlexSearch `0.8` fixes multi-word queries with `suggest: true`: for the documents `apple banana`, `apple` and `banana`, the query `apple banana` returns 1 document on `0.7.43` and all 3 on `0.8.212`. It also adds the `Encoder` class, so that `indexOptions` can carry a custom encoder with a stemmer and a stopword filter.

The update cannot be done in a normal release:

- `indexOptions` change. FlexSearch `0.8` has no `charset` option, and the language options (stemmer, filter, matcher) moved into the `Encoder`. TypeScript code that sets them no longer compiles.
- Search results change. The default encoding and the ranking differ between `0.7` and `0.8`, so the same query on the same data can return other documents.
- The persisted index of `0.7` cannot be imported into `0.8`. The exported keys changed from `reg`, `cfg`, `map`, `ctx` to chunked keys like `1.reg`, `1.map`, `1.ctx`, and the data layout is different.
- No way back. After `0.8` has written its index rows, an older version of the plugin cannot import them. Two browser tabs that run the old and the new version at the same time are not handled either.

Todo:
- Update `flexsearch` to `0.8` in RxDB Premium.
- `cleanup()` must await the promise that `index.export()` returns. The current code waits for the four keys of `0.7` and never resolves with `0.8`. Index rows that the export did not overwrite must be removed.
- When index rows with the `0.7` names are found, remove the `*_flexsearch` collection and the checkpoint of the pipeline, so that the index is built again from the source collection on the first start.
- Keep `fastupdate` enabled by default. `0.7` had it enabled, `0.8` has it disabled, and without it each update of an already indexed document scans the whole index (re-adding 8000 documents: 88 ms on `0.7.43`, 6107 ms on `0.8.212`, 99 ms on `0.8.212` with `fastupdate: true`). FlexSearch `0.8` cannot import into an index that has `fastupdate` enabled, so it must be disabled when a persisted index is imported.
- On initialization, sort the append rows by their write time and only add the latest state of each document to the index.
- Update `docs-src/docs/fulltext-search.md`: `charset` is replaced by `encoder` (for example `encoder: Charset.LatinAdvanced`), show how to pass an `Encoder` instance, and say that the same `indexOptions` must be passed on each start because they are not stored with the index.
- Changelog: tell users that the index is rebuilt once on the first start, which takes time on big collections, and that search results can differ.

An implementation with tests is in the pull request `#636` of the RxDB Premium repository.

## Only allow `'asc'` and `'desc'` as sort direction of the query builder

The query builder `sort()` accepts `1`, `-1`, `'ascending'` and `'descending'` as sort direction (`src/plugins/query-builder/mquery/nosql-query-builder.ts`) and converts them to `'asc'` and `'desc'`. But `RxQuery.sort()` is typed with `MangoQuerySortPart`, which only allows `'asc' | 'desc'`, so `myCollection.find().sort({ priority: -1 })` works at runtime but does not compile in TypeScript. Plain mango queries only know `'asc'` and `'desc'`.

Todo:
- Only allow `'asc'` and `'desc'` in the object form of the query builder `sort()`. Throw `MQ7` for `1`, `-1`, `'ascending'` and `'descending'` in the `push()` helper of `sort()`, and update the JSDoc of `sort()`. The string form (`'-priority name'`) and the internal `1`/`-1` format that `mQuerySortToRxDBSort()` converts stay.
- Update `docs-src/docs/query-builder.md`, which says that `sort()` takes `'asc'`, `'desc'`, `1` or `-1`.
- Breaking: query builder code that sorts with `1`, `-1`, `'ascending'` or `'descending'` has to use `'asc'` or `'desc'`.

## Fulltext Search: append documents collide when the primary key has a small maxLength

The premium [Fulltext Search](https://rxdb.info/fulltext-search.html) plugin stores the changes of each pipeline batch as an `append` document in the `*_flexsearch` collection. The `id` of that collection has a `maxLength` of `5 + maxLength of the source primary key`, and the `name` of an append document is the hash of the batch, cut to `maxLength - 7` characters. With a source primary key of `maxLength: 3`, the name has only 1 hex character, so there are only 16 possible names. A later batch with the same name upserts over an earlier append document, and those index changes are lost. The live index is still correct, but after a reopen (or a `cleanup()` that exports the index) `find()` no longer returns the overwritten documents. With 30 inserts into a collection with `maxLength: 3`, a reopen found only a part of the documents.

In the next major:
- Give the `id` and `name` of the `*_flexsearch` schema a fixed length that does not depend on the source primary key, for example `name` as a full hash, and bump the schema `version` or use a new collection name.
- Because the schema of the `*_flexsearch` collection changes, existing index collections must be removed and the index rebuilt from the source collection on the first start (same as for the FlexSearch `0.8` update above, so both can ship together).
- Add the test `should find all documents after reopen when the primary key has a small maxLength` to `test/flexsearch.test.ts` of RxDB Premium (30 inserts with `maxLength: 3`, reopen, expect all 30 ids).

## Decide on the sort order of strings with emojis

The storages do not sort all strings the same way. The SQLite and MongoDB storages compare strings by their UTF-8 bytes, which is Unicode code point order and the default of MongoDB. The memory, IndexedDB, Dexie, filesystem, memory-mapped and localStorage storages, `getSortComparator()` and mingo compare UTF-16 code units (the JavaScript `<` operator), and IndexedDB compares keys the same way. Both orders are equal for all characters below U+D800 (ASCII, umlauts, most CJK). They differ when one string has a character above U+FFFF (emojis, rare CJK, math letters) and the other has one in U+E000-U+FFFF (private use, fullwidth forms like `'Ａ'`, `'�'`) at the first differing position. For example `'Ａ'` sorts before `'😀'` on SQLite and MongoDB and after it on the other storages, so sorted queries with a `limit` and `$gt`/`$lt` queries return different documents depending on the storage.

Options:
1. **Keep the UTF-16 order and document it.** No breaking change and no performance cost. The SQLite and MongoDB storages stay different. MongoDB has no setting for UTF-16 order, and SQLite would need a custom collation in every driver.
2. **Use code point order everywhere (like MongoDB).**
    - mingo has to compare strings by code point (upstream pull request), and `getSortComparator()` has to drop its `<` fast path for strings.
    - The index strings of `getIndexableStringMonad()` and the query bounds have to map each code unit so that their UTF-16 order equals code point order: `0xE000-0xFFFF` to `0xD800-0xF7FF` and `0xD800-0xDFFF` to `0xF800-0xFFFF`. This keeps the length, so `maxLength` padding still works. `INDEX_MAX` (`'\uFFFF'`) is then no longer above all values and has to be replaced.
    - The Dexie storage uses native indexes on the raw fields, so it needs shadow fields with the mapped value for each indexed string field, and the key ranges must use the mapped bounds.
    - Breaking: all stored index strings change, so existing databases must rebuild their indexes (and Dexie documents need the shadow fields) on the first start.
    - Performance measured in Chromium with 10k strings: the code point comparator sorts about 1.3 to 1.4 times slower than `<` (about 2 ms more per 10k documents, while reading them from IndexedDB took 300 to 390 ms). Checking and mapping 10k index strings on write took 0.2 to 3.6 ms.
3. **Support a locale collation** (like MongoDB with `collation: { locale }`). This sorts umlauts and case like users expect, but it is a new feature, is much slower (`Intl.Collator`), and cannot be done with fixed index strings.

Todo:
- Make a decision on how strings with emojis are sorted.

## `awaitInSync()` must not resolve on a canceled replication by default

A canceled or removed replication is never in sync. But `RxReplicationState.awaitInSync()` without the `onCancel` parameter resolves with `true` when `cancel()` or `remove()` is called after the initial replication was done, for example while a push is retried and the document was never pushed. For now `onCancel` (`'resolve' | 'reject' | 'pending'`) lets you choose the behavior, and without it the old behavior stays so that existing apps keep working. See https://github.com/pubkey/rxdb/pull/10165

In the next major:
- Make `'pending'` the default of `onCancel` in `awaitInSync()`, the same default that `awaitInitialReplication()` has, and remove the code path without `onCancel` in `awaitInSync()`.
- Update the tests that await `awaitInSync()` of a canceled replication without passing `onCancel`, and the docs in `rx-replication-state.md`.
- Breaking: code that awaits `awaitInSync()` after `cancel()` or `remove()` then waits forever.

## Filesystem Node RxStorage: support multiple processes on one database folder

A database folder of the [Filesystem Node RxStorage](https://rxdb.info/rx-storage-filesystem-node.html) (premium) must only be used by one Node.js process at a time. The storage coordinates its writes with a lock (`web-locks`) and with in-memory index states that are synced over the global `BroadcastChannel`, and both only work inside a single JavaScript process. When multiple processes write to the same folder, their writes are not coordinated and the files can get corrupted. For now this is documented, see https://github.com/pubkey/rxdb/pull/10160

`broadcast-channel` does not help as a lock here: on Node.js it has no `navigator.locks` and uses the message-based leader election, which can elect two leaders for a short time.

Todo:
- Add a cross-process write lock per database folder, for example a `mkdir` based lock file like `proper-lockfile`. A review of `@bybrave/proper-lockfile2` 5.1.0 showed that it can hand out the lock twice for about one second when a process stalls during the stale reclaim, so the writes also need a generation marker that the writer checks.
- Let a process catch up from disk (index states and changes) when another process has written to the folder, and emit the change events across processes, for example with `broadcast-channel`.
- Add tests that write from multiple processes to the same folder.
- Update `rx-storage-filesystem-node.md` and `rx-server-scaling.md`, which now say that only one process may use a folder.
- Breaking: the files of a database folder get a lock file and a generation marker, which changes the folder layout.

## String index fields must not treat trailing spaces and control characters like the end of the string

`getIndexMeta()` in `src/custom-index.ts` pads string index values with `' '` up to `maxLength`, and the query bounds are padded the same way. So `'foo'` and `'foo '` get the same index string, and `'foo\t'` sorts before `'foo'` in the index while JavaScript, mingo and IndexedDB sort `'foo' < 'foo\t' < 'foo '`. Because `$eq`, `$gt`, `$lte` on one indexed string field are `selectorSatisfiedByIndex`, no query matcher corrects the result on the memory and localStorage storages. With the documents `'foo '`, `'foo'` and `'foo\t'`, `{ name: 'foo' }` returns two documents, `$gt: 'foo'` returns none and the ascending sort is wrong. Dexie returns the correct results. The closed pull request [#9469](https://github.com/pubkey/rxdb/pull/9469) already named the trailing space case.

Todo:
- Pad string index values and lower bounds with `'\x00'` instead of `' '`, or always run the query matcher on string index fields.
- With other padding, rebuild the stored index strings of the localStorage storage and of the premium storages that use `getIndexableStringMonad()` on the first start, similar to `rebuildCleanupIndexFromLegacyIndex()`.
- Test in `test/unit/rx-storage-query-correctness.test.ts` with the documents `'foo '`, `'foo'` and `'foo\t'` on an indexed `name` field: `$eq: 'foo'` returns `['b']`, `$gt: 'foo'` returns `['c', 'a']`, `$lte: 'foo'` returns `['b']`, sort by name returns `['b', 'c', 'a']`.
- Breaking: stored index strings change, or `count()` on string index fields becomes a slow count and throws `QU14` without `allowSlowCount`.

## `incrementalRemove()` must not run the `preSave` and `postSave` hooks

`incrementalRemove()` writes through the incremental write queue, which runs the `preSave` hooks in `beforeDocumentUpdateWrite()` and the `postSave` hooks after every write. So `incrementalRemove()` runs `preRemove`, `preSave`, `postSave`, `postRemove`, while `remove()` only runs `preRemove` and `postRemove`. The [middleware docs](https://rxdb.info/middleware.html) do not list removes under the save hooks. A `preSave` hook that throws to stop a save makes `incrementalRemove()` reject, while `remove()` of the same document works.

Todo:
- Skip the `preSave` and `postSave` hooks in `beforeDocumentUpdateWrite()` and in the `postWrite` of the incremental write queue in `src/rx-collection.ts` when the new document state is `_deleted`. Keep the `_meta` merge and the dev-mode `validateChange()`.
- Decide whether `incrementalModify()` that sets `_deleted: true` should run the remove hooks instead, because with the change above it runs no hooks at all.
- Test: `incrementalRemove()` runs the same hooks as `remove()` (`['preRemove', 'postRemove']`).
- Breaking: collections whose `preSave` or `postSave` hooks run side effects or throw no longer get them on `incrementalRemove()`.

## Web Crypto encryption: `AES-CTR` must not reuse the same counter block

The premium `encryption-web-crypto` plugin encrypts every value with `AES-CTR` under the same counter block. `getSettingsForAlgoritm()` in `src/plugins/encryption-web-crypto/helpers.ts` returns `counter: new Uint8Array(16)` (all zeros) for every encryption and stores no counter with the cipher text. With the same key and the same counter, every value is XORed with the same keystream. Anyone who can read the stored data can XOR two encrypted values and get the XOR of the two plain texts, and one known plain text reveals the keystream for all other values of the same length. `AES-GCM` and `AES-CBC` are not affected because they use a random `iv` per value. The example in `encryption.md` uses `algorithm: 'AES-CTR'`.

Todo:
- Use a random counter block per encryption for `AES-CTR` (for example 8 random nonce bytes and `length: 64`) and store it with the cipher text in the same way as the `iv` of `AES-GCM` and `AES-CBC`, in `encryptString()` and `encryptBuffer()`.
- Values without a stored counter (written by released versions) must still decrypt with the all-zero counter, and should get the new format on their next write.
- Change the example in `encryption.md` to `AES-GCM`, and say in the docs that `AES-GCM` is the recommended algorithm.
- Test: encrypting the same value twice with `AES-CTR` gives different cipher texts, and both decrypt to the value. A value written with the all-zero counter still decrypts.
- Breaking: the stored cipher text format of `AES-CTR` changes, so values written by the new version cannot be read by older versions, for example by an older app version on another device or another tab during an update.

## `DB8` must be thrown when the same database name is used with a different storage

`createRxDatabase()` only throws [`DB8`](https://rxdb.info/errors.html#DB8) when a RxDatabase with the same name and the same `storage.name` is open. `throwIfDatabaseNameUsed()` and the `closeDuplicates` map in `src/rx-database.ts` key by `storage.name + '|' + name`. Different storages can point to the same data, for example a storage wrapped with `wrappedValidateAjvStorage()` and the storage it wraps. Then two RxDatabase instances work on the same data without `ignoreDuplicate` and without knowing of each other. The closed pull request [#10213](https://github.com/pubkey/rxdb/pull/10213) has an implementation.

Todo:
- Key `USED_DATABASE_NAMES` and `DATABASE_UNCLOSED_INSTANCE_PROMISE_MAP` by the database name only, and update the `DB8` message and the `ignoreDuplicate` and `closeDuplicates` docs in `rx-database.md`.
- `closeDuplicates: true` then also closes an open RxDatabase with the same name on another storage.
- Decide what happens with the remote storage. The test `should not throw when the same database is created on remote and local` in `test/unit/rx-storage-remote.test.ts` opens the same name once over the remote storage and once locally on purpose. Either exempt the remote storage from `DB8` or change that test to expect `DB8`.
- Tests: `DB8` with the same name and a different storage, and `closeDuplicates` closes the database with the same name and a different storage.
- Breaking: apps that open the same database name on two storages at the same time get `DB8`.

## Replication must store its state in an internal document that every instance can read

A replication only runs in the leader when `waitForLeadership: true` (the default). Its checkpoints and its meta data are only stored in its own replication meta storage instance, which is only open in the leader. So other tabs, workers or processes cannot read the state of the replication. For example `awaitDocumentPushed()` never resolves in an instance that is not the leader, because it waits for the start of the replication, which only happens in the leader. The closed pull request [#10214](https://github.com/pubkey/rxdb/pull/10214) has a fix for `awaitDocumentPushed()` that opens the meta storage instance in the non-leader. It was not merged because it is too complex.

The migration plugin (`INTERNAL_CONTEXT_MIGRATION_STATUS`) and the pipeline plugin (`INTERNAL_CONTEXT_PIPELINE_CHECKPOINT`) already store their state in a document in `database.internalStore`, which every instance has open, and observe it with `observeSingle()`.

Todo:
- Let the replication write its checkpoints (at least the `up` checkpoint `{ id, lwt }`) and its state into a document in `database.internalStore` with a new context, keyed by the `replicationIdentifier`. Only write when the value changed, same as `setCheckpoint()`.
- Change `awaitDocumentPushed()` to observe that document. It resolves when the upstream has processed the given document state (`checkpoint.lwt > doc._meta.lwt`, or the same `lwt` and `checkpoint.id >= docId`), also when the push returned a conflict that is resolved later. Update its docs in `rx-replication-state.md`.
- Look for other places that can use the shared state to simplify usage and fix the behavior across tabs, for example `awaitInSync()`, `awaitInitialReplication()` and the `active$` and `error$` observables in a non-leader.
- Test: `awaitDocumentPushed()` in a non-leader resolves when the leader pushed the document (the test of #10214).
- Breaking: the replication writes into `internalStore`, and the meaning of `awaitDocumentPushed()` changes from "the state reached the server" to "the upstream processed the state".

## Remove the deprecated `getRxStorageSQLiteTrial()` and the `RxStorageSQLiteTrial` name

`getRxStorageSQLiteTrial()` of the SQLite RxStorage in `src/plugins/storage-sqlite/index.ts` is deprecated since 17.7.2 and returns the same storage as `getRxStorageSQLite()`. The storage has no limits anymore, so the name `Trial` is wrong. The premium package has the same deprecation: its `getRxStorageSQLite()` is deprecated in favor of `getRxStoragePremiumSQLite()` (rxdb-premium-dev#702).

Todo:
- Remove `getRxStorageSQLiteTrial()` from `src/plugins/storage-sqlite/index.ts` and rename the class `RxStorageSQLiteTrial`, the function `createSQLiteTrialStorageInstance` and the other `Trial` identifiers in `src/plugins/storage-sqlite/` to names without `Trial`.
- Rename the `sqlite-trial` storage name in `test/unit/config.ts`, the `test:node:sqlite-trial` script in `package.json`, the CI job `storage-sqlite-trial` and the label `plugins/storage-sqlite-trial` in `docs-src/src/components/error-messages.tsx`.
- Remove the note about the old name in `docs-src/docs/rx-storage-sqlite.md` and `docs-src/docs/storage-per-runtime.md`, and the test that checks that both functions return the same storage in `test/unit/rx-storage-sqlite.test.ts`.
- Remove the deprecated `getRxStorageSQLite()` wrapper from `rxdb-premium` (private repo `rxdb-premium-dev`, `src/plugins/storage-sqlite/index.ts`) in the same major.
- Breaking: code that imports `getRxStorageSQLiteTrial` from `rxdb/plugins/storage-sqlite` stops working, and so does code that imports `getRxStorageSQLite` from `rxdb-premium/plugins/storage-sqlite`.
