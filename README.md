# Asterisk runtime catalog

Open **Settings → Environment → Runtime registry** in Asterisk Desktop and use this repository's HTTPS URL in the GitHub Releases field. The [latest signed catalog](https://github.com/rullyarifiandi/asterisk-runtimes/releases/latest/download/catalog.json) lists versions by platform. New releases include only new archives. Older entries keep their original release tags.

Node.js, Go and SQLite are unchanged upstream archives. Versions ending in `-astN` are independent Asterisk builds or repacks. The signed catalog records package filenames, upstream references, release tags and SHA-256 digests. The public key in `publisher.pem` lets clients verify signatures. The signing key stays with the publisher. See the license and third-party notices inside the [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) and [Go](https://go.dev/LICENSE) archives and [SQLite's public domain statement](https://www.sqlite.org/copyright.html). This project is independent of the upstream projects.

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
