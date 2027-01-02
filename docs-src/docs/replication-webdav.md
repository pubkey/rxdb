---
title: WebDAV Sync - Replicate RxDB with Nextcloud or a WebDAV Folder
slug: replication-webdav.html
description: Sync a client-side RxDB database to a WebDAV folder on Nextcloud or Apache. Cross-device sync with realtime updates and attachments, without your own backend code.
image: /headers/replication-webdav.jpg
---

import {Steps} from '@site/src/components/steps';
import {BetaBlock} from '@site/src/components/beta-block';
import {Faq, FaqItem} from '@site/src/components/faq';

# Replication with WebDAV

With the `replication-webdav` plugin you can replicate a client-side [RxDB](./) collection to a folder on a **WebDAV** server, for example a [Nextcloud](https://nextcloud.com/) instance or an Apache server with [`mod_dav`](https://httpd.apache.org/docs/2.4/mod/mod_dav.html). WebDAV ([RFC 4918](https://www.rfc-editor.org/rfc/rfc4918)) is an extension of HTTP that lets a client read, write, and list files on a server. The plugin stores each document as one JSON file, so the user owns the data and can sync it across devices without any backend code from you.

```ts
import { replicateWebDAV } from 'rxdb/plugins/replication-webdav';

const replicationState = await replicateWebDAV({
    replicationIdentifier: 'my-app-webdav-sync',
    collection: myDatabase.todos,
    webdav: {
        url: 'https://cloud.example.com/remote.php/dav/files/alice',
        folderPath: 'my-app/todos',
        headers: { Authorization: 'Basic ' + btoa('alice:app-password') }
    },
    pull: {},
    push: {}
});
```

This starts a live [replication](./replication.md) of the `todos` collection. Local writes are pushed to the WebDAV folder and the writes of other devices are pulled into the local database, where your [queries](./rx-query.md) emit the new results.

## Overview

- **[Offline-First](./offline-first.md)**: Users can work offline. Changes are synced when the device is online again.
- **No Backend Code**: The server only stores files. You do not have to write endpoints or run a database server.
- **Self-Hosted**: The data stays on a server that the user or your company controls.
- **Realtime Sync**: The devices connect to each other with [WebRTC](./replication-webrtc.md) and tell each other about changes. The WebDAV folder is used instead of a signaling server.
- **Attachments**: Each [attachment](./rx-attachment.md) is stored as its own binary file.

<BetaBlock since="17.8.0" />

## Usage

<Steps>

### Prepare the WebDAV server

You need the URL of a WebDAV endpoint and the credentials of a user that can write to it. On Nextcloud the URL is `https://your-host/remote.php/dav/files/USERNAME` and the credentials should be an [app password](https://docs.nextcloud.com/server/latest/user_manual/en/session_management.html#managing-devices) instead of the login password. An app password can be revoked per device and it is faster: in our tests against Nextcloud 35, a request with an app password took about 80 milliseconds and a request with the login password about 400 milliseconds.

When your app runs in a browser, the server also has to allow [cross-origin requests](#cors-in-the-browser).

### Create the collection

The replication works with any [RxCollection](./rx-collection.md). This example uses the `todos` collection from the [example schema](./rx-schema.md#example-schema).

```ts
import { createRxDatabase } from 'rxdb/plugins/core';
import { getRxStorageLocalstorage } from 'rxdb/plugins/storage-localstorage';

const myDatabase = await createRxDatabase({
    name: 'mydb',
    storage: getRxStorageLocalstorage()
});
await myDatabase.addCollections({
    todos: {
        schema: todoSchema
    }
});
```

### Start the replication

```ts
import { replicateWebDAV } from 'rxdb/plugins/replication-webdav';

const replicationState = await replicateWebDAV({
    replicationIdentifier: 'my-app-webdav-sync',
    collection: myDatabase.todos,
    webdav: {
        url: 'https://cloud.example.com/remote.php/dav/files/alice',
        folderPath: 'my-app/todos',
        headers: { Authorization: 'Basic ' + btoa('alice:app-password') }
    },
    live: true,
    pull: {
        batchSize: 60
    },
    push: {
        batchSize: 60
    }
});

// Observe the replication errors
replicationState.error$.subscribe(err => {
    console.error('Replication error:', err);
});

await replicationState.awaitInitialReplication();
```

`replicateWebDAV()` returns a [RxReplicationState](./rx-replication-state.md) with all its methods like `awaitInSync()`, `pause()`, and `cancel()`.

</Steps>

## Supported Servers

The plugin was tested against these servers. "CI" means that the full test suite runs against the server on each change of RxDB. "Manual" means that the full test suite passed in a manual run in December 2026.

| Server | Tested version | Supported | Tested |
| --- | --- | --- | --- |
| [Apache httpd](https://httpd.apache.org/docs/2.4/mod/mod_dav.html) with `mod_dav` | 2.4.72 | ✅ | CI |
| [Nextcloud](https://docs.nextcloud.com/server/latest/user_manual/en/files/access_webdav.html) | 35.0.4 | ✅ | CI |
| [ownCloud](https://doc.owncloud.com/server/next/classic_ui/files/access_webdav.html) Server | 10.16.8 | ✅ | Manual |
| [SFTPGo](https://docs.sftpgo.com/latest/webdav/) | 2.8.0 | ✅ | Manual |
| [dufs](https://github.com/sigoden/dufs) | 0.47.0 | ✅ | Manual |
| [WsgiDAV](https://wsgidav.readthedocs.io/) | 4.4.1 | ✅ | Manual |
| [hacdias/webdav](https://github.com/hacdias/webdav) | 6.0.0 | ✅ | Manual |
| [nginx](https://nginx.org/en/docs/http/ngx_http_dav_module.html) with the stock `ngx_http_dav_module` | 1.31.11 | ❌ | Manual |
| [rclone](https://rclone.org/commands/rclone_serve_webdav/) `serve webdav` | 1.76.1 | ❌ | Manual |

The stock nginx module does not implement `PROPFIND`, so a client cannot list a folder. `rclone serve webdav` returned stale folder listings in our tests, which breaks the lock. NAS devices (Synology, QNAP) and hosted WebDAV providers have not been tested. They can work when they pass the startup probe.

When the folder is used for the first time, the plugin probes the server. It writes a few test files and checks that the server lists them, keeps their names, is case-sensitive, and sends modification times. When a check fails, `replicateWebDAV()` throws one of the errors [`WDV2`](./errors.md#WDV2), [`WDV3`](./errors.md#WDV3), or [`WDV4`](./errors.md#WDV4) instead of syncing wrong data later.

## Options

### webdav

- **url** `string`: The base URL of the WebDAV endpoint, without a trailing slash.
- **folderPath** `string`: The folder below the `url` where the data of this collection is stored. The plugin creates the folder when it does not exist. Use one folder per collection. The folder must be empty or already be used by this plugin, otherwise [`WDV1`](./errors.md#WDV1) is thrown.
- **headers** `object | function` (optional): Headers that are sent with each request, for example `Authorization`. When you pass a function, it is called before each request. This makes it possible to replace an expired token.
- **fetch** `function` (optional): A custom `fetch` method. Use this to send the requests through a native HTTP client in [Capacitor](./capacitor-database.md) or [React Native](./react-native-database.md).
- **transactionTimeout** `number` (optional) [default=`60000`]: The time in milliseconds after which the lock of a crashed device is removed by another device.
- **pollInterval** `number` (optional) [default=`10000`]: The time in milliseconds between two checks for remote changes. Only used when `live` is `true`.

```ts
const replicationState = await replicateWebDAV({
    replicationIdentifier: 'my-app-webdav-sync',
    collection: myDatabase.todos,
    webdav: {
        url: 'https://cloud.example.com/remote.php/dav/files/alice',
        folderPath: 'my-app/todos',
        // called before each request
        headers: async () => ({
            Authorization: 'Bearer ' + await getAccessToken()
        }),
        transactionTimeout: 60 * 1000,
        pollInterval: 30 * 1000
    },
    pull: {},
    push: {}
});
```

### attachments

Controls whether the binary data of [attachments](./rx-attachment.md) is replicated.

- **Default**: enabled when the schema of the collection has `attachments: {}` defined.
- Set `attachments: false` to only replicate the document fields.

Each attachment is stored as its own binary file at `attachments/[document id]/[digest]`. The JSON file of the document only contains the metadata (`digest`, `length`, `type`). Because the files are not encoded as base64, they have their original size and can be opened with any WebDAV client.

### pull & push

Standard RxDB [replication options](./replicate-rx-collection.md) like `batchSize` and `modifier`. Leave out `pull` or `push` to replicate in only one direction.

## Live Changes

A WebDAV server cannot notify a client when a file changes. The plugin uses two mechanisms so that a device still learns about the writes of other devices.

### Polling

Each push increases a sequence number in the small file `state.json`. Every `pollInterval`, a live replication reads this file with a single `GET` request. When the sequence number has changed, the replication pulls the new documents. One poll costs one request, independent of the number of documents.

### WebRTC Signaling

Waiting for the next poll takes up to `pollInterval`. To get the changes faster, the devices connect to each other with **WebRTC**:

1. Each device writes small signal files into the `signaling` subfolder.
2. The other devices read these files and build a direct peer-to-peer connection.
3. After a push, the device sends a `RESYNC` message to all connected peers. The peers then pull directly.

Only the ping is sent over WebRTC. The documents are always read from the WebDAV server. When no WebRTC connection can be built, for example behind a strict firewall, the polling still delivers the changes.

WebRTC is native in browsers but requires a polyfill in Node.js. Use `createSimplePeerWrtc()` to wrap the polyfill:

```ts
import nodeDatachannelPolyfill from 'node-datachannel/polyfill';
import { createSimplePeerWrtc } from 'rxdb/plugins/replication-webrtc';

const replicationState = await replicateWebDAV({
    // ...
    signalingOptions: {
        wrtc: createSimplePeerWrtc(nodeDatachannelPolyfill)
    }
});
```

## CORS in the Browser

A browser only sends requests to another origin when the server allows it. WebDAV servers do not send CORS headers by default, so a web app on `https://my-app.example.com` cannot talk to `https://cloud.example.com` out of the box. There are three ways to solve this:

- Serve the app from the same origin as the WebDAV server.
- Configure the server or a reverse proxy to send the CORS headers. It has to allow the methods `GET`, `PUT`, `DELETE`, `MKCOL`, and `PROPFIND`, the request headers `Authorization`, `Content-Type`, and `Depth`, and it has to expose the response headers `Date` and `Last-Modified` with `Access-Control-Expose-Headers`.
- Use a native HTTP client. Apps built with Capacitor, React Native, or [Electron](./electron-database.md) can pass a `fetch` method that is not restricted by CORS.

## Technical Details

### Folder Layout

```
my-app/todos/
├── rxdb.json           marks the folder as RxDB sync target
├── state.json          sequence number that changes with each push
├── changes.json        change log: which documents changed at which sequence number
├── rxdb-wal.json       write-ahead log of the running push
├── locks/              lock files of the running transaction
├── docs/               one JSON file per document
├── attachments/        one folder per document, one file per attachment
└── signaling/          WebRTC signaling messages
```

The name of a document file is the URL-encoded primary key plus `.json`. A document with the id `todo1` is stored at `docs/todo1.json`, which makes it easy to inspect or back up the data by hand.

### Locking

Only one device reads or writes the documents at the same time. To get the lock, a device writes a uniquely named file into the `locks` folder and then lists the folder. It only holds the lock when it sees no lock file of another device. Otherwise it removes its file and tries again after a random wait time. This works without `LOCK`, ETags, or conditional requests, because these behave differently between WebDAV servers.

When a device crashes while it holds the lock, the other devices remove its lock file after the `transactionTimeout`. Documents are first written to the write-ahead log `rxdb-wal.json`. When a device crashes in the middle of a push, the next device finishes the write.

### Checkpointing and the Change Log

WebDAV has a standard to ask a server for the changes since a token ([RFC 6578](https://www.rfc-editor.org/rfc/rfc6578), `sync-collection`). Apache `mod_dav` answers this request with `501 Not Implemented` and Nextcloud does not offer it for file folders. Without it, a client has to list the whole `docs` folder to find the changed files. To avoid that, the plugin keeps its own change log:

- Each push gives each written document the next sequence number and stores the pair of document id and sequence number in `changes.json`.
- The pull [checkpoint](./replication.md#checkpoint-iteration) contains the sequence number of the last pulled change. A pull reads `changes.json` and then only fetches the documents with a higher sequence number. This costs one request plus one request per changed document.
- The change log only keeps the last change of each document and at most `1000` documents, so the file stays small.

The folder listing is only used in two cases: on the first pull of a device, and when a device was offline for so long that the change log no longer reaches back to its checkpoint. For these cases the checkpoint also contains the modification time that the server reports for each document file. This time only has a precision of one second, so the plugin never writes the same document twice within one second of the server clock.

### Conflict Resolution

Conflicts are handled with the standard RxDB [conflict handler](./transactions-conflicts-revisions.md). During a push, the plugin compares the assumed server state of each document with the stored file and returns the conflicts to the replication protocol.

## Limitations

- **Request speed**: Each document is one file and each file is one HTTP request. A collection with `10k` documents needs `10k` requests for the first pull. The plugin sends up to 6 requests in parallel.
- **One-second rule**: Two pushes of the same document need at least one second between them. Fast repeated writes to one document are slowed down on push, not locally.
- **Lock duration**: A push or pull batch has to finish within the `transactionTimeout`. When it takes longer, the push fails with [`WDV6`](./errors.md#WDV6) and is retried.
- **Folder listing**: The first pull of a device lists the whole `docs` folder. With many thousands of documents this response gets large (about 350 bytes per document on the tested servers). Later pulls read the change log instead.
- **No permissions**: Everyone who can write to the folder can change all documents. Use it for data of a single user or of a trusted group.

For large datasets or many users that write at the same time, a server that implements the [replication protocol](./replication-http.md) is the better choice.

## FAQ

<Faq>
<FaqItem question="Can I sync RxDB with Nextcloud?">

Yes. Nextcloud exposes the files of each user over WebDAV at `/remote.php/dav/files/USERNAME`. Pass this URL and an app password to `replicateWebDAV()` and the **[RxDB replication](./replication.md)** stores each document as a JSON file in the Nextcloud folder. The plugin is tested against Nextcloud in the RxDB CI.

</FaqItem>
<FaqItem question="Does WebDAV support realtime sync or push notifications for file changes?">

No. Plain WebDAV has no way to notify a client about changed files. The plugin polls one small state file and connects the devices with **[WebRTC](./replication-webrtc.md)**, so that a device can ping the others directly after it has pushed a change.

</FaqItem>
<FaqItem question="Does the WebDAV replication work with nginx?">

No. The `ngx_http_dav_module` that ships with nginx only implements `PUT`, `DELETE`, `MKCOL`, `COPY`, and `MOVE`. It has no `PROPFIND`, so a client cannot list the documents. Use Apache `mod_dav` or Nextcloud instead, or put the **[RxDB Server](./rx-server.md)** behind nginx.

</FaqItem>
<FaqItem question="How is this different from the Google Drive replication?">

Both plugins store one JSON file per document and use WebRTC for realtime updates. The **[Google Drive replication](./replication-google-drive.md)** talks to the Google Drive API and needs a Google account and an OAuth client. The WebDAV replication talks to any supported WebDAV server, which can be self-hosted, and stores attachments as separate binary files.

</FaqItem>
</Faq>
