# RxDB replication WebDAV plugin

## Testing

Whenever you change something in this folder, run `npm run test:replication-webdav` to verify that the changes are correct.

The tests run against real WebDAV servers (Apache `mod_dav` and Nextcloud) in Docker. Start them with `bash scripts/webdav-survey/start-servers.sh apache nextcloud` and wait until Nextcloud answers. Set `WEBDAV_SERVER=apache` or `WEBDAV_SERVER=nextcloud` to only run against one of them.

## Design rules

- Do not use ETags, `If-Match`, `If-None-Match`, `LOCK` or `MOVE` for concurrency. The server survey in `scripts/webdav-survey/results` shows that they are not atomic on Apache. The lock files protocol in `transaction.ts` is the only concurrency primitive.
- All reads and writes of document files must run inside of `runInTransaction()`.
- A document file must never be written twice within the same second of the server clock, see `processWalFile()`.
