// 发版：把 package.json / package-lock.json 的版本号、git tag、GitHub Release 对齐。
// 用法：npm run release 0.2.0
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const skipRelease = args.includes("--no-release");
const skipPush = args.includes("--no-push");
const target = args.find((a) => !a.startsWith("--"));

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/;

function sh(cmd, argv, opts = {}) {
  return execFileSync(cmd, argv, { cwd: root, encoding: "utf8", ...opts }).trim();
}

function git(...argv) {
  return sh("git", argv);
}

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

if (!target) fail("用法：npm run release <版本号>（例如 0.2.0）");
if (!SEMVER.test(target)) fail(`版本号不合法：${target}`);

const pkgFile = path.join(root, "package.json");
const lockFile = path.join(root, "package-lock.json");
const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
const current = pkg.version;
const tag = `v${target}`;

console.log(`当前版本 ${current} → 目标 ${tag}`);

// 1. 工作区必须干净，否则 commit 会把无关改动裹进发版提交
const dirty = git("status", "--porcelain");
if (dirty && !dryRun) fail("工作区不干净，先提交或 stash 再发版：\n" + dirty);
if (dirty && dryRun) console.log("· dry-run 忽略未提交改动");

// 2. 构建 + 类型检查，别把跑不起来的版本发出去（放在写版本号之前，dry-run 才真的不动文件）
console.log("→ tsc --noEmit");
sh("npx", ["tsc", "--noEmit"]);

if (dryRun) {
  console.log(`✓ dry-run 通过：${current} → ${target}，未改文件、未提交、未打 tag`);
  process.exit(0);
}

// 3. 版本号写回 package.json / package-lock.json
if (current !== target) {
  pkg.version = target;
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + "\n");
  if (fs.existsSync(lockFile)) {
    const lock = JSON.parse(fs.readFileSync(lockFile, "utf8"));
    if (lock.version) lock.version = target;
    if (lock.packages?.[""]?.version) lock.packages[""].version = target;
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + "\n");
  }
}

// 4. 提交 + 打 tag
if (current !== target) {
  git("add", "package.json", fs.existsSync(lockFile) ? "package-lock.json" : "package.json");
  git("commit", "-m", `chore(release): ${tag}`);
  console.log(`✓ 提交版本号变更 ${tag}`);
} else {
  console.log(`- 版本号未变（${target}），跳过提交，只打 tag`);
}

const existingTag = (() => {
  try { return git("tag", "--list", tag); } catch { return ""; }
})();
if (existingTag) {
  console.log(`- tag ${tag} 已存在，跳过打 tag`);
} else {
  git("tag", "-a", tag, "-m", `Release ${tag}`);
  console.log(`✓ 已打 tag ${tag}`);
}

// 5. 推送
if (!skipPush) {
  git("push", "origin", "HEAD:main");
  git("push", "origin", tag);
  console.log(`✓ 已推送 main 与 ${tag}`);
} else {
  console.log("- --no-push：跳过推送");
}

// 6. GitHub Release
if (!skipRelease) {
  try {
    const out = sh("gh", [
      "release", "create", tag,
      "--title", tag,
      "--generate-notes",
    ]);
    console.log(`✓ 已发布 Release：${out.split("\n").pop()}`);
  } catch (err) {
    const msg = String(err.stderr || err.message || "");
    if (/already exists|已存在/.test(msg)) {
      console.log(`- Release ${tag} 已存在，跳过`);
    } else {
      console.error(`! Release 创建失败（tag 已推上去了）：${msg.trim().split("\n").pop()}`);
      console.error(`  可以稍后手动补：gh release create ${tag} --title ${tag} --generate-notes`);
      process.exit(1);
    }
  }
}

console.log(`\n完成：${tag}`);
