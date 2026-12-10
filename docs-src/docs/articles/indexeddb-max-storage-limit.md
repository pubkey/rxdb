---
title: IndexedDB Max Storage Size Limit in Chrome, Firefox and Safari
slug: indexeddb-max-storage-limit.html
description: The IndexedDB storage limit per browser. Chrome and Safari allow up to 60% of the disk per origin, Firefox 10% or 10 GiB. How to check usage, handle QuotaExceededError and prevent eviction.
image: /headers/indexeddb-max-storage-limit.jpg
---

import {VideoBox} from '@site/src/components/video-box';
import {CenteredImage} from '@site/src/components/centered-image';
import {Faq, FaqItem} from '@site/src/components/faq';

# IndexedDB Max Storage Size Limit

IndexedDB has no fixed size limit. Each browser gives an origin a quota that depends on the size of the disk. Chrome, Edge, and Safari let one origin store up to 60% of the total disk size. Firefox allows 10% of the disk or 10 GiB, whichever is smaller. The quota is shared between IndexedDB, the Cache API, and the [Origin Private File System](../rx-storage-opfs.md), so it is a limit for the whole origin and not for IndexedDB alone.

The numbers on this page come from the MDN page [Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) and the WebKit post [Updates to Storage Policy](https://webkit.org/blog/14403/updates-to-storage-policy/), both checked on December 10, 2026.

## IndexedDB Storage Limits per Browser {#browser-specific-indexeddb-limits}

| Browser | Limit per origin | Limit for the whole browser | Example: 500 GB disk |
| --- | --- | --- | --- |
| Chrome, Edge, and other Chromium browsers | 60% of the total disk size | 80% of the total disk size | 300 GB |
| Firefox (default, best-effort) | 10% of the total disk size, at most 10 GiB | not documented | 10 GiB |
| Firefox (persistent storage granted) | 50% of the total disk size, at most 8 TiB | not documented | 250 GB |
| Safari 17 and newer (macOS, iOS, iPadOS) | 60% of the total disk size | 80% of the total disk size | 300 GB |
| Apps that embed WebKit in a WebView | 15% of the total disk size | 20% of the total disk size | 75 GB |

Some details behind the table:

- **The limit is based on the total disk size, not on the free space.** MDN states for Firefox that the quota "is calculated based on the hard drive total size, not the currently available disk space". A write can fail before the quota is reached when the disk itself is full.
- **Firefox counts per site, not per origin.** The 10 GiB cap is a group limit for all origins of the same site, so `app.example.com` and `api.example.com` share it.
- **Safari changed its policy with version 17.0.** Older Safari versions gave an origin 1 GiB and then asked the user for permission to store more. Since Safari 17.0 there is no prompt and the quota is a share of the disk.
- **A web app on the home screen has the same quota as in the browser.** WebKit states that a standalone web app "has the same origin quota and overall quota as when it is opened in a browser app".
- **Cross-origin iframes get less.** In WebKit an embedded third-party frame gets 10% of the quota of the main frame's origin.
- **Private browsing is smaller.** In incognito mode Chrome reduces the storage of an origin to about 5% of the total disk size, according to [web.dev](https://web.dev/articles/storage-for-the-web), and the data is deleted when the private session ends.
- **Browsers on iOS use the WebKit rules.** Outside of the EU, each iOS browser is built on WebKit, so the Safari limits apply to Chrome and Firefox on the iPhone as well.

## Why IndexedDB Has a Storage Limit

Any website can write to IndexedDB without asking the user. Without a quota, one page could fill the disk of the device. Browsers therefore manage the storage of all origins as one pool. Each origin has its own quota, and the browser has an overall limit for all origins together. When the overall limit is reached, the browser deletes data to free space. This process is called eviction.

There are two modes that decide if an origin can be evicted:

- **Best-effort** is the default. MDN describes that such data "persists as long as the origin is below its quota, the device has enough storage space, and the user doesn't choose to delete the data".
- **Persistent** storage "is only evicted, or deleted, if the user chooses to". An origin has to request this mode.

## Checking Your Current IndexedDB Usage

The `navigator.storage.estimate()` method returns how much the origin uses and how much it may use:

```js
const estimate = await navigator.storage.estimate();
const usedMB = estimate.usage / 1024 / 1024;
const quotaMB = estimate.quota / 1024 / 1024;
const usedShare = 100 * estimate.usage / estimate.quota;
console.log('used: ' + usedMB.toFixed(1) + ' MB');
console.log('quota: ' + quotaMB.toFixed(1) + ' MB');
console.log('used share: ' + usedShare.toFixed(2) + '%');
```

Both values are estimates. MDN notes that "this method only returns the estimated usage value, not the actual value", and browsers pad the size of some cross-origin data on purpose. In Chrome the `quota` value is always 60% of the disk size, even when less space is free. In Safari the value can change over time, and WebKit states that "there is no guarantee that a site can store that much". Use the numbers for a warning in the UI, not as a guarantee that the next write will succeed.

## Requesting Persistent Storage

To protect the data from eviction, request persistent storage:

```js
const alreadyPersistent = await navigator.storage.persisted();
if (!alreadyPersistent) {
  const granted = await navigator.storage.persist();
  console.log('persistent storage granted: ' + granted);
}
```

The browsers answer this request in different ways:

- **Chrome and Edge** decide without a prompt, based on how the user has interacted with the site.
- **Safari** also decides without a prompt. WebKit grants the request "based on heuristics like whether the website is opened as a Home Screen Web App".
- **Firefox** shows a permission popup to the user. A granted request also raises the quota from 10 GiB to 50% of the disk.

The request can be denied, so your app must still work when `persist()` returns `false`.

## Testing Your App's IndexedDB Quotas {#testing-your-apps-indexeddb-quotas}

You do not have to fill a disk to test the limit. Chrome DevTools can override the quota of a site since Chrome 88. Open the **Application** tab, select **Storage**, and enable **Simulate custom storage quota**. Then enter a small value and run your app until the writes fail.

<center>
    <VideoBox videoId="Nf37yutU8y4" uploadDate="2024-09-05" title="Simulate low storage quota with DevTools " duration="0:42" />
</center>
<br />

Test at least these three cases: the first write after the quota is reached, the start of the app when the quota is already full, and the behavior after the user has freed space.

## Handling Errors When Limits Are Reached

When a write goes over the quota, the IndexedDB transaction is aborted and its error is a `QuotaExceededError`. The error arrives in the `onabort` handler of the transaction, not as an exception of the `put()` call:

```js
function writeDocument(db, storeName, doc) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(doc);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

try {
  await writeDocument(db, 'documents', largeDocument);
} catch (error) {
  if (error && error.name === 'QuotaExceededError') {
    // free space, then retry or tell the user
    await removeOldDocuments(db);
  } else {
    throw error;
  }
}
```

Because the whole transaction is aborted, none of its writes are stored. A common strategy is to delete data that can be loaded again from the server, retry the write once, and show a message to the user when the retry fails as well.

## How to Store More Data Within the Limit {#tricks-to-exceed-the-storage-size-limitation}

The quota of modern browsers is large, so the limit is reached mostly on small phones, in Firefox, or inside of a WebView. These methods reduce the stored size:

- **Compress the documents.** JSON documents repeat the same field names in each record. [RxDB](/) has a [key-compression](../key-compression.md) plugin that replaces the field names with short keys before the document is stored:

```ts
// what your code reads and writes
const uncompressed = {
  "firstName": "Corrine",
  "lastName": "Ziemann",
  "shoppingCartItems": [
    { "productNumber": 29857, "amount": 1 },
    { "productNumber": 53409, "amount": 6 }
  ]
};

// what is stored on the disk
const compressed = {
  "|e": "Corrine",
  "|g": "Ziemann",
  "|i": [
    { "|h": 29857, "|b": 1 },
    { "|h": 53409, "|b": 6 }
  ]
};
```

- **Compress binary data.** Files and long strings can be compressed with the [Compression Streams API](https://developer.mozilla.org/en-US/docs/Web/API/Compression_Streams_API) before they are written.
- **Delete what is no longer needed.** Deleted documents of a synced database still take space until they are purged. RxDB removes them with the [cleanup plugin](../cleanup.md).
- **Sync only a part of the data.** A client rarely needs the full dataset of the server. Replicate the documents of the current user and load the rest on demand.
- **Split the data over several origins.** Each origin has its own quota, so data stored under `sub1.example.com` and `sub2.example.com` in iframes counts separately. In Firefox this does not help because the 10 GiB limit applies to the whole site, and in WebKit a cross-origin frame only gets 10% of the quota. Treat this as a last resort.

<RxdbLogo alt="JavaScript Database" />

## IndexedDB Max Size of a Single Object

The IndexedDB specification defines no maximum size for a single record, and the storage documentation of MDN and WebKit names none. The practical limit is the memory of the device. A value has to be serialized with the structured clone algorithm before it is written, so a huge object exists more than once in memory during the write. The tab can run out of memory before the quota of the origin is reached, which you can try in [this JSFiddle experiment](https://jsfiddle.net/sdrqf8om/2/).

Store large data as many small records instead of one big object. IndexedDB cannot load a part of a record, so small records also keep the reads small.

## How Long Data Stays in IndexedDB {#is-there-a-time-limit-for-data-stored-in-indexeddb}

IndexedDB data has no expiration time. It stays until one of these events happens:

- Your code deletes it, or the user clears the site data.
- A private browsing session ends.
- **The browser evicts the origin.** When the overall limit is reached, Chrome, Firefox, and Safari delete the data of the least recently used origins that are not persistent. Eviction removes the whole origin. MDN states that "all of its data, not parts of it, is deleted at the same time".
- **Safari deletes it after seven days without interaction.** MDN describes this rule: "If an origin has no user interaction, such as click or tap, in the last seven days of browser use, its data created from script will be deleted." It applies when cross-site tracking prevention is turned on. Web apps that were added to the home screen are exempt, according to [web.dev](https://web.dev/articles/storage-for-the-web).

<CenteredImage src="/files/safari-database.png" alt="safari database" width={200} height={200} />

For an [offline-first](../offline-first.md) app this means the [local database](./local-database.md) is a cache that can disappear. Request persistent storage and keep a copy of the data on a server. With RxDB, the [Sync Engine](../replication.md) pulls the documents from the backend again when the local database is empty.

## FAQ

<Faq>
<FaqItem question="What is the max storage size of IndexedDB?">

There is no fixed number. The limit is a share of the total disk size. Chrome, Edge, and Safari 17 or newer allow one origin up to 60% of the disk. Firefox allows 10% of the disk with a cap of 10 GiB per site, or 50% of the disk when persistent storage was granted.

</FaqItem>
<FaqItem question="What is the IndexedDB storage limit in Chrome?">

An origin can store up to 60% of the total disk size, and Chrome as a whole uses at most 80% of the disk. On a 500 GB disk that is 300 GB for one origin. In incognito mode the limit is about 5% of the disk.

</FaqItem>
<FaqItem question="What is the IndexedDB storage limit in Safari?">

Since Safari 17.0 an origin can store up to 60% of the total disk size in Safari and in web apps on the home screen. Apps that show web content in a WebView get up to 15%. Older Safari versions asked the user for permission after 1 GiB.

</FaqItem>
<FaqItem question="Is IndexedDB data persistent?">

It is stored on the disk and has no expiration time, but by default the browser is allowed to delete it. Browsers evict the least recently used origins when the storage is full, and Safari deletes script-written data after seven days of browser use without interaction with the site. Call `navigator.storage.persist()` to request protection from eviction.

</FaqItem>
<FaqItem question="How do I check how much IndexedDB storage is used?">

Call `await navigator.storage.estimate()`. The result has a `usage` and a `quota` value in bytes for the whole origin. Both are estimates.

</FaqItem>
<FaqItem question="What happens when the IndexedDB quota is exceeded?">

The transaction is aborted with a `QuotaExceededError` and none of its writes are stored. Listen to the `onabort` event of the transaction, free some space, and retry.

</FaqItem>
<FaqItem question="Is the IndexedDB limit larger than the localStorage limit?">

Yes. MDN gives [localStorage](./localstorage.md) a limit of 5 MiB per origin. IndexedDB can use up to 60% of the disk in Chrome and Safari, which is 300 GB on a 500 GB disk.

</FaqItem>
</Faq>

## Follow Up

- Compare the [browser storage](./browser-storage.md) APIs in [localStorage vs. IndexedDB vs. Cookies vs. OPFS vs. WASM-SQLite](./localstorage-indexeddb-cookies-opfs-sqlite-wasm.md).
- Read why [IndexedDB is slow](../slow-indexeddb.md) and what you can do about it.
- Learn the API in the [IndexedDB tutorial](./indexeddb/indexeddb-tutorial.md).
- Start with the [RxDB Quickstart](../quickstart.md) to store and sync data on top of IndexedDB with compression and [conflict handling](../transactions-conflicts-revisions.md).
- The source code is on [GitHub](/code/).
