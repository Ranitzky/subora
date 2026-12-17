#!/bin/sh
set -eu
umask 077
if [ "$(id -u)" -ne 0 ]; then
    exec /app/subora "$@"
fi
uid=${PUID:-99}
gid=${PGID:-100}
for value in "$uid" "$gid"; do
    case "$value" in
        ''|0*|*[!0-9]*) echo "Expected positive numeric PUID/PGID" >&2; exit 1 ;;
    esac
    [ "$value" -le 2147483647 ] || exit 1
done
# Only prepare application-owned paths in the dedicated data mount.
prepare() {
    [ ! -L "$1" ] || { echo "Refusing symbolic link $1" >&2; exit 1; }
    if [ -f "$1" ]; then
        [ "$(stat -c %h "$1")" -eq 1 ] || exit 1
    else
        [ -d "$1" ] || exit 1
    fi
    if [ "$(stat -c '%u:%g' "$1")" != "$uid:$gid" ]; then
        chown -h "$uid:$gid" "$1"
    fi
    su-exec "$uid:$gid" chmod "$2" "$1"
}
prepare /data u+rwx
for dir in /data/icons /data/backups; do
    [ ! -L "$dir" ] || exit 1
    mkdir -p "$dir"
    prepare "$dir" 700
done
for file in /data/subora.db /data/subora.db-wal /data/subora.db-shm /data/subora.db-journal /data/.backup-key /data/icons/*.png /data/backups/*.subora; do
    [ ! -L "$file" ] || exit 1
    [ -e "$file" ] || continue
    [ -f "$file" ] || exit 1
    prepare "$file" 600
done
exec su-exec "$uid:$gid" /app/subora "$@"
