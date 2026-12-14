const fs = require("node:fs");
const { join, dirname } = require("node:path");
function merge(root, dest) {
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
    if (fs.existsSync(part)) merge(part, join(prefix, folder));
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
module.exports = { overlay, rust };
