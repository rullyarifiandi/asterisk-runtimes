import probe from "./probe.cjs";
import components from "./components.cjs";
import fs from "node:fs";
import { join, dirname } from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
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
  extra = read("upstream-" + platform + "-v2.json");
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
        run(
          win ? "curl.exe" : "curl",
          [
            "--retry",
            "3",
            "-fsSL",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "-o",
            file,
            url,
          ],
          { timeout: 300000 },
        );
        const hash = crypto.createHash("sha256");
        for await (const data of fs.createReadStream(file)) hash.update(data);
        assert.equal(hash.digest("hex"), row.sha256);
        if (/\.(zip|tar.gz|tgz|tar.zst)$/.test(url)) {
          const tool = url.endsWith(".zip") && !win ? "unzip" : "tar";
          run(
            tool,
            tool === "tar" ? ["-xf", file, "-C", dir] : ["-q", file, "-d", dir],
            { timeout: 300000 },
          );
          fs.unlinkSync(file);
        } else fs.renameSync(file, join(dir, row.path));
        if (id === "rust") components.rust(dir, row.version, process.platform);
        return dir;
      })(),
    );
  if (!row.path) return done.get(url);
  const bin = join(await done.get(url), row.path);
  for (const [name, sub] of Object.entries(row.extensions || {})) {
    const from = await install(name, sub);
    components.overlay(bin, name, from);
  }
  assert(fs.statSync(bin).isFile());
  fs.chmodSync(bin, 0o755);
  return bin;
}
let pgPort = 39874;
function pg(bin, row) {
  const port = String(pgPort++);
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
  const ctl = (args) =>
    run(sibling("pg_ctl"), [...opts, ...args], {
      stdio: "ignore",
      timeout: 45000,
      env: { ...process.env, ...components.projectionEnv(bin) },
    });
  try {
    ctl([
      "-l",
      join(dir, "server.log"),
      "-o",
      "-h 127.0.0.1 -p " + port + (win ? "" : " -k ''"),
      "-w",
      "start",
    ]);
  } catch (error) {
    const log = join(dir, "server.log");
    if (fs.existsSync(log))
      console.error(fs.readFileSync(log, "utf8").slice(-750));
    throw error;
  }
  try {
    const q = (sql) =>
      run(sibling("psql"), [
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        "127.0.0.1",
        "-p",
        port,
        "-U",
        "runner",
        "-d",
        "postgres",
        "-Atc",
        sql,
      ]).trim();
    if (row.extensions?.vector) {
      q("CREATE EXTENSION vector");
      assert.equal(q("SELECT '[1,2]'::vector <-> '[4,6]'::vector"), "5");
      console.log("VECTOR", row.version);
    }
    if (row.extensions?.postgis) {
      q("CREATE EXTENSION postgis");
      assert.equal(q("SELECT ST_AsText(ST_Point(10,20))"), "POINT(10 20)");
      assert.equal(
        q(
          "SELECT ST_SRID(ST_Transform(ST_SetSRID(ST_Point(10,20),4326),3857))",
        ),
        "3857",
      );
      console.log("POSTGIS", row.version);
    }
    assert.equal(
      run(sibling("psql"), [
        "-h",
        "127.0.0.1",
        "-p",
        port,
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
async function smoke(id, bin) {
  const port =
    39740 +
    [
      "php",
      "frankenphp",
      "meilisearch",
      "mailpit",
      "rustfs",
      "silo",
      "caddy",
    ].indexOf(id) *
      4;
  const addr = "127.0.0.1:" + port,
    consoleAddr = "127.0.0.1:" + (port + 1),
    dir = fs.mkdtempSync(join(root, "www-"));
  const commands = {
    php: ["-S", addr, "-t", dir],
    frankenphp: ["php-server", "--listen", addr, "--root", dir],
    caddy: ["file-server", "--listen", addr, "--root", dir],
    meilisearch: ["--http-addr", addr, "--db-path", join(dir, "index")],
    mailpit: [
      "--listen",
      addr,
      "--smtp",
      consoleAddr,
      "--disable-version-check",
    ],
    rustfs: ["--address", addr, "--console-address", consoleAddr, "."],
    minio: ["server", dir, "--address", addr, "--console-address", consoleAddr],
    silo: ["server", dir, "--address", addr, "--console-address", consoleAddr],
  };
  if (!commands[id]) return;
  fs.writeFileSync(join(dir, "index.php"), '<?php echo "runtime-ok";');
  fs.writeFileSync(join(dir, "index.html"), "runtime-ok");
  const path =
    {
      php: "/index.php",
      frankenphp: "/index.php",
      meilisearch: "/health",
      minio: "/minio/health/live",
      silo: "/minio/health/live",
      rustfs: "/health",
      mailpit: "/api/v1/messages",
    }[id] || "/";
  const key = crypto.randomBytes(20).toString("hex");
  const child = spawn(
    id === "php" ? join(dirname(bin), "php" + suffix) : bin,
    commands[id],
    {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        MEILI_NO_ANALYTICS: "true",
        RUSTFS_ACCESS_KEY: "runner",
        RUSTFS_SECRET_KEY: key,
        MINIO_ROOT_USER: "runner",
        MINIO_ROOT_PASSWORD: key,
      },
    },
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (buf) => (output = (output + buf).slice(-500)));
  let status;
  try {
    for (let i = 0; i < 100 && child.exitCode === null; i++) {
      try {
        const res = await fetch("http://" + addr + path, {
          signal: AbortSignal.timeout(1000),
        });
        status = res.status;
        const text = await res.text();
        if (
          res.ok &&
          (!["php", "frankenphp", "caddy"].includes(id) ||
            text.includes("runtime-ok"))
        ) {
          console.log("HTTP", id, status);
          return;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw Error(
      "Service HTTP " +
        status +
        " exit " +
        child.exitCode +
        " " +
        output.replaceAll(key, "[redacted]"),
    );
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

const jobs = [];
for (const [id, list] of Object.entries({
  ...catalog.platforms[platform],
  ...extra.packages,
})) {
  const group = [
    "postgresql@17",
    "pgtools",
    "php",
    "nginx",
    "httpd",
    "mysql",
    "mariadb",
    "redis",
    "valkey",
    "memcached",
    "minio",
  ].includes(id)
    ? "services"
    : [
          "ollama",
          "rust",
          "python3",
          "git",
          "pnpm",
          "npm",
          "yarn",
          "phpunit",
          "phpmyadmin",
          "mongo-express",
        ].includes(id)
      ? "tools"
      : "base";
  if (
    process.argv[2] === "admin"
      ? id !== "phpmyadmin"
      : process.argv[2] && process.argv[2] !== group
  )
    continue;
  for (const row of list.slice(
    0,
    ["php", "postgresql@17", "node"].includes(id) ? list.length : 1,
  )) {
    jobs.push(async () => {
      try {
        const bin = await install(id, row);
        if (id === "postgresql@17") pg(bin, row);
        else if (
          [
            "adminer",
            "phpunit",
            "phpmyadmin",
            "wp",
            "pie",
            "composer",
          ].includes(id)
        ) {
          const php = await install("php", extra.packages.php[0]);
          const cli = join(dirname(php), "php" + suffix);
          run(cli, ["-l", bin]);
          if (["adminer", "phpmyadmin"].includes(id))
            await probe(id, bin, root, run, cli);
        } else {
          const flag =
            {
              nginx: "-v",
              httpd: "-v",
              memcached: "-h",
              go: "version",
              caddy: "version",
              frankenphp: "version",
              mercure: "version",
              mailpit: "version",
              silo: "--version",
              sqlite3: "-version",
              mkcert: "-version",
              php: "-v",
            }[id] || "--version";
          if (["npm", "mongo-express", "yarn"].includes(id))
            run(
              process.execPath,
              [bin, ...(id === "mongo-express" ? ["--help"] : ["--version"])],
              { timeout: 12000 },
            );
          else if (id !== "memcached")
            run(bin, id === "mailpit" ? [flag, "--no-release-check"] : [flag]);
          if (id === "php")
            assert.equal(
              run(join(dirname(bin), "php" + suffix), [
                "-r",
                "echo PHP_VERSION;",
              ]).trim(),
              row.version.split("-ast")[0],
            );
        }
        if (
          !["adminer", "phpmyadmin"].includes(id) &&
          (row === list[0] || id === "php")
        )
          await probe(id, bin, root, run);
        if (row === list[0]) await smoke(id, bin);
        console.log("PASS", id, row.version);
      } catch (err) {
        console.error(
          "FAIL",
          id,
          row.version,
          err.message.slice(0, 480),
          String(err.stdout || "").slice(0, 390),
        );
        process.exitCode = 1;
      }
    });
  }
}
for (const job of jobs) await job();
