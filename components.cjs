const fs = require("node:fs");
const { join, dirname } = require("node:path");
function merge(root, dest) {
  if (!fs.lstatSync(root).isDirectory() || !fs.lstatSync(dest).isDirectory())
    throw Error("Unexpected extension directory");
  for (const file of fs.readdirSync(root, { withFileTypes: true })) {
    const source = join(root, file.name),
      target = join(dest, file.name);
    if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink())
      throw Error("Unexpected extension symlink");
    if (file.isDirectory()) {
      fs.mkdirSync(target, { recursive: true });
      merge(source, target);
    } else if (file.isFile() && !fs.existsSync(target))
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    else if (file.isSymbolicLink()) throw Error("Unexpected extension link");
  }
}
function overlay(bin, name, temp) {
  const prefix = dirname(dirname(bin));
  const root =
    name === "postgis"
      ? join(
          temp,
          fs
            .readdirSync(temp)
            .find(
              (s) =>
                s.startsWith("postgis-") &&
                fs.statSync(join(temp, s)).isDirectory(),
            ) || "",
        )
      : temp;
  for (const folder of ["bin", "lib", "share"]) {
    const part = join(root, folder);
    if (fs.existsSync(part)) {
      const target = join(prefix, folder);
      fs.mkdirSync(target, { recursive: true });
      merge(part, target);
    }
  }
  for (const file of fs.readdirSync(root, { withFileTypes: true })) {
    if (
      file.isFile() &&
      /^(license|copying|notice|build\.sh)/i.test(file.name)
    ) {
      const notices = join(prefix, "Asterisk-notices", name);
      fs.mkdirSync(notices, { recursive: true });
      fs.copyFileSync(
        join(root, file.name),
        join(notices, file.name),
        fs.constants.COPYFILE_EXCL,
      );
    }
  }
  const control = join(prefix, "share", "extension", name + ".control");
  if (!fs.statSync(control).isFile()) throw Error("Missing " + name);
}
function rust(out, version, platform) {
  const target =
    platform === "win32"
      ? "x86_64-pc-windows-msvc"
      : "x86_64-unknown-linux-gnu";
  const root = join(out, "rust-" + version + "-" + target);
  for (const component of ["rustc", "cargo", "rust-std-" + target]) {
    const dir = join(root, component);
    for (const part of ["bin", "lib", "libexec", "share", "etc"]) {
      const src = join(dir, part);
      if (fs.existsSync(src))
        fs.cpSync(src, join(out, part), {
          recursive: true,
          verbatimSymlinks: true,
        });
    }
  }
  fs.rmSync(root, { recursive: true });
}
function projectionEnv(bin) {
  const share = join(dirname(dirname(bin)), "share");
  const proj = [
    join(share, "proj"),
    join(share, "contrib", "postgis-3.6", "proj"),
  ].find((dir) => fs.existsSync(join(dir, "proj.db")));
  return proj ? { PROJ_DATA: proj, PROJ_LIB: proj } : {};
}
module.exports = { overlay, rust, projectionEnv };

// A private PHP configuration for the bundled database tools.
module.exports.adminIni = function adminIni(cli, id, ini) {
  const ext = join(dirname(cli), "ext");

  const settings =
    process.platform === "win32"
      ? [
          'extension_dir="' + ext.replaceAll("\\", "/") + '"',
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
};
