// 发版：把 package.json / package-lock.json 的版本号、git tag、GitHub Release 对齐。
// 每次发版都会生成一份详细说明（按 feat/fix 分类、列出变更文件、写清怎么升级）。
// 用法：
//   npm run release 0.2.0                  # 正常发版
//   npm run release -- 0.2.0 --dry-run     # 只看校验和说明预览
//   npm run release -- --notes 说明.md     # 在自动说明前面加一段手写说明
//   npm run release -- --notes-only v0.2.0 # 只重写某个已发布版本的说明
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildNotesForHead, writeNotesFile } from "./release-notes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const dryRun = has("--dry-run");
const skipRelease = has("--no-release");
const skipPush = has("--no-push");
const notesPrelude = valueOf("--notes");
const notesOnly = valueOf("--notes-only");
const target = args.filter(
  (a, i) => !a.startsWith("--") && args[i - 1] !== "--notes" && args[i - 1] !== "--notes-only",
)[0];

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

// gh 2.4.0 的 `release edit` 没有 --notes-file，改说明只能走 REST。
function releasesApi() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url ?? "";
  const m = url.replace(/\.git$/, "").match(/github\.com[/:]([^/]+)\/([^/]+)/);
  if (!m) fail("package.json 里没有可解析的 GitHub repository");
  return `repos/${m[1]}/${m[2]}/releases`;
}

function updateReleaseNotes(tag, notesFile) {
  const api = releasesApi();
  const id = sh("gh", ["api", `${api}/tags/${tag}`, "--jq", ".id"]);
  const payload = path.join(os.tmpdir(), `release-patch-${tag}.json`);
  fs.writeFileSync(payload, JSON.stringify({ body: fs.readFileSync(notesFile, "utf8") }), "utf8");
  sh("gh", ["api", "-X", "PATCH", `${api}/${id}`, "--input", payload]);
}

// 0. 只重写某个已发布版本的说明：不动代码、不打 tag、不搬运
if (notesOnly) {
  const tag = notesOnly.startsWith("v") ? notesOnly : `v${notesOnly}`;
  const file = writeNotesFile(tag, notesPrelude);
  console.log(`—— ${tag} 的说明（将写入 GitHub Release）——\n`);
  console.log(fs.readFileSync(file, "utf8"));
  updateReleaseNotes(tag, file);
  console.log(`✓ 已更新 ${tag} 的 Release 说明`);
  process.exit(0);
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
  console.log(`\n—— ${tag} 的说明预览（按 HEAD 与最近 tag 之间算，还没打 tag）——\n`);
  console.log(buildNotesForHead(tag));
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

// 6. GitHub Release：说明由提交历史整理，不再用 --generate-notes 的裸标题列表
if (!skipRelease) {
  const notesFile = writeNotesFile(tag, notesPrelude);
  console.log(`\n—— ${tag} 的说明（写进 Release）——\n`);
  console.log(fs.readFileSync(notesFile, "utf8"));

  try {
    const out = sh("gh", [
      "release", "create", tag,
      "--title", tag,
      "--notes-file", notesFile,
    ]);
    console.log(`✓ 已发布 Release：${out.split("\n").pop()}`);
  } catch (err) {
    const msg = String(err.stderr || err.message || "");
    if (/already exists|已存在/.test(msg)) {
      try {
        updateReleaseNotes(tag, notesFile);
        console.log(`- Release ${tag} 已存在，说明已按这一版的新内容覆盖`);
      } catch (e2) {
        console.error(`! Release ${tag} 存在但说明更新失败：${String(e2.stderr || e2.message).trim()}`);
      }
    } else {
      console.error(`! Release 创建失败（tag 已推上去了）：${msg.trim().split("\n").pop()}`);
      console.error(`  说明已生成在 ${notesFile}，可以稍后手动补：gh release create ${tag} --title ${tag} --notes-file ${notesFile}`);
      process.exit(1);
    }
  }
}

// 7. 预构建包：最新 Release 必须挂着 dsh-skill-manager.tgz，
//    否则 .../releases/latest/download/dsh-skill-manager.tgz 会 404。
if (!skipRelease && !has("--no-tarball")) {
  console.log("→ 构建并打包预构建 tarball");
  sh("npx", ["tsc"]);
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-pack-"));
  const packed = sh("npm", ["pack", "--pack-destination", packDir]).split("\n").pop().trim();
  const asset = path.join(packDir, "dsh-skill-manager.tgz");
  fs.renameSync(path.join(packDir, packed), asset);
  const size = (fs.statSync(asset).size / 1024).toFixed(0);
  sh("gh", ["release", "upload", tag, asset, "--clobber"]);
  console.log(`✓ 已上传预构建包 dsh-skill-manager.tgz（${size} KB）`);
}

// 7.5 npm：市场索引只认 npm 包，发版要同时发到 npm（没登录就跳过并提示）
if (!skipRelease && !has("--no-npm")) {
  let who = "";
  try {
    who = sh("npm", ["whoami", "--registry=https://registry.npmjs.org"]);
  } catch {
    who = "";
  }
  if (!who) {
    console.log("- 没登录 npm（registry.npmjs.org），跳过 publish");
    console.log("  登录后补发一版：npm publish --access public --registry=https://registry.npmjs.org");
  } else {
    sh("npm", ["publish", "--access", "public", "--registry=https://registry.npmjs.org"]);
    console.log(`✓ 已发布 npm：${who} · ${pkg.name}@${pkg.version}`);
  }
}

// 8. 市场同步状态：索引只收 npm 包，这里只核对并报告，不阻塞发版
if (!skipRelease) {
  console.log("→ 核对插件市场链路（npm → registry → 索引）");
  try {
    const out = sh("node", ["scripts/market-check.mjs"]);
    console.log(out);
  } catch (err) {
    const out = String(err.stdout || "").trim();
    console.log(out || String(err.stderr || err.message).trim());
    console.log("（市场还没跟上这一版，见上面的 ✗ 项）");
  }
}

console.log(`\n完成：${tag}`);
