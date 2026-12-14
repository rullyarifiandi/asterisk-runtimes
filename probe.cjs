const fs = require("node:fs"),
  net = require("node:net"),
  { join, dirname, basename } = require("node:path"),
  { spawn } = require("node:child_process"),
  { setTimeout: delay } = require("node:timers/promises");
const win = process.platform === "win32",
  host = "127.0.0.1";
function record(type, body) {
  const data = Buffer.from(body);
  return Buffer.concat([
    Buffer.from([1, type, 0, 1, data.length >> 8, data.length & 255, 0, 0]),
    data,
  ]);
}
function fastcgi(file) {
  const params = [];
  for (const [k, v] of Object.entries({
    SCRIPT_FILENAME: file,
    REQUEST_METHOD: "GET",
    REDIRECT_STATUS: "200",
    SCRIPT_NAME: "/index.php",
    SERVER_PROTOCOL: "HTTP/1.1",
  })) {
    const value = Buffer.from(v),
      n = value.length;
    params.push(
      Buffer.from(
        n < 128 ? [k.length, n] : [k.length, 128, 0, n >> 8, n & 255],
      ),
      Buffer.from(k),
      value,
    );
  }
  return Buffer.concat([
    record(1, [0, 1, 0, 0, 0, 0, 0, 0]),
    record(4, Buffer.concat(params)),
    record(4, []),
    record(5, []),
  ]);
}
function tcp(port, msg, match) {
  return new Promise((ok, no) => {
    const c = net.connect(port, host, () => c.write(msg));
    let data = "";
    c.setTimeout(2000, () => c.destroy())
      .on("error", no)
      .on("close", () => no(Error(data)))
      .on("data", (b) => {
        data += b;
        if (data.includes(match)) {
          ok();
          c.destroy();
        }
      });
  });
}
let next = 40210;
module.exports = async function probe(id, bin, root, run, cli) {
  const dir = fs.mkdtempSync(join(root, "test-")),
    port = String(next++),
    addr = host + ":" + port,
    base = dirname(dirname(bin)),
    conf = join(dir, "config"),
    env = { ...process.env },
    norm = (s) => s.replaceAll("\\", "/");
  let args,
    check = async () => {
      const r = await fetch(
        "http://" + addr + (id === "ollama" ? "/api/version" : "/"),
        { signal: AbortSignal.timeout(2000) },
      );
      if (
        !r.ok ||
        !(await r.text()).includes(id === "ollama" ? "version" : "runtime-ok")
      )
        throw Error("HTTP " + r.status);
    };
  switch (id) {
    case "phpmyadmin":
    case "adminer": {
      const ext = join(dirname(cli), "ext");
      const ini = join(dir, "php.ini");
      const settings = win
        ? [
            'extension_dir="' + norm(ext) + '"',
            ...[
              "mysqli",
              "mbstring",
              "openssl",
              "sodium",
              "curl",
              "pdo_mysql",
              "pdo_pgsql",
              "zip",
            ]
              .filter((x) => fs.existsSync(join(ext, "php_" + x + ".dll")))
              .map((x) => "extension=" + x),
          ]
        : [];
      if (id === "phpmyadmin")
        settings.push(
          "display_errors=Off",
          "log_errors=On",
          "error_reporting=E_ALL & ~E_DEPRECATED & ~E_USER_DEPRECATED",
          "output_buffering=65536",
        );
      fs.writeFileSync(ini, settings.join("\n") + "\n");
      args = ["-c", ini];
      run(cli, [
        ...args,
        "-r",
        'if (!extension_loaded("mysqli") || !extension_loaded("sodium") || !extension_loaded("mbstring")) exit(1);',
      ]);
      if (id === "phpmyadmin")
        fs.writeFileSync(
          join(dirname(bin), "config.inc.php"),
          "<?php\n$cfg['blowfish_secret'] = '" +
            require("node:crypto").randomBytes(16).toString("hex") +
            "';\n$cfg['Servers'][1] = ['auth_type'=>'cookie','host'=>'127.0.0.1','port'=>3307];",
        );
      args.push("-S", addr, "-t", dirname(bin));
      if (id === "adminer") args.push(bin);
      bin = cli;
      check = async () => {
        const res = await fetch("http://" + addr + "/", {
          signal: AbortSignal.timeout(3000),
        });
        const body = await res.text();
        if (
          id === "phpmyadmin" &&
          !body.toLowerCase().includes("password") &&
          !check.reported
        ) {
          check.reported = true;
          console.log(
            "PHP diagnostics",
            run(cli, [
              ...args.slice(0, -4),
              "-r",
              'echo PHP_VERSION," ",error_reporting()," ",ini_get("display_errors")," ",ini_get("output_buffering")," ",php_ini_loaded_file();',
            ]),
            body.replace(/<[^>]*>/g, "").slice(-520),
          );
        }
        if (
          !res.ok ||
          !body.toLowerCase().includes(id) ||
          !body.toLowerCase().includes("password")
        )
          throw Error(
            res.status +
              " " +
              body
                .replace(/<[^>]*>/g, "")
                .trim()
                .replace(/\s+/g, " ")
                .slice(-280),
          );
      };
      break;
    }
    case "ftp":
      args = [
        "serve",
        "ftp",
        dir,
        "--addr",
        addr,
        "--public-ip",
        host,
        "--user",
        "runner",
        "--pass",
        require("node:crypto").randomBytes(16).toString("hex"),
        "--config",
        win ? "NUL" : "/dev/null",
      ];
      check = () => tcp(port, "QUIT\r\n", "220");
      break;
    case "mercure":
      env.AST_MERCURE_SECRET = require("node:crypto")
        .randomBytes(32)
        .toString("hex");
      fs.writeFileSync(
        conf,
        "{\n admin off\n auto_https off\n}\nhttp://" +
          addr +
          " {\n bind 127.0.0.1\n mercure {\n issuer https://localhost {\n publisher {\n jwt {env.AST_MERCURE_SECRET} HS256\n }\n subscriber {\n jwt {env.AST_MERCURE_SECRET} HS256\n }\n }\n }\n respond / runtime-ok 200\n}\n",
      );
      args = ["run", "--config", conf, "--adapter", "caddyfile"];
      break;
    case "php": {
      if (basename(bin) === "php") return;
      const file = join(dir, "index.php");
      fs.writeFileSync(file, '<?php echo "runtime-ok";');
      fs.writeFileSync(
        conf,
        '[global]\nerror_log = "' +
          join(dir, "fpm.log") +
          '"\n[www]\nlisten = ' +
          addr +
          "\npm = ondemand\npm.max_children = 2\ncatch_workers_output = yes\n",
      );
      args = win ? ["-b", addr] : ["-F", "-y", conf];
      check = () => tcp(port, fastcgi(file), "runtime-ok");
      break;
    }
    case "nginx":
      fs.mkdirSync(join(dir, "logs"));
      fs.writeFileSync(
        conf,
        "daemon off;error_log stderr;pid nginx.pid;events{}http{access_log off;client_body_temp_path body;proxy_temp_path proxy;fastcgi_temp_path fastcgi;" +
          (win ? "uwsgi_temp_path uwsgi;scgi_temp_path scgi;" : "") +
          "server{listen " +
          addr +
          "; return 200 runtime-ok;}}",
      );
      args = ["-p", "./", "-c", "config", "-e", "stderr"];
      break;
    case "httpd": {
      fs.writeFileSync(join(dir, "index.html"), "runtime-ok");
      const mods = (win ? ["mpm_winnt"] : ["mpm_event", "unixd"])
        .concat(["authz_core", "dir", "mime", "log_config"])
        .map((m) => [m, norm(join(base, "modules", "mod_" + m + ".so"))])
        .filter(([, p]) => fs.existsSync(p))
        .map(([m, p]) => "LoadModule " + m + '_module "' + p + '"')
        .join("\n");
      fs.writeFileSync(
        conf,
        mods +
          "\nListen " +
          addr +
          '\nServerName localhost\nErrorLog error.log\nPidFile httpd.pid\nTypesConfig "' +
          norm(join(base, "conf", "mime.types")) +
          '"\nDocumentRoot "' +
          norm(dir) +
          '"\nDirectoryIndex index.html\n<Directory "' +
          norm(dir) +
          '">\nRequire all granted\n</Directory>\n',
      );
      args = ["-d", dir, "-f", conf, "-DFOREGROUND"];
      break;
    }
    case "mariadb":
    case "mysql": {
      const data = join(dir, "data"),
        db = "--datadir=" + data;
      args = [
        "--no-defaults",
        "--basedir=" + base,
        db,
        "--bind-address=" + host,
        "--port=" + port,
        "--socket=" + join(dir, "db.sock"),
      ];
      if (id === "mysql") {
        args.push("--mysqlx=OFF");
        run(bin, [...args, "--initialize-insecure"], { timeout: 90000 });
      } else {
        const init = [
          join(base, "scripts", "mariadb-install-db"),
          join(dirname(bin), "mariadb-install-db" + (win ? ".exe" : "")),
          join(dirname(bin), "mysql_install_db.exe"),
        ].find((p) => fs.existsSync(p));
        if (!init)
          throw Error(
            "missing init: " + fs.readdirSync(dirname(bin)).join(","),
          );
        run(
          init,
          win
            ? [db]
            : [
                "--no-defaults",
                "--basedir=.",
                db,
                "--auth-root-authentication-method=normal",
              ],
          { timeout: 90000, cwd: base },
        );
      }
      check = () => {
        const client = join(dirname(bin), id + (win ? ".exe" : ""));
        if (
          !run(
            client,
            [
              "--no-defaults",
              "-h",
              host,
              "-P",
              port,
              "-uroot",
              "-e",
              "SELECT 42",
            ],
            { timeout: 3000 },
          ).includes("42")
        )
          throw Error("query failed");
      };
      break;
    }
    case "redis":
    case "valkey":
      args = [
        "--bind",
        host,
        "--port",
        port,
        "--dir",
        ".",
        "--daemonize",
        "no",
      ];
      check = () => tcp(port, "PING\r\n", "PONG");
      break;
    case "memcached":
      args = ["-l", host, "-p", port];
      check = () => tcp(port, "version\r\n", "VERSION");
      break;
    case "ollama":
      args = ["serve"];
      env.OLLAMA_HOST = addr;
      env.OLLAMA_MODELS = dir;
      break;
    default:
      return;
  }
  const child = spawn(bin, args, {
    cwd: dir,
    detached: !win,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "",
    last;
  for (const p of [child.stdout, child.stderr])
    p.on("data", (b) => (log = (log + b).slice(-1200)));
  child.on("error", (e) => (last = e));
  try {
    for (let i = 0; i < 65 && child.exitCode === null; i++) {
      await delay(300);
      try {
        await check();
        console.log("LIVE", id, basename(bin));
        return;
      } catch (e) {
        last = e;
      }
    }
    throw Error(String(child.exitCode) + " " + log.slice(-280) + " " + last);
  } finally {
    if (child.pid && !win) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (e) {
        if (e.code !== "ESRCH") throw e;
      }
    } else if (child.exitCode === null) child.kill("SIGKILL");
    child.stdout.destroy();
    child.stderr.destroy();
  }
};
