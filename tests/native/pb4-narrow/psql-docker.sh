#!/usr/bin/env bash
set -euo pipefail
: "${PG_CONTAINER:?PG_CONTAINER must identify the disposable CI PostgreSQL container}"
args=()
input_file=''
while (($#)); do
  if [[ "$1" == '-f' ]]; then
    shift
    (($#)) || { echo 'Missing fixture SQL path' >&2; exit 2; }
    input_file="$1"
  else
    args+=("$1")
  fi
  shift
done
if [[ -n "$input_file" ]]; then
  docker exec -i -e PGPASSWORD "$PG_CONTAINER" psql "${args[@]}" < "$input_file"
else
  docker exec -i -e PGPASSWORD "$PG_CONTAINER" psql "${args[@]}"
fi
