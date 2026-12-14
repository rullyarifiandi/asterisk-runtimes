import fs from "node:fs";
import { join, dirname } from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const key = fs.readFileSync("publisher.pem"),
  platform = process.platform + "-" + process.arch;
const win = process.platform === "win32",
  suffix = win ? ".exe" : "";
const read = (file) => {
  const { signature, ...data } = JSON.parse(fs.readFileSync(file));
  assert(
    crypto.verify(
      null,
      Buffer.from(JSON.stringify(data)),
      key,
      Buffer.from(signature, "base64"),
    ),
  );
  return data;
};
const catalog = read("catalog.json"),
  extra = read("upstream-" + platform + ".json");
assert.equal(extra.platform, platform);
const root = fs.mkdtempSync(join(os.tmpdir(), "Asterisk runtime "));
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 35000,
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  });
const done = new Map();
async function install(id, row) {
  const url = row.tag
    ? "https://github.com/rullyarifiandi/asterisk-runtimes/releases/download/" +
      row.tag +
      "/" +
      platform +
      "-" +
      row.filename
    : row.url;
  assert.match(
    url,
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/download\//,
  );
  if (!done.has(url))
    done.set(
      url,
      (async () => {
        const dir = fs.mkdtempSync(join(root, "bin-")),
          file = join(dir, "archive");
        const res = await fetch(url, { signal: AbortSignal.timeout(150000) });
        assert(res.ok, id + " HTTP " + res.status);
        const bytes = Buffer.from(await res.arrayBuffer());
        assert.equal(
          crypto.createHash("sha256").update(bytes).digest("hex"),
          row.sha256,
        );
        fs.writeFileSync(file, bytes);
        if (/\.(zip|tar.gz|tgz)$/.test(url)) {
          const tool = url.endsWith(".zip") && !win ? "unzip" : "tar";
          run(
            tool,
            tool === "tar" ? ["-xf", file, "-C", dir] : ["-q", file, "-d", dir],
            { timeout: 90000 },
          );
        } else fs.renameSync(file, join(dir, row.path));
        return dir;
      })(),
    );
  const bin = join(await done.get(url), row.path);
  assert(fs.statSync(bin).isFile());
  fs.chmodSync(bin, 0o755);
  return bin;
}
function pg(bin) {
  const sibling = (name) => join(dirname(bin), name + suffix);
  const dir = fs.mkdtempSync(join(root, "database-"));
  const opts = ["-D", dir];
  run(sibling("initdb"), [
    ...opts,
    "--locale=C",
    "-E",
    "UTF8",
    "-U",
    "runner",
    "-A",
    "trust",
  ]);
  const ctl = (args) => run(sibling("pg_ctl"), [...opts, ...args]);
  ctl([
    "-l",
    join(dir, "server.log"),
    "-o",
    "-h 127.0.0.1 -p 39874" + (win ? "" : " -k ''"),
    "-w",
    "start",
  ]);
  try {
    assert.equal(
      run(sibling("psql"), [
        "-h",
        "127.0.0.1",
        "-p",
        "39874",
        "-U",
        "runner",
        "-d",
        "postgres",
        "-Atc",
        "SELECT 42",
      ]).trim(),
      "42",
    );
  } finally {
    ctl(["-m", "fast", "-w", "stop"]);
  }
}
const jobs = [];
for (const [id, list] of Object.entries({
  ...catalog.platforms[platform],
  ...extra.packages,
})) {
  for (const row of list.slice(
    0,
    ["php", "postgresql@17", "node"].includes(id) ? list.length : 1,
  )) {
    jobs.push(async () => {
      try {
        const bin = await install(id, row);
        if (id === "postgresql@17") pg(bin);
        else if (["adminer", "wp", "pie", "composer"].includes(id)) {
          const php = await install("php", extra.packages.php[0]);
          run(join(dirname(php), "php" + suffix), ["-l", bin]);
        } else {
          const flag =
            {
              go: "version",
              caddy: "version",
              frankenphp: "version",
              mercure: "version",
              mailpit: "version",
              silo: "version",
              sqlite3: "-version",
              mkcert: "-version",
              php: "-v",
            }[id] || "--version";
          run(bin, [flag]);
          if (id === "php")
            assert.equal(
              run(join(dirname(bin), "php" + suffix), [
                "-r",
                "echo PHP_VERSION;",
              ]).trim(),
              row.version,
            );
        }
        console.log("PASS", id, row.version);
      } catch (err) {
        console.error("FAIL", id, row.version, err.message.slice(0, 480));
        process.exitCode = 1;
      }
    });
  }
}
for (const job of jobs) await job();
