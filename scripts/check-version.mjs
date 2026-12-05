// 校验版本号是否三处一致：package.json / 最新 git tag / 最新 GitHub Release。
// 用法：npm run version:check
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = pkg.version;

function tryRun(cmd, argv) {
  try {
    return execFileSync(cmd, argv, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

const rows = [];
let ok = true;

// 1. package.json
rows.push(["package.json", version, true]);

// 2. 最新的版本 tag（按语义版本排序，取最大）
const tags = (tryRun("git", ["tag", "--list", "v*"]) || "")
  .split("\n")
  .map((t) => t.trim())
  .filter((t) => /^v\d+\.\d+\.\d+/.test(t));
const latestTag = tags.sort((a, b) => {
  const pa = a.slice(1).split(".").map(Number);
  const pb = b.slice(1).split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}).pop();
const tagOk = latestTag === `v${version}`;
rows.push(["最新 git tag", latestTag ?? "（没有 tag）", tagOk]);
ok &&= tagOk;

// 3. 最新 GitHub Release（没装 gh 或没登录时只提示，不判失败）
const releaseJson = tryRun("gh", ["release", "view", "--json", "tagName,isLatest", "--jq", "select(.isLatest) | .tagName"]);
const releaseTag = tryRun("gh", ["release", "list", "--limit", "1", "--json", "tagName", "--jq", ".[0].tagName"]);
const latestRelease = releaseJson || releaseTag;
if (latestRelease === null) {
  rows.push(["GitHub Release", "（gh 不可用或未登录，跳过）", null]);
} else {
  const relOk = latestRelease === `v${version}`;
  rows.push(["GitHub Release", latestRelease || "（还没有 release）", relOk]);
  ok &&= relOk;
}

const width = Math.max(...rows.map(([k]) => k.length));
console.log("版本一致性检查");
for (const [k, v, pass] of rows) {
  const mark = pass === null ? "·" : pass ? "✓" : "✗";
  console.log(`  ${mark} ${k.padEnd(width)}  ${v}`);
}

if (!ok) {
  console.error("\n版本不一致：跑 `npm run release <版本号>` 让三处对齐。");
  process.exit(1);
}
console.log(`\n全部一致：v${version}`);
