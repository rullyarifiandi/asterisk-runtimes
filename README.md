# Asterisk runtime catalog

Open **Settings → Environment → Runtime registry** in Asterisk Desktop and use this repository's HTTPS URL in the GitHub Releases field. The [latest signed catalog](https://github.com/rullyarifiandi/asterisk-runtimes/releases/latest/download/catalog.json) lists versions by platform. New releases include only new archives. Older entries keep their original release tags.

Each published file is an unchanged upstream archive. Original filenames, download URLs and SHA-256 digests are recorded in the signed catalog. See the license and third-party notices inside the [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) and [Go](https://go.dev/LICENSE) archives and [SQLite's public domain statement](https://www.sqlite.org/copyright.html). This project is independent of the upstream projects.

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
