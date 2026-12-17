#!/bin/sh
set -eu
image=${1:-subora:test}
id=$(docker run --rm -d -e PUID=99 -e PGID=100 --security-opt no-new-privileges:true "$image")
trap 'docker stop "$id" >/dev/null' EXIT
for n in 1 2 3 4 5; do
    if docker exec "$id" wget -qO- http://127.0.0.1:7676/healthz | grep -q '^ok$'; then
        docker exec "$id" sh -ec 'test "$(stat -c %u:%g /data/subora.db)" = 99:100 && grep -q "^Uid:[[:space:]]*99[[:space:]]" /proc/1/status'
        exit 0
    fi
    sleep 1
done
docker logs "$id"
exit 1
