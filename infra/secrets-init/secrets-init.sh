#!/bin/sh
# The only secret generator (plan D38). Runs as root in the alpine `secrets-init` service:
#   /secrets    bind mount of ./.secrets
#   /owner-ref  read-only bind mount of ./scripts; its uid:gid is the owner of the clone
# 1. Write each of the six master files (mode 0600) only if it is missing.
# 2. Rebuild one folder per consumer with only the files it needs (mode 0444).
# 3. chown -R /secrets to the owner of /owner-ref (DV_UID / DV_GID override when set).
set -eu
umask 077

SECRETS=/secrets
OWNER_REF=/owner-ref

generate() {
  name=$1
  length=$2
  alphabet=$3
  file="$SECRETS/$name"
  if [ -e "$file" ]; then
    return 0
  fi
  tmp="$file.tmp"
  tr -dc "$alphabet" </dev/urandom | head -c "$length" >"$tmp"
  if [ "$(wc -c <"$tmp")" -ne "$length" ]; then
    rm -f "$tmp"
    echo "secrets-init: could not generate $name" >&2
    exit 1
  fi
  chmod 0600 "$tmp"
  mv "$tmp" "$file"
}

copy_to() {
  consumer=$1
  shift
  dir="$SECRETS/$consumer"
  rm -rf "$dir"
  mkdir -m 0755 "$dir"
  for name in "$@"; do
    cp "$SECRETS/$name" "$dir/$name"
    chmod 0444 "$dir/$name"
  done
}

mkdir -p "$SECRETS"
chmod 0755 "$SECRETS"

generate pg_password 48 'A-Za-z0-9'
generate webhook_secret 48 'A-Za-z0-9'
generate mockpay_api_key 48 'A-Za-z0-9'
generate mockpay_dev_key 48 'A-Za-z0-9'
generate cookie_secret 48 'A-Za-z0-9'
generate demo_password 24 'A-Z2-7'

copy_to backend webhook_secret mockpay_api_key cookie_secret pg_password
copy_to migrate pg_password demo_password
copy_to mock-pay webhook_secret mockpay_api_key mockpay_dev_key
copy_to proof mockpay_dev_key demo_password pg_password
copy_to postgres pg_password

uid=${DV_UID:-}
gid=${DV_GID:-}
if [ -z "$uid" ]; then
  uid=$(stat -c %u "$OWNER_REF")
fi
if [ -z "$gid" ]; then
  gid=$(stat -c %g "$OWNER_REF")
fi
chown -R "$uid:$gid" "$SECRETS"
