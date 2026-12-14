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
function stage() {
  assert(
    specs.length,
    "Use node release.mjs prepare node@x.y.z [go@x.y.z] [sqlite3@x.y.z]",
  );
  const doc = fs.existsSync(file)
    ? verified(fs.readFileSync(file))
    : { schema: 1, revision: 0, platforms: {} };
  const key = crypto.createPrivateKey(
    fs.readFileSync(
      process.env.ASTERISK_SIGNING_KEY ||
        join(homedir(), ".asterisk-runtime-publisher", "signing.pem"),
    ),
  );
  assert(crypto.createPublicKey(key).equals(crypto.createPublicKey(pub)));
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
  else if (mode === "publish") publish();
  else throw Error("Expected prepare or publish");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
