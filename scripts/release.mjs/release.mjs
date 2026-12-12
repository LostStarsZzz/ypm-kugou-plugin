import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(dir, "plugin.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const has = (name) => args.includes(name);
let version = flag("--version");
if (!version) {
  const [major, minor, patch] = manifest.version.split(".").map(Number);
  version = has("--minor") ? [major, minor + 1, 0].join(".") : [major, minor, patch + 1].join(".");
}
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Invalid version: " + version);
manifest.version = version;
const repo = flag("--repo");
if (repo) {
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Invalid repository URL: " + repo);
  manifest.repository = repo;
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js") || f === "plugin.json" || f === "README.md");
const dist = path.join(dir, "dist");
fs.mkdirSync(dist, { recursive: true });
const out = path.join(dist, manifest.id + "-plugin-" + version + ".zip");
if (fs.existsSync(out)) fs.rmSync(out, { force: true });
const staging = fs.mkdtempSync(path.join(dist, "stage-"));
const target = path.join(staging, manifest.id);
fs.mkdirSync(target, { recursive: true });
for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(target, f));
try {
  execFileSync("tar", ["-a", "-c", "-f", out, "-C", staging, manifest.id], { stdio: "inherit" });
} catch {
  execFileSync("powershell", ["-NoProfile", "-Command", "Compress-Archive -Path '" + target + "' -DestinationPath '" + out + "'"], { stdio: "inherit" });
}
fs.rmSync(staging, { recursive: true, force: true });
console.log("Built " + path.relative(dir, out));
console.log("Commit, tag v" + version + ", push, then upload " + path.basename(out) + " to GitHub Releases.");
