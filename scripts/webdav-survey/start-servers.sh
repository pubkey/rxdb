#!/bin/bash
# Starts the WebDAV servers that survey.mjs runs against.
# Images are pulled from mirror.gcr.io to avoid the Docker Hub rate limit.
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
REG="${REGISTRY:-mirror.gcr.io}"
docker rm -f survey-apache survey-nextcloud survey-nginx survey-rclone >/dev/null 2>&1 || true

docker run -d --name survey-apache -p 8081:80 \
    -v "$DIR/httpd.conf:/usr/local/apache2/conf/httpd.conf:ro" \
    "$REG/library/httpd:2.4" \
    sh -c 'mkdir -p /usr/local/apache2/dav /usr/local/apache2/var && chown www-data:www-data /usr/local/apache2/dav /usr/local/apache2/var && exec httpd-foreground'

docker run -d --name survey-nextcloud -p 8082:80 \
    -e SQLITE_DATABASE=nextcloud \
    -e NEXTCLOUD_ADMIN_USER=admin \
    -e NEXTCLOUD_ADMIN_PASSWORD=survey-password-1 \
    -e NEXTCLOUD_TRUSTED_DOMAINS=localhost \
    "$REG/library/nextcloud:latest"

docker run -d --name survey-nginx -p 8083:80 \
    -v "$DIR/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
    "$REG/library/nginx:latest" \
    sh -c 'mkdir -p /dav && chown nginx:nginx /dav && exec nginx -g "daemon off;"'

docker run -d --name survey-rclone -p 8084:8080 \
    "$REG/rclone/rclone:latest" \
    serve webdav /data --addr :8080 --etag-hash auto
