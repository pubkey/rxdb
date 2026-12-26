#!/bin/bash
# Starts the WebDAV servers (Apache mod_dav and Nextcloud)
# that test/replication-webdav.test.ts runs against.
# Images are pulled from mirror.gcr.io to avoid the Docker Hub rate limit.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
REG="${REGISTRY:-mirror.gcr.io}"
docker rm -f webdav-apache webdav-nextcloud >/dev/null 2>&1 || true

docker run -d --name webdav-apache -p 8081:80 \
    -v "$DIR/httpd.conf:/usr/local/apache2/conf/httpd.conf:ro" \
    "$REG/library/httpd:2.4" \
    sh -c 'mkdir -p /usr/local/apache2/dav /usr/local/apache2/var && chown www-data:www-data /usr/local/apache2/dav /usr/local/apache2/var && exec httpd-foreground'

docker run -d --name webdav-nextcloud -p 8082:80 \
    -e SQLITE_DATABASE=nextcloud \
    -e NEXTCLOUD_ADMIN_USER=admin \
    -e NEXTCLOUD_ADMIN_PASSWORD=webdav-test-password-1 \
    -e NEXTCLOUD_TRUSTED_DOMAINS=localhost \
    "$REG/library/nextcloud:latest"

# Nextcloud needs some time for its installation on the first start.
echo "waiting for the servers"
for i in $(seq 1 90); do
    APACHE=$(curl -s -o /dev/null -w '%{http_code}' --noproxy '*' -X PROPFIND -H 'Depth: 0' http://localhost:8081/ || true)
    NEXTCLOUD=$(curl -s -o /dev/null -w '%{http_code}' --noproxy '*' -u admin:webdav-test-password-1 -X PROPFIND -H 'Depth: 0' http://localhost:8082/remote.php/dav/files/admin/ || true)
    if [ "$APACHE" = "207" ] && [ "$NEXTCLOUD" = "207" ]; then
        echo "servers are ready"
        # Requests with an app password are several times faster than
        # with the login password, which Nextcloud verifies with a slow hash.
        docker exec -u www-data -e NC_PASS=webdav-test-password-1 webdav-nextcloud \
            php occ user:add-app-password --password-from-env admin | tail -n 1 > "$DIR/.nextcloud-app-password"
        exit 0
    fi
    sleep 2
done
echo "servers did not start in time (apache: $APACHE, nextcloud: $NEXTCLOUD)"
exit 1
