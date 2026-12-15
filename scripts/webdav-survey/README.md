# WebDAV server survey

Checks how WebDAV servers behave in the points that a WebDAV replication
plugin for RxDB depends on: conditional writes, lock primitives under
concurrent requests, ETags, `PROPFIND` output, file names, binary uploads,
and CORS.

## Run

```bash
./start-servers.sh
```

```bash
ROUNDS=20 node survey.mjs apache http://localhost:8081
```

```bash
ROUNDS=20 node survey.mjs nextcloud http://localhost:8082/remote.php/dav/files/admin admin survey-password-1
```

```bash
ROUNDS=20 node survey.mjs rclone http://localhost:8084
```

```bash
node survey.mjs nginx http://localhost:8083
```

`ROUNDS` is the number of rounds of each race test (default 5). In each round
10 clients run the same operation at the same time.

## Results

`results/` contains the output of the run from 2026-12-15 against
Apache httpd 2.4.72, Nextcloud 35.0.4, rclone 1.76.1 and nginx 1.31.11.
