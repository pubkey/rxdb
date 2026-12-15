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

## More servers

These servers are not started by `start-servers.sh`. They were surveyed once
by hand on 2026-12-15:

```bash
docker run -d -p 8085:5000 -v /tmp/dufs-data:/data sigoden/dufs /data -A
```

```bash
docker run -d -p 8086:8090 -p 8087:8080 -e SFTPGO_WEBDAVD__BINDINGS__0__PORT=8090 \
    -e SFTPGO_DATA_PROVIDER__CREATE_DEFAULT_ADMIN=true \
    -e SFTPGO_DEFAULT_ADMIN_USERNAME=admin -e SFTPGO_DEFAULT_ADMIN_PASSWORD=survey-password-1 \
    drakkan/sftpgo
```

```bash
pip install wsgidav cheroot && wsgidav --host 127.0.0.1 --port 8088 --root ./data --auth anonymous
```

```bash
docker run -d -p 8089:6065 -v $PWD/config.yml:/config.yml:ro -v /tmp/webdav-data:/data \
    ghcr.io/hacdias/webdav -c /config.yml
```

```bash
docker run -d -p 8090:8080 -e OWNCLOUD_DOMAIN=localhost:8090 -e OWNCLOUD_DB_TYPE=sqlite \
    -e OWNCLOUD_ADMIN_USERNAME=admin -e OWNCLOUD_ADMIN_PASSWORD=survey-password-1 owncloud/server
```

SFTPGo needs a user for WebDAV, created over its REST API on port 8087.

## Run the plugin tests against any server

The survey only shows how a server behaves. To know if the replication
plugin works with a server, run its test suite against it:

```bash
WEBDAV_CUSTOM_URL=http://localhost:8086 WEBDAV_CUSTOM_AUTH=dav:survey-password-1 npm run test:replication-webdav
```

## Results

`results/` contains the output of the runs from 2026-12-15 against
Apache httpd 2.4.72, Nextcloud 35.0.4, rclone 1.76.1, nginx 1.31.11,
dufs 0.47.0, SFTPGo 2.8.0, WsgiDAV 4.4.1, hacdias/webdav 6.0.0 and
ownCloud 10.16.8.

Result of the plugin test suite (61 tests) on 2026-12-15: passing on Apache,
Nextcloud, dufs, SFTPGo, WsgiDAV, hacdias/webdav and ownCloud.
