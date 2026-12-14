#!/usr/bin/env bash
set -euo pipefail
# Run on Ubuntu x86-64. Artifacts require publisher review before release.
base=$PWD
mkdir -p artifacts work
cd work
fetch() {
 local repo=$1 rev=$2 dir=$3
 mkdir -p "$dir"
 curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "https://github.com/$repo/archive/$rev.tar.gz" -o "$dir.tgz"
 tar xzf "$dir.tgz" -C "$dir" --strip-components=1
}
package() {
 cp "$base/build-linux.sh" "$1/BUILD.sh"
 tar czf "$base/artifacts/$1.tar.gz" -C "$1" .
}
case "$1" in
vector)
 fetch pgvector/pgvector f37c13f68b57d2c3472b2214fbcff699d6d34876 vector
 for v in 17.12 18.7 16.16 15.20 19.0; do
  hash=$(jq -r --arg v "$v" '.packages["postgresql@17"][] |select(.version==$v)|.sha256' ../upstream-linux-x64.json)
  url=$(jq -r --arg v "$v" '.packages["postgresql@17"][] |select(.version==$v)|.url' ../upstream-linux-x64.json)
  curl -fsSL --retry 3 "$url" -o pg.tar.gz
  echo "$hash  pg.tar.gz" | sha256sum -c -
  pg=$PWD/postgresql-$v.0-x86_64-unknown-linux-gnu
  tar xzf pg.tar.gz
  out=pgvector-0.8.7-pg${v%%.*}-linux-x64
  mkdir -p "$out/lib" "$out/share/extension"
  gcc -O2 -fPIC -shared -I"$pg/include/server" -I"$pg/include" vector/src/*.c -o "$out/lib/vector.so" -lm
  cp vector/sql/vector--*.sql vector/vector.control "$out/share/extension/"
  cp vector/sql/vector.sql "$out/share/extension/vector--0.8.7.sql"
  cp vector/LICENSE "$out/LICENSE.pgvector"
  cp -r "$out/lib" "$out/share" "$pg/"
  "$pg/bin/initdb" -D "$pg/data" -U runner -A trust --locale=C >/dev/null
  "$pg/bin/pg_ctl" -D "$pg/data" -l "$pg/log" -o "-h 127.0.0.1 -p 39942 -k ''" -w start
  "$pg/bin/psql" -p 39942 -h 127.0.0.1 -U runner -d postgres -v ON_ERROR_STOP=1 -c "CREATE EXTENSION vector; SELECT '[1,2]'::vector <-> '[4,6]'::vector;"
  "$pg/bin/pg_ctl" -D "$pg/data" -m fast -w stop
  package "$out"
 done
 ;;
redis|valkey)
 if [[ $1 = redis ]];then repo=redis/redis; v=8.12.2; rev=048c952b2e2625af56ed152431a18556804a322d
 else repo=valkey-io/valkey; v=9.2.2; rev=c949477343c6fcdd984530d905f8b73f35951da8; fi
 fetch "$repo" "$rev" source
 out=$1-$v-linux-x64
 mkdir -p "$out/bin"
 make -C source -j4 CFLAGS=-Wno-error=undef MALLOC=libc BUILD_TLS=no OPTIMIZATION=-O2 "$1-server" "$1-cli" >build.log 2>&1 || { tail -40 build.log;exit 1; }
 cp "source/src/$1-server" "source/src/$1-cli" "$out/bin/"
 strip "$out/bin/"*
 "$out/bin/$1-server" --version
 cp source.tgz "$out/SOURCE.tar.gz"
 find source -type f \( -iname 'COPYING*' -o -iname 'LICENSE*' -o -iname 'NOTICE*' \) -exec cp --parents '{}' "$out" \;
 echo "From https://github.com/$repo/tree/$rev. Original terms in source/. Redis 8 is distributed under AGPLv3. Run bash BUILD.sh $1 in a clean directory." > "$out/DISTRIBUTION.txt"
 package "$out"
 ;;
esac
