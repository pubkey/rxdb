---
title: Microsoft OneDrive Sync
slug: replication-microsoft-onedrive.html
description: Sync your RxDB application state with Microsoft OneDrive.
image: /headers/replication-microsoft-onedrive.jpg
---

import {Steps} from '@site/src/components/steps';
import {BetaBlock} from '@site/src/components/beta-block';
import {HeadlineWithIcon} from '@site/src/components/headline-with-icon';

# <HeadlineWithIcon h1 icon={<img src="/files/icons/onedrive.svg" alt="Microsoft OneDrive" />}>Replication with Microsoft OneDrive</HeadlineWithIcon>

The `replication-microsoft-onedrive` plugin allows you to replicate your client-side [RxDB](./) database to a folder in the user's Microsoft OneDrive. This enables cross-device [sync](./replication.md) for single users without requiring any backend server.


## Overview

The replication uses the Microsoft Graph API.

- **[Offline-First](./offline-first.md):** Users can work offline. Changes are synced when they go online.
- **No Backend Required:** You don't need to host your own database server. To store the files on a self-hosted server like Nextcloud instead, use the [WebDAV replication](./replication-webdav.md).
- **Cross-Device:** Users can access their data from multiple devices by signing into the same Microsoft account.
- **Realtime Sync:** Uses [WebRTC](./replication-webrtc.md) for peer-to-peer signaling to achieve near real-time updates. Uses the same onedrive folder instead of a signaling-server.

<BetaBlock since="17.0.0" />

## Usage

<Steps>

### Enable Microsoft Graph API

You need to register your application in the [Microsoft Entra admin center](https://entra.microsoft.com/) (or the [Azure portal](https://portal.azure.com/)) and give it the `Files.ReadWrite` permission. The registration gives you the **Application (client) ID** that your app uses to sign in the user.

1. **Open the app registrations.** In the [Microsoft Entra admin center](https://entra.microsoft.com/) go to **Entra ID** > **App registrations** and click **New registration**. In the Azure portal the same page is at **Microsoft Entra ID** > **App registrations** > **New registration**.
2. **Register the app.** Fill in the form and click **Register**:
    - **Name**: the name users see on the Microsoft sign-in page.
    - **Supported account types**: choose **Accounts in any organizational directory and personal Microsoft accounts** so that users of personal OneDrive and OneDrive for Business can sign in.
    - **Redirect URI**: select the platform **Single-page application (SPA)** and enter the page Microsoft redirects back to after login, for example `http://localhost:8080/index.html`. It must match the `redirect_uri` your app sends exactly.
3. **Copy the client ID.** The **Overview** page of the new registration shows the **Application (client) ID**, a GUID like `00000000-0000-0000-0000-000000000000`. Pass it as `clientId` to `@azure/msal-browser`, or as `client_id` when you build the authorize URL yourself.
4. **Add the permission.** Go to **API permissions** > **Add a permission** > **Microsoft Graph** > **Delegated permissions**, search for `Files.ReadWrite`, check it and click **Add permissions**. Users consent to it on their first sign-in. In organizations that block user consent, an admin has to click **Grant admin consent** on the same page.
5. **Add more redirect URIs.** Go to **Authentication** and add every page your app signs in from, for example the URL of your production site, under the **Single-page application** platform. When you use the implicit flow (`response_type=token`) instead of MSAL, also check **Access tokens (used for implicit flows)** under **Implicit grant and hybrid flows** and click **Save**. MSAL uses the authorization code flow with PKCE and does not need this setting.

Changes to the registration can take a few minutes to take effect. Notice that Microsoft renames these menu entries from time to time, so the labels in your portal can differ slightly.

### Authenticate the User

Your application must handle the OAuth flow to get an `accessToken` from Microsoft. You can use libraries like `@azure/msal-browser` or `@azure/msal-react`.

### Start Replication

Once you have the `accessToken`, you can start the replication.

```ts
import {
    replicateMicrosoftOneDrive
} from 'rxdb/plugins/replication-microsoft-onedrive';

const replicationState = await replicateMicrosoftOneDrive({
    replicationIdentifier: 'my-app-onedrive-sync',
    collection: myDatabase.todos, // RxCollection
    oneDrive: {
        authToken: 'USER_ACCESS_TOKEN',
        folderPath: 'my-app-data/user-1'
    },
    live: true,
    pull: {
        batchSize: 60,
        modifier: doc => doc // (optional) modify invalid data
    },
    push: {
        batchSize: 60,
        modifier: doc => doc // (optional) modify before sending
    }
});

// Observe replication states
replicationState.error$.subscribe(err => {
    console.error('Replication error:', err);
});

replicationState.awaitInitialReplication().then(() => {
    console.log('Initial replication done');
});
```

</Steps>

## Signaling & WebRTC

Microsoft OneDrive does not provide real-time events for file changes that a client can easily subscribe to in the browser. If a user changes data on **User Device A**, **User Device B** would not know about it until it periodically polls the API.
To achieve real-time updates, this plugin uses **WebRTC** to signal changes between connected devices.

1.  Devices create "signal files" in a `signaling` subfolder on OneDrive.
2.  Other devices detect these files, read the WebRTC connection data, and establish a direct P2P connection with each other.
3.  When a device makes a write, it sends a "RESYNC" signal via WebRTC to all connected peers to notify them about the change.

Each device deletes the signal files that are older than one day when it starts the signaling, so the `signaling` folder does not grow forever.

The signaling and the WebRTC connections are closed on [`pause()`](./rx-replication-state.md#pause) and on `cancel()`. When `start()` is called after a pause, the device announces itself again and builds new connections to the other devices.

### Polyfill for Node.js

WebRTC is native in browsers but requires a polyfill in Node.js. Use `createSimplePeerWrtc()` to wrap the polyfill for compatibility with `simple-peer`:

```ts
import nodeDatachannelPolyfill from 'node-datachannel/polyfill';
import { createSimplePeerWrtc } from 'rxdb/plugins/replication-webrtc';
// ...
const replicationState = await replicateMicrosoftOneDrive({
    // ...
    signalingOptions: {
        wrtc: createSimplePeerWrtc(nodeDatachannelPolyfill)
    }
});
```

## Options

### oneDrive

- **authToken** `string`: The valid access token associated with the user.
- **folderPath** `string`: The path to the folder in Microsoft OneDrive where data should be stored.
    - The plugin will ensure this folder exists.
    - It must **not** be the root folder.
    - It creates subfolders `docs` (for data) and `signaling` (for WebRTC).
- **apiEndpoint** `string` (optional): Defaults to `https://graph.microsoft.com/v1.0`. Useful for mocking or proxies.
- **driveId** `string` (optional): Defaults to `me/drive`. The drive path that is appended to the `apiEndpoint`, so the requests go to `https://graph.microsoft.com/v1.0/me/drive` by default.
- **transactionTimeout** `number` (optional): Default `60000` (60s). The plugin uses a `transaction.json` file in OneDrive to ensure data integrity during writes. This is the timeout after which a lock is considered stale.

### pull & push

Standard RxDB [replication options](./replicate-rx-collection.md#options) for batch size, modifiers, etc.

## Technical Details

### File Mapping
- Each RxDB document corresponds to **one JSON file** in the `docs` subfolder.
- The filename is the primary key with `.json` at the end. OneDrive compares names without case and does not allow some characters, so the primary key is encoded: lower case letters, digits and `-_.` stay as they are, an upper case letter `X` becomes `!x`, and any other character becomes `~` with the four hex digits of its UTF-16 code unit. For example `User-A` is stored as `!user-!a.json`.
- Keep the primary keys short. Every encoded character makes the file name longer, and OneDrive limits the length of names and paths.

### Checkpointing
- The replication relies on the `lastModifiedDateTime` of files in Microsoft OneDrive. It only has seconds, so the checkpoint also stores the `eTag` of the files that were already pulled at that time.

### Conflict Resolution
- Conflicts are handled using the standard RxDB [conflict handling](./transactions-conflicts-revisions.md#replication-conflicts) strategies.
- The plugin assumes a master-slave replication pattern where the client (RxDB) merges changes.
- If the `transaction.json` file is locked by another device, the write retries until the lock is released or times out.

## Limitations

- **Rate Limits:** Microsoft Graph API has strict rate limits. The plugin attempts to handle 429 errors with exponential backoff, but heavy concurrent writes might hit these limits.
- **Latency:** Changes take time to propagate and appear in listings (eventual consistency), which the plugin handles internally.
- **Signaling Delay:** The initial WebRTC handshake requires writing and reading files from OneDrive, which can take a few seconds. Once connected, signaling is instant.

## Testing

For testing, it is recommended to use [microsoft-onedrive-mock](https://github.com/pubkey/microsoft-onedrive-mock). It simulates the Microsoft Graph API so you can run tests without real credentials.
