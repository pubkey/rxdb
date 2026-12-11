---
title: Backup
slug: backup.html
description: Easily back up your RxDB database to JSON files and attachments on the filesystem with the Backup Plugin - ensuring reliable Node.js data protection.
image: /headers/backup.jpg
---

import {DocsAnimation} from '@site/src/components/docs-animation';
import {BackupCopy} from '@site/src/components/animations/backup-copy';


# 📥 Backup Plugin

With the backup plugin you can write the current database state and ongoing changes into folders on the filesystem.
The files are written in plain json together with their [attachments](./rx-attachment.md) so that you can read them out with any software or tools, without being bound to RxDB.

This is useful to:
  - Consume the database content with other software that cannot replicate with RxDB
  - Write a backup of the database to a remote server by mounting the backup folder on the other server.

The backup plugin works only in [node.js](./nodejs-database.md), not in a browser. It is intended to have a backup strategy when using RxDB on the server side like with the [RxServer](./rx-server.md). To run backups on the client side, you should use one of the [replication](./replication.md) plugins instead, or write the data into a single [JSON dump](./json-import-export.md) that you can store or hand to the user.

<DocsAnimation subtitle="Database documents copied into backup files">
<BackupCopy />
</DocsAnimation>

## Installation

```javascript
import { addRxPlugin } from 'rxdb';
import { RxDBBackupPlugin } from 'rxdb/plugins/backup';
addRxPlugin(RxDBBackupPlugin);
```


## one-time backup

Write the whole database to the filesystem **once**.
When called multiple times, it will continue from the last checkpoint and not start all over again.


```javascript
const backupOptions = {
    // if false, a one-time backup will be written
    live: false,
    // the folder where the backup will be stored
    directory: '/my-backup-folder/',
    // if true, attachments will also be saved
    attachments: true
}
const backupState = myDatabase.backup(backupOptions);
await backupState.awaitInitialBackup();

// call again to run from the last checkpoint
const backupState2 = myDatabase.backup(backupOptions);
await backupState2.awaitInitialBackup();
```

## live backup

When `live: true` is set, the backup will write all ongoing changes to the backup directory.

```javascript
const backupOptions = {
    // set live: true to have an ongoing backup
    live: true,
    directory: '/my-backup-folder/',
    attachments: true
}
const backupState = myDatabase.backup(backupOptions);

// you can still await the initial backup write,
// but further changes will still be processed.
await backupState.awaitInitialBackup();
```

## writeEvents$

You can listen to the `writeEvents$` Observable to get notified about written backup files.

```javascript
const backupOptions = {
    live: false,
    directory: '/my-backup-folder/',
    attachments: true
}
const backupState = myDatabase.backup(backupOptions);

const subscription = backupState.writeEvents$
    .subscribe(writeEvent =>
        console.dir(writeEvent)
    );
/*
> {
    collectionName: 'humans',
    documentId: 'foobar',
    files: [
        '/my-backup-folder/foobar/document.json'
    ],
    deleted: false
}
*/
```

## error$

When a backup run fails, for example because a document file cannot be written, the error is emitted on the `error$` Observable. A failed run does not stop the backup. The next run starts again from the last stored checkpoint, so the documents of the failed run are written again. When the initial backup run fails, `awaitInitialBackup()` rejects with the same error.

Notice that `backup()` prepares the backup directory and its meta file synchronously before the first run starts. When the directory cannot be created or is not accessible, `backup()` throws directly and nothing is emitted on `error$`.

```ts
const subscription = backupState.error$
    .subscribe(error =>
        console.dir(error)
    );
```

## Folder Names

Each document is written into a folder that is named by its primary key, and each attachment into a file that is named by its attachment id. Chars that are not allowed in file names on all operating systems (`<>:"/\|?*`, control chars, and a trailing `.` or whitespace) and the `%` char are percent-encoded. Also reserved Windows names like `CON` or `NUL` get their first char encoded. A document with the primary key `todo:1` is stored in the folder `todo%3A1`. Use `toFileName()` to get the folder name of a primary key:

```ts
import { toFileName } from 'rxdb/plugins/backup';
const folderName = toFileName('todo:1');
// > 'todo%3A1'
```

## Limitations

- It is currently not possible to import from a written backup. If you need this functionality, please make a pull request.
