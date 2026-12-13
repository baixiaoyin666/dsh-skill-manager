// 检查"这一版有没有同步到插件市场"。
// 市场链路是：npm 包 → registry → awesome-dsh-plugin 索引（dsh-market / Discover 读它）。
// 所以一次发版要三处对得上：本地 package.json、npm 上的 latest、索引里那一条的版本。
// 用法：
//   node scripts/market-check.mjs          # 本地能查到的都查一遍
//   node scripts/market-check.mjs --full   # 额外拉 6MB 索引，确认条目和版本
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const NAME = pkg.name;
const VERSION = pkg.version;
const REPO = (typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url ?? "").replace(
  /\.git$/,
  "",
);
const OWNER_REPO = REPO.replace(/^https?:\/\/github\.com\//, "");
const ENTRY_URL = `https://raw.githubusercontent.com/awesome-dsh-plugin/awesome-dsh-plugin/main/data/plugins/${OWNER_REPO.replace("/", "__")}.yml`;
const INDEX_URL = "https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json";
const FULL = process.argv.includes("--full");

const results = [];
let bad = 0;

function line(label, ok, detail) {
  results.push({ label, ok, detail });
  if (!ok) bad += 1;
}

async function get(url, { timeout = 20000, json = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: "follow" });
    if (!r.ok) return { status: r.status, body: null, text: "" };
    return { status: r.status, body: json ? await r.json() : null, text: json ? "" : await r.text() };
  } catch (err) {
    return { status: 0, body: null, text: "", error: String(err.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

// 1. npm：这一版发出去了吗
const registryUrl = `https://registry.npmjs.org/${NAME.replace("/", "%2F")}`;
const reg = await get(registryUrl, { json: true });
let npmLatest = null;
let npmRepo = null;
if (reg.status === 200 && reg.body) {
  npmLatest = reg.body["dist-tags"]?.latest ?? null;
  const v = npmLatest ? reg.body.versions?.[npmLatest] : null;
  npmRepo = typeof v?.repository === "string" ? v.repository : v?.repository?.url ?? null;
  line(
    "npm",
    npmLatest === VERSION,
    npmLatest ? `${NAME}@${npmLatest}${npmLatest === VERSION ? "" : `（本地 ${VERSION}）`}` : "没有版本",
  );
} else if (reg.status === 404) {
  line("npm", false, `${NAME} 还没有发布过`);
} else {
  line("npm", false, `registry 查询失败（HTTP ${reg.status || reg.error}）`);
}

// 2. 包的 repository 必须指回本仓库，市场靠它把 npm 版本挂到条目上
if (npmRepo) {
  const norm = npmRepo.replace(/\.git$/, "");
  line("repository 指回本仓库", norm === REPO, norm);
}

// 3. 索引里的条目（必填项：url / icon / tarball 是否还在）
const entry = await get(ENTRY_URL);
if (entry.status === 200 && entry.text) {
  const pick = (key) => (entry.text.match(new RegExp(`^${key}:\\s*(.+)$`, "m")) || [])[1]?.trim();
  const icon = pick("icon");
  const tarball = pick("tarball");
  line("列表条目已合并", true, ENTRY_URL.split("/data/")[1]);

  if (icon) {
    const r = await fetch(icon, { method: "HEAD" }).catch(() => ({ status: 0 }));
    line("icon 可访问", r.status === 200, `${r.status} ${icon.split("/").pop()}`);
  }
  if (tarball) {
    const r = await fetch(tarball, { headers: { range: "bytes=0-0" }, redirect: "follow" }).catch(() => ({
      status: 0,
    }));
    line("tarball 可访问", r.status === 206 || r.status === 200, `${r.status}`);
  }
} else if (entry.status === 404) {
  line("列表条目已合并", false, "上游 main 里还没有这个条目（PR 未合并）");
} else {
  line("列表条目已合并", false, `查询失败（HTTP ${entry.status || entry.error}）`);
}

// 4. --full：真去索引里找这一条，看市场认到的版本
if (FULL) {
  const idx = await get(INDEX_URL, { timeout: 60000, json: true });
  if (idx.status === 200 && idx.body?.plugins) {
    const hit = idx.body.plugins.find((p) => (p.repository?.url ?? "").replace(/\.git$/, "") === REPO);
    if (!hit) {
      line("索引收录", false, `索引 ${idx.body.plugins.length} 条里没有这个仓库`);
    } else {
      const v = hit.versions?.[0]?.version ?? "未知";
      line("索引收录", v === VERSION, `${hit.title} → ${v}（本地 ${VERSION}）`);
    }
  } else {
    line("索引收录", false, `索引拉取失败（HTTP ${idx.status || idx.error}）`);
  }
}

const pad = Math.max(...results.map((r) => [...r.label].length)) + 2;
for (const r of results) {
  const mark = r.ok ? "✓" : "✗";
  const gap = " ".repeat(Math.max(0, pad - [...r.label].length));
  console.log(`${mark} ${r.label}${gap}${r.detail}`);
}
console.log(
  bad === 0
    ? `\n全部一致：${NAME}@${VERSION} 已同步到市场链路`
    : `\n${bad} 项没对上——市场里看到的还不是这一版`,
);
process.exit(bad === 0 ? 0 : 1);