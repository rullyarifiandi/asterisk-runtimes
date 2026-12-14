# Asterisk runtime catalog

Open **Settings → Environment → Runtime registry** in Asterisk Desktop and use this repository's HTTPS URL in the GitHub Releases field. The [latest signed catalog](https://github.com/rullyarifiandi/asterisk-runtimes/releases/latest/download/catalog.json) lists versions by platform. New releases include only new archives. Older entries keep their original release tags.

Node.js, Go and SQLite are unchanged upstream archives. Versions ending in `-astN` are independent Asterisk builds or repacks. The signed catalog records package filenames, upstream references, release tags and SHA-256 digests. The public key in `publisher.pem` lets clients verify signatures. The signing key stays with the publisher. See the license and third-party notices inside the [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) and [Go](https://go.dev/LICENSE) archives and [SQLite's public domain statement](https://www.sqlite.org/copyright.html). This project is independent of the upstream projects.

See the [runtime license review](./LICENSE-AUDIT.md) and [archive inventory](./license-inventory.csv) for distribution decisions.

## Publish an update

The maintainer needs Node.js, curl, tar, Git and the matching local Ed25519 key. Set ASTERISK_SIGNING_KEY to its file path if using a custom location. Keep private keys off GitHub. Use a clean checkout of the latest main after the preceding release succeeds.

Run the following with one or more new upstream versions, for example node@x.y.z, go@x.y.z or sqlite3@x.y.z. SQLite must be listed on the upstream download page.

```sh
node release.mjs prepare node@x.y.z
git diff -- catalog.json
git add catalog.json
git commit -m "Add Node.js x.y.z"
tag="runtime-$(node -p 'require("./catalog.json").revision')"
git tag "$tag"
git push --atomic origin main "$tag"
```

The publisher checks upstream digests, retains previous versions, and signs the catalog locally. A runtime tag starts GitHub Actions. The workflow verifies the signature, compares older entries and downloads new archives again to verify every digest before publishing. A normal branch push leaves the live list unchanged. Keep all referenced releases available.

## macOS Apple Silicon packages

Open the [macOS release](https://github.com/rullyarifiandi/asterisk-runtimes/releases/tag/runtime-1797255215944) to download any of the following archives or sources individually, free of charge. Each project keeps its own license. Consult the licenses in the package, including `ASTERISK-NOTICES`, before redistributing it or providing hosted services.

| Packages | Sources and distribution notes |
| --- | --- |
| PostgreSQL 17.12 with pgvector 0.8.7, PostGIS 3.5.6 and companion extensions | `sources-postgresql-17.12.tar` contains sources, patches, build files and the upstream manifest for the Postgres.app 3.0 build. Enable extensions separately for each database. |
| MySQL Community 8.4.13, MariaDB 11.8.3 and phpMyAdmin 5.2.3 | Download the matching `sources-<name>-<version>` archive. For MariaDB also download `sources-native.tar` for dependencies, build scripts and the installation path fix. |
| Redis 7.4.2 and MongoDB Community 7.0.14 | Distributed under SSPL v1. Each has a matching source archive. Redis build instructions are in `sources-native.tar`. Review section 13 before offering either product as a service. |
| Git, PHP, Nginx, Apache HTTP Server, Valkey and Memcached | `sources-native.tar` includes sources and build scripts. Memcached packages include libevent notices. |
| Caddy, Mailpit, cloudflared, GitHub CLI, mkcert and rclone (FTP) | Includes notices for Go dependencies. See the modules folder in `sources-native.tar` for MPL sources. |
| Composer, PHPUnit, Adminer, Codex CLI, pnpm and Yarn | See the included notices and upstream references. Adminer uses its Apache 2.0 option. Additional sources are in `sources-native.tar`. |

This product includes PHP software, freely available from <http://www.php.net/software/>. This software is based in part on the work of the Independent JPEG Group. The PL/pgSQL debugger API is copyright 2004–2024 EnterpriseDB Corporation under the [Artistic License 2.0](https://opensource.org/license/artistic-2-0). Its source and README are in the PostgreSQL source archive.

### Additional developer tools and services

The [next Apple Silicon release](https://github.com/rullyarifiandi/asterisk-runtimes/releases/tag/runtime-1797256738134) adds the following eleven packages. Download source assets from the same tag as the binary. The release's signed `staged.json` lists their digests. Licenses are included with each package, including in `ASTERISK-NOTICES`. All programs retain their original terms.

| Package | Distribution details |
| --- | --- |
| PostgreSQL CLI 17.12 | The `pgtools` package includes pg_dump, pg_restore, psql and other clients with their runtime libraries from Postgres.app 3.0. See the [PostgreSQL source archive](https://github.com/rullyarifiandi/asterisk-runtimes/releases/download/runtime-1797255215944/sources-postgresql-17.12.tar). |
| Python 3.13.18 | The version identifier uses the python-build-standalone release date 20261211. CPython, pip and dependency licenses are included. This portable interpreter does not install a system Python framework. |
| Rust 1.100.1 | Includes rustc, Cargo and the standard library. The source archive is `sources-rust-1.100.1.tar.xz`. See share/doc/rust and share/doc/cargo for component notices. |
| npm 12.2.3 | Standard npm distribution with a separate launcher. Get [the standard package](https://registry.npmjs.org/npm/-/npm-12.2.3.tgz) or extract npm.tgz from `sources-native.tar`. Requires Node.js. |
| WP-CLI 3.0.1 and PIE 1.6.4 | PHP command line programs. `sources-native.tar` contains the projects, dependency sources and php-sources.json. |
| Mongo Express 1.1.0-rc-4 | Release candidate with bundled dependencies. Requires Node.js and MongoDB. Project source in `sources-native.tar`. |
| Mercure 1.1.8, MinIO 2025-10-15 and Silo 2026-12-07 | Independent AGPL services. Retain the notices and review the network and source provisions before deploying or redistributing. For source download both `sources-native.tar` and `sources-go-modules.tar`. The latter contains build information and module archives verified against the binary module lists. |
| Ollama 0.40.22 | CLI and native libraries. No model weights. See the included notices and both Go source assets above. |

## Publish a reviewed build

Review redistribution rights, sources, notices and dependencies for each version. Place only the reviewed archives in a dedicated directory. Use a separate JSON file with the same platform, package and version arrays as `catalog.json` under `platforms`. Each input row needs `version`, `filename`, `path` and the HTTPS upstream `url`. Include a distribution notice in each package. The publisher accepts only the reviewed package names and platform listed in the script.

Generate a fresh tag before packaging if a distribution notice links to the release. With GitHub CLI authenticated, run the following from the repository root.

```sh
tag="runtime-$(node -p 'Date.now()')"
node release.mjs prepare-assets /path/to/archives /path/to/rows.json "$tag"
gh release create "$tag" --draft --target main --title "Asterisk runtimes" --notes-file /path/to/notes.md
gh release upload "$tag" /path/to/archives/* catalog.json staged.json
GITHUB_REF_NAME="$tag" node release.mjs check-draft
git diff -- catalog.json
git add catalog.json staged.json
git commit -m "Add reviewed runtime packages"
git tag "$tag"
git push --atomic origin main "$tag"
```

The inventory in `staged.json` signs source archive sizes and SHA-256 digests. GitHub Actions checks both signatures, version history and the exact draft asset set against GitHub's reported sizes and digests before publication. These checks verify the files selected by the maintainer. Each package still needs a license review and a smoke test. Retain source assets alongside the binaries for as long as they are distributed.

## Additional macOS arm64 versions

Desktop 0.7.2 verifies [upstream.json](./upstream.json) on main with the pinned publisher key. Both catalogs use GitHub Releases for downloads. Some packages such as Bun, Deno, Meilisearch Community, FrankenPHP and RustFS download directly from their projects on GitHub. The client excludes SSPL entries in the historical archive catalog. Older clients may still have prior sources configured.

The latest runtime release adds 25 Apple Silicon builds across PHP, Apache HTTP Server, nginx, Memcached, Redis, Valkey and Git. See sources-native.tar for source archives and build instructions, plus the matching sources-redis archives for Redis. Back up databases before switching versions. Separate PostgreSQL major versions use separate clusters and require an explicit data migration.

## Windows and Linux x64

Asterisk Desktop 0.7.2 for Windows x64 and Linux x64 uses a separate signed supplemental catalog per platform. Both use the existing Node.js, Go and SQLite release assets. Additional downloads come directly from project or community release pages on GitHub. The endpoint, executable path, version, digest and platform are signed. Each app also includes a copy of its index for offline listing.

| Target | Index | Packages including the three shared runtimes | Version entries |
| --- | --- | --- | --- |
| Windows x64 | [win32-x64](./upstream-win32-x64.json) | 25 | 126 |
| Linux x64 | [linux-x64](./upstream-linux-x64.json) | 25 | 128 |

The Windows PHP build includes CGI and CLI. Linux PHP uses the CLI and built-in development server. Sites with PHP-FPM need a separate FastCGI installation. PostgreSQL uses separate data directories by major version. Check extensions before migrating. The PostgreSQL archive also supplies the optional CLI tools. Node includes npm.

[Native checks](https://github.com/rullyarifiandi/asterisk-runtimes/actions/workflows/platforms.yml) verify both signatures and download checksums on Windows Server 2025 and Ubuntu 24.04. They exercise all listed PHP, PostgreSQL server and Node versions and the first listed version of each other package. Service probes check local HTTP responses, PostgreSQL executes a query, and the PHP scripts are syntax checked. These checks cover the selected release files independently of the desktop installer and GUI.
