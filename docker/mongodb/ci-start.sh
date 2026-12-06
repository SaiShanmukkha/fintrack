#!/usr/bin/env bash
set -euo pipefail

container_name=fintrack-ci-mongodb

docker run --detach \
  --name "$container_name" \
  --publish 27017:27017 \
  mongo:8.0 \
  mongod --replSet rs0 --bind_ip_all

cleanup() {
  docker logs "$container_name" || true
}
trap cleanup ERR

mongo_ready=false
for attempt in $(seq 1 60); do
  if docker exec "$container_name" mongosh --quiet --eval 'db.adminCommand({ ping: 1 }).ok' | grep -q '^1$'; then
    mongo_ready=true
    break
  fi
  sleep 2
done

if [[ "$mongo_ready" != true ]]; then
  echo "MongoDB did not become ready within 120 seconds." >&2
  exit 1
fi

docker exec "$container_name" mongosh --quiet --eval \
  'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "localhost:27017" }] })'

for attempt in $(seq 1 60); do
  if docker exec "$container_name" mongosh --quiet --eval \
    'db.adminCommand({ hello: 1 }).isWritablePrimary' | grep -q '^true$'; then
    exit 0
  fi
  sleep 2
done

echo "MongoDB replica set did not become writable within 120 seconds." >&2
exit 1
