# Runtime distribution review, 14 December 2026

Scope covers five public releases through [runtime-1797258015538](https://github.com/rullyarifiandi/asterisk-runtimes/releases/tag/runtime-1797258015538). See the [per-archive inventory](./license-inventory.csv) and [source guide](./README.md#macos-apple-silicon-packages).

* All 73 runtime archives matched the signed catalog and GitHub asset sizes and SHA-256 digests. Archive contents were inspected from matching local copies or release downloads. 70 archives contained paths matching license, copying, copyright or notice. The three remaining archives are [SQLite](https://www.sqlite.org/copyright.html) tools. SQLite declares its core public domain.
* The 15 source assets across three releases matched their signed inventories by size and GitHub digest. Retain these archives with the corresponding binaries. Build scripts and dependency sources may span multiple archives.
* Desktop 0.7.2 limits downloads to GitHub release assets. The signed supplemental index holds 138 version records for 24 projects. These are references to upstream releases. Their binary contents are outside the 73-archive count. The client filters overlapping versions.
* This is a distribution inventory and policy review. Filename matching cannot establish complete attribution, source reproducibility, or compliance of every dependency. Hosted services, app UI licenses, third-party accounts, model weights and commercial use need independent review.

## Decisions

| Runtime group | Distribution decision |
| --- | --- |
| MongoDB Community 7.0.14 and Redis 7.4.2 | The distribution notices specify [SSPL v1](https://www.mongodb.com/legal/licensing/server-side-public-license). [OSI classification](https://opensource.org/blog/the-sspl-is-not-an-open-source-license). Excluded from Desktop 0.7.2 downloads and new publication. Historical signed records, binaries and sources remain available. |
| Redis 8, MinIO, Mercure and Silo | AGPLv3 distribution. Maintain corresponding sources and review network terms for modified versions. See [Redis license options](https://redis.io/legal/licenses/). |
| Git, MySQL Community, MariaDB, phpMyAdmin and PostGIS | GPL obligations include source availability. PostgreSQL and pgvector have separate terms from PostGIS. Consult the corresponding package and extension notices. |
| PHP 8.4 and 8.6, Apache, nginx, Memcached, Valkey | Retain version-specific licenses, acknowledgements and library notices. Consult the PHP acknowledgement in the README. |
| Node.js, Go, Rust, Python, npm, pnpm and Yarn | Preserve bundled licenses for the toolchains, libraries, package managers and third-party code. |
| Cloudflared, Composer, Mailpit, Caddy, GitHub CLI, mkcert, PHPUnit, rclone, Codex CLI, Adminer, WP-CLI, PIE, Mongo Express, Ollama and PostgreSQL CLI | Retain upstream notices and bundled dependency terms. Binary distribution does not grant service or content rights. Mongo Express requires a separately provided MongoDB server. |
| [ngrok](https://ngrok.com/tos) and [Claude Code](https://github.com/anthropics/claude-code/blob/main/LICENSE.md) | Proprietary terms. Neither binary was in the published catalog. Removed from Desktop downloads. |
| [Meilisearch](https://github.com/meilisearch/meilisearch/blob/main/LICENSE) | Only upstream community assets are listed. Enterprise artifacts are excluded. |
| pgAdmin 4 and Typesense | Prior URLs used non-GitHub hosts. Excluded for download origin, without a conclusion about redistribution rights. |

For each new release, review exact versions, bundled libraries, attribution, corresponding source and upstream changes before signing. A GitHub URL and a valid signature alone do not establish redistribution rights.

## Supplemental x64 catalogs

The [Windows](./upstream-win32-x64.json) and [Linux](./upstream-linux-x64.json) indexes add signed GitHub release references only. No additional third-party archives are mirrored here. These supplement the previous archive inventory. In particular, [Windows PHP](https://github.com/shivammathur/php-builder-windows), [Linux PHP](https://github.com/publicala/php-ci-static) and [PostgreSQL](https://github.com/theseus-rs/postgresql-binaries) are community builds. Check their upstream licenses, bundled extensions, dependencies and distribution terms before repackaging. An automated smoke test checks operability and integrity, not redistribution rights.

## Supplemental components for 0.7.3

The [Windows v2](./upstream-win32-x64-v2.json) and [Linux v2](./upstream-linux-x64-v2.json) indexes reference both third-party GitHub release assets and [nine additional archives](https://github.com/rullyarifiandi/asterisk-runtimes/releases/tag/components-x64-20261214). The original inventory above covers earlier releases only. See [the new inventory](./components-x64.csv) for archive hashes.

| New archive | Materials retained |
| --- | --- |
| pgvector 0.8.7 Linux × 5 | [PostgreSQL License](https://github.com/pgvector/pgvector/blob/master/LICENSE), upstream notice and build recipe per PostgreSQL major. |
| Valkey 9.2.2 Linux | [BSD terms](https://github.com/valkey-io/valkey/blob/unstable/COPYING), source tree, build script and dependency notices. |
| Redis 8.12.2 Linux | [AGPLv3 option](https://redis.io/legal/licenses/), full matching source tree, build script and notices. |
| MinIO Windows | AGPLv3. The source tree, build details, dependency notices and additional Windows dependency sources are in the package. Retain the [shared Go module source archive](https://github.com/rullyarifiandi/asterisk-runtimes/releases/download/runtime-1797256738134/sources-go-modules.tar) alongside it. |
| Memcached 1.6.45 Windows | [Server](https://github.com/memcached/memcached/blob/master/COPYING) and [libevent](https://github.com/libevent/libevent/blob/release-2.1.12-stable/LICENSE) BSD notices, libevent workflow and provenance. Only the server executable is taken from the community build. |

PostGIS, Windows pgvector, Linux PHP-FPM and other community releases are linked directly. The PHP and JavaScript archives with a darwin-arm64 prefix reused here contain portable scripts. A signature confirms the selected bytes. It does not certify the publisher, dependencies or license compliance of third-party builds. Review any new redistribution separately. Preserve source availability and applicable notices when redistributing or modifying these programs.
