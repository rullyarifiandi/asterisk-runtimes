import fs from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import crypto from "node:crypto";
import { execFileSync as exec } from "node:child_process";
import assert from "node:assert/strict";
const [mode, ...specs] = process.argv.slice(2);
const pub = fs.readFileSync("publisher.pem");
const file = "catalog.json";
const read = (url) =>
  exec(
    "curl",
    [
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
      "-fsSL",
      "--max-time",
      "60",
      "--retry",
      "2",
      url,
    ],
    { encoding: "utf8", maxBuffer: 16e6 },
  );
const dir = fs.mkdtempSync(join(tmpdir(), "runtime-release-"));
const digest = (bytes, alg = "sha256") =>
  crypto.createHash(alg).update(bytes).digest("hex");
const payload = ({ schema, revision, platforms }) =>
  Buffer.from(JSON.stringify({ schema, revision, platforms }));
function verified(raw) {
  const doc = JSON.parse(raw);
  assert(
    doc.schema === 1 &&
      crypto.verify(
        null,
        payload(doc),
        pub,
        Buffer.from(doc.signature, "base64"),
      ),
    "Invalid signature",
  );
  return doc;
}
function retrieve(url, out) {
  assert(
    /^https:\/\/(nodejs\.org\/dist|go\.dev\/dl|www\.sqlite\.org\/\d{4})\/[a-zA-Z0-9./_-]+$/.test(
      url,
    ),
  );
  exec(
    "curl",
    [
      "--proto",
      "=https",
      "--proto-redir",
      "=https",
      "-fsSL",
      "--max-time",
      "180",
      "--retry",
      "2",
      "-o",
      out,
      url,
    ],
    { stdio: "inherit" },
  );
  return fs.readFileSync(out);
}
function signingKey() {
  const key = crypto.createPrivateKey(
    fs.readFileSync(
      process.env.ASTERISK_SIGNING_KEY ||
        join(homedir(), ".asterisk-runtime-publisher", "signing.pem"),
    ),
  );
  assert(crypto.createPublicKey(key).equals(crypto.createPublicKey(pub)));
  return key;
}
function stage() {
  assert(
    specs.length,
    "Use node release.mjs prepare node@x.y.z [go@x.y.z] [sqlite3@x.y.z]",
  );
  const doc = fs.existsSync(file)
    ? verified(fs.readFileSync(file))
    : { schema: 1, revision: 0, platforms: {} };
  const key = signingKey();
  assert(Date.now() > doc.revision);
  doc.revision = Date.now();
  const tag = "runtime-" + doc.revision;
  for (const spec of specs) {
    const [id, version] = spec.split("@");
    assert(/^(node|go|sqlite3)@\d+\.\d+\.\d+$/.test(spec));
    const base = "https://nodejs.org/dist/v" + version + "/";
    const metadata =
      id === "node"
        ? read(base + "SHASUMS256.txt")
        : id === "go"
          ? JSON.parse(read("https://go.dev/dl/?mode=json&include=all")).find(
              (v) => v.version === "go" + version,
            ).files
          : read("https://www.sqlite.org/download.html");
    for (const platform of ["darwin-arm64", "linux-x64", "win32-x64"]) {
      const win = platform === "win32-x64",
        ext = win || id === "sqlite3" ? ".zip" : ".tar.gz";
      const versions = ((doc.platforms[platform] ??= {})[id] ??= []);
      assert(
        !versions.some((v) => v.version === version),
        "Version already published",
      );
      let url, expected, path;
      if (id === "node") {
        const name =
          "node-v" + version + "-" + platform.replace("win32", "win");
        const file = name + ext;
        url = base + file;
        path = name + (win ? "/node.exe" : "/bin/node");
        expected = metadata
          .split("\n")
          .find((l) => l.trim().endsWith(" " + file))
          .split(/\s+/)[0];
      } else if (id === "go") {
        const entry = metadata.find(
          (v) =>
            v.kind === "archive" &&
            v.os === platform.split("-")[0].replace("win32", "windows") &&
            v.arch === (platform.endsWith("x64") ? "amd64" : "arm64"),
        );
        url = "https://go.dev/dl/" + entry.filename;
        expected = entry.sha256;
        path = "go/bin/go" + (win ? ".exe" : "");
      } else {
        const prefix =
          "sqlite-tools-" +
          platform.replace("darwin", "osx").replace("win32", "win") +
          "-";
        const row = metadata
          .split("\n")
          .map((l) => l.trim().split(","))
          .find(
            (r) =>
              r[0] === "PRODUCT" &&
              r[1] === version &&
              r[2].includes("/" + prefix),
          );
        url = "https://www.sqlite.org/" + row[2];
        expected = row[4];
        path = "sqlite3" + (win ? ".exe" : "");
      }
      const filename = id + "-" + version + ext,
        out = join(dir, platform + "-" + filename);
      const data = retrieve(url, out);
      assert.equal(
        digest(data, id === "sqlite3" ? "sha3-256" : "sha256"),
        expected,
      );
      const list = exec("tar", ["tf", out], {
        encoding: "utf8",
        maxBuffer: 16e6,
      }).split("\n");
      assert(list.includes(path), path);
      if (id !== "sqlite3")
        assert(list.some((f) => /^[^/]+\/LICENSE$/.test(f)));
      versions.unshift({
        version,
        filename,
        path,
        sha256: digest(data),
        size: data.length,
        tag,
        url,
      });
      console.log(platform, id, version, "verified");
    }
  }
  doc.signature = crypto.sign(null, payload(doc), key).toString("base64");
  fs.writeFileSync(file + ".tmp", JSON.stringify(doc, null, 2) + "\n");
  fs.renameSync(file + ".tmp", file);
  console.log("Tag", tag);
}
const inventoryFile = "staged.json";
const reviewed = new Set(
  "adminer caddy cloudflared codex composer ftp gh git httpd mailpit mariadb memcached mercure minio mkcert mongo-express mongodb mysql nginx npm ollama pgtools php phpmyadmin phpunit pie pnpm postgresql@17 python3 redis rust silo valkey wp yarn".split(
    " ",
  ),
);
function fingerprint(filename) {
  const hash = crypto.createHash("sha256"),
    buf = Buffer.allocUnsafe(2 ** 20);
  const fd = fs.openSync(filename, "r");
  let size = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf);
      if (!n) break;
      hash.update(buf.subarray(0, n));
      size += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  assert(size > 0 && size < 2 ** 31);
  return { size, sha256: hash.digest("hex") };
}
function expectedAssets(doc, inventory) {
  const { tag, sources, signature } = inventory;
  assert.equal(tag, "runtime-" + doc.revision);
  assert(
    crypto.verify(
      null,
      Buffer.from(JSON.stringify({ tag, sources })),
      pub,
      Buffer.from(signature, "base64"),
    ),
    "Invalid source signature",
  );
  const required = new Set(["sources-native.tar"]);
  const expected = new Map();
  for (const [platform, entries] of Object.entries(doc.platforms)) {
    for (const [id, versions] of Object.entries(entries)) {
      for (const v of versions.filter((item) => item.tag === tag)) {
        assert(reviewed.has(id) && platform === "darwin-arm64");
        assert(
          id !== "mongodb" && (id !== "redis" || /^8\./.test(v.version)),
          "Source-available runtime excluded by policy",
        );
        const version = v.version.replace(/^v/, "").replace(/-ast[0-9]+$/, "");
        const base = id.split("@")[0];
        if (["minio", "silo", "mercure", "ollama"].includes(id))
          required.add("sources-go-modules.tar");
        if (id === "rust") required.add("sources-rust-" + version + ".tar.xz");
        if (
          [
            "postgresql",
            "mariadb",
            "mysql",
            "phpmyadmin",
            "mongodb",
            "redis",
          ].includes(base)
        ) {
          const ext =
            base === "postgresql"
              ? "tar"
              : base === "phpmyadmin"
                ? "tar.xz"
                : "tar.gz";
          required.add("sources-" + base + "-" + version + "." + ext);
        }
        const asset = platform + "-" + v.filename;
        assert(!expected.has(asset));
        expected.set(asset, v);
      }
    }
  }
  assert(expected.size);
  assert.deepEqual(
    Object.keys(sources).sort(),
    [...required].sort(),
    "Missing or unexpected source archives",
  );
  for (const [name, value] of Object.entries(sources))
    expected.set(name, value);
  return expected;
}
function stageAssets() {
  const [folder, rows, tag] = specs;
  assert(
    specs.length === 3 && /^runtime-\d{13}$/.test(tag),
    "Use prepare-assets <folder> <rows.json> <runtime-tag>",
  );
  const doc = verified(fs.readFileSync(file));
  const revision = Number(tag.slice(8));
  assert(revision > doc.revision && revision <= Date.now());
  doc.revision = revision;
  const key = signingKey();
  const packages = JSON.parse(fs.readFileSync(rows));
  for (const [platform, entries] of Object.entries(packages)) {
    assert.equal(platform, "darwin-arm64");
    for (const [id, list] of Object.entries(entries)) {
      assert(reviewed.has(id), id);
      const versions = (doc.platforms[platform][id] ??= []);
      const fresh = [];
      for (const { filename, version, path, url } of list) {
        assert(typeof version === "string" && version.length <= 91);
        const format =
          id === "python3"
            ? /^\d{8}-ast[1-9]\d*$/
            : id === "mongo-express"
              ? /^\d+\.\d+\.\d+(?:-rc-\d+)?-ast[1-9]\d*$/
              : /^v?\d+(?:\.\d+)+-ast[1-9]\d*$/;
        assert(format.test(version), version);
        assert(
          id !== "mongodb" && (id !== "redis" || /^8\./.test(version)),
          "Source-available runtime excluded by policy",
        );
        assert.equal(filename, id + "-" + version + ".tar.gz");
        assert(
          ![...versions, ...fresh].some((v) => v.version === version),
          "Duplicate version",
        );
        assert(
          /^[a-zA-Z0-9._+@/-]+$/.test(path) &&
            path.split("/").every((p) => p && p !== "." && p !== ".."),
        );
        const origin = new URL(url);
        assert(
          origin.protocol === "https:" &&
            !origin.username &&
            !origin.password &&
            !origin.search &&
            !origin.hash,
        );
        const local = join(folder, platform + "-" + filename);
        const files = exec("tar", ["tf", local], {
          encoding: "utf8",
          maxBuffer: 16e6,
        }).split("\n");
        assert(
          files.includes(path) &&
            files.includes("ASTERISK-NOTICES/DISTRIBUTION.txt"),
          filename,
        );
        assert(
          files.every(
            (p) => !p.startsWith("/") && !p.split("/").includes(".."),
          ),
        );
        fresh.push({
          version,
          filename,
          path,
          ...fingerprint(local),
          tag,
          url,
        });
      }
      versions.unshift(...fresh);
    }
  }
  const sources = Object.fromEntries(
    fs
      .readdirSync(folder)
      .filter((f) => f.startsWith("sources-"))
      .sort()
      .map((f) => [f, fingerprint(join(folder, f))]),
  );
  const inventory = {
    tag,
    sources,
    signature: crypto
      .sign(null, Buffer.from(JSON.stringify({ tag, sources })), key)
      .toString("base64"),
  };
  const assets = expectedAssets(doc, inventory);
  assert.deepEqual([...assets.keys()].sort(), fs.readdirSync(folder).sort());
  doc.signature = crypto.sign(null, payload(doc), key).toString("base64");
  for (const [name, data] of [
    [inventoryFile, inventory],
    [file, doc],
  ]) {
    fs.writeFileSync(name + ".tmp", JSON.stringify(data, null, 2) + "\n");
    fs.renameSync(name + ".tmp", name);
  }
  console.log(tag, assets.size, "assets signed");
}
function checkDraft(doc, inventory, gh) {
  const assets = expectedAssets(doc, inventory);
  for (const name of [file, inventoryFile]) assets.set(name, fingerprint(name));
  const draft = JSON.parse(
    gh("release", "view", inventory.tag, "--json", "isDraft,assets"),
  );
  assert(draft.isDraft);
  assert.equal(draft.assets.length, assets.size);
  for (const { name, state, size, digest } of draft.assets) {
    const wanted = assets.get(name);
    assert(wanted && state === "uploaded", name);
    assert.equal(size, wanted.size, name);
    assert.equal(digest, "sha256:" + wanted.sha256, name);
    assets.delete(name);
  }
  assert.equal(assets.size, 0);
  console.log("Verified draft", inventory.tag, draft.assets.length, "assets");
}
function publish() {
  const doc = verified(fs.readFileSync(file)),
    tag = "runtime-" + doc.revision;
  assert.equal(process.env.GITHUB_REF_NAME, tag);
  const gh = (...args) => exec("gh", args, { encoding: "utf8" });
  const previous = JSON.parse(
    gh(
      "release",
      "list",
      "--exclude-drafts",
      "--exclude-pre-releases",
      "--json",
      "tagName,isLatest",
    ),
  ).find((r) => r.isLatest);
  if (previous) {
    const old = verified(
      gh("release", "download", previous.tagName, "-p", file, "-O", "-"),
    );
    assert(old.revision < doc.revision);
    for (const [platform, entries] of Object.entries(old.platforms))
      for (const [id, versions] of Object.entries(entries))
        for (const v of versions)
          assert.deepEqual(
            doc.platforms[platform][id].find((n) => n.version === v.version),
            v,
          );
  }
  const inventory = fs.existsSync(inventoryFile)
    ? JSON.parse(fs.readFileSync(inventoryFile))
    : null;
  if (inventory?.tag === tag) {
    checkDraft(doc, inventory, gh);
    if (mode === "publish")
      console.log(
        gh("release", "edit", tag, "--verify-tag", "--draft=false", "--latest"),
      );
    return;
  }
  assert(mode !== "check-draft", "Expected a signed inventory for this tag");
  const assets = [];
  for (const [platform, entries] of Object.entries(doc.platforms))
    for (const versions of Object.values(entries))
      for (const v of versions) {
        if (v.tag !== tag) continue;
        const asset = join(dir, platform + "-" + v.filename);
        const data = retrieve(v.url, asset);
        assert.equal(digest(data), v.sha256);
        assert.equal(data.length, v.size);
        assets.push(asset);
      }
  assert(assets.length > 0);
  console.log(
    gh(
      "release",
      "create",
      tag,
      "--verify-tag",
      "--latest",
      "--title",
      "Asterisk runtimes " + tag,
      "--notes",
      "Official archives with upstream notices. See catalog.json for versions, source URLs and checksums.",
      file,
      ...assets,
    ),
  );
}
try {
  if (mode === "prepare") stage();
  else if (mode === "prepare-assets") stageAssets();
  else if (mode === "publish" || mode === "check-draft") publish();
  else throw Error("Expected prepare, prepare-assets, check-draft or publish");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
