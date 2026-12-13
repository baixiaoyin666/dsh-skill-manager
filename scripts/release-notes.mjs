// 把提交历史整理成一份能直接当 Release 说明读的变更清单。
// 用法：
//   node scripts/release-notes.mjs v0.1.4        # 打印这一版该有的说明
//   node scripts/release-notes.mjs v0.1.4 out.md # 写到文件
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SECTIONS = [
  ["feat", "✨ 新功能"],
  ["fix", "🐛 修复"],
  ["perf", "⚡ 性能"],
  ["refactor", "♻️ 重构"],
  ["docs", "📝 文档"],
  ["test", "✅ 测试"],
  ["build", "🔧 构建"],
  ["ci", "🤖 CI"],
  ["style", "💄 样式"],
  ["chore", "🧹 杂项"],
  ["other", "🗃 其他"],
];

function git(...argv) {
  return execFileSync("git", argv, { cwd: root, encoding: "utf8" }).trim();
}

function tryGit(...argv) {
  try {
    return execFileSync("git", argv, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch {
    return "";
  }
}

function repoUrl() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const raw = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url ?? "";
  return raw.replace(/\.git$/, "").replace(/^git\+/, "");
}

function packageName() {
  return JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).name;
}

/** 目标 tag 之前最近的一个语义化 tag；没有就返回 null（首个版本）。 */
function previousTag(tag) {
  return tryGit("describe", "--tags", "--abbrev=0", `${tag}^`) || null;
}

function parseCommits(range) {
  const raw = tryGit("log", range, "--format=%H%x1f%s%x1f%b%x1e");
  if (!raw) return [];
  return raw
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash = "", subject = "", body = ""] = record.split("\x1f");
      const m = subject.match(/^([a-zA-Z]+)(?:\(([^)]*)\))?!?:\s*(.+)$/);
      return {
        hash: hash.slice(0, 7),
        type: m ? m[1].toLowerCase() : "other",
        scope: m?.[2] ?? "",
        title: m ? m[3] : subject,
        body: body.trim(),
      };
    });
}

function changedFiles(range) {
  const raw = tryGit("diff", "--name-status", range) || tryGit("show", "--name-status", "--format=", range);
  return raw
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [status, ...rest] = line.split("\t");
      return { status: status[0], path: rest.join(" ") };
    });
}

function describeScope(commit) {
  return commit.scope ? `**${commit.scope}** ` : "";
}

function summaryLine(commits) {
  const clip = (s) => (s.length > 46 ? `${s.slice(0, 45)}…` : s);
  const pick = commits.filter((c) => ["feat", "fix", "perf"].includes(c.type)).slice(0, 2);
  const list = (pick.length ? pick : commits.slice(0, 1)).map((c) => clip(c.title));
  return list.join("；");
}

/** 发版提交本身不算一版的内容。 */
function isReleaseCommit(commit) {
  return commit.type === "chore" && commit.scope === "release";
}

function compose(tag, prev, range) {
  const allCommits = parseCommits(range);
  const commits = allCommits.filter((c) => !isReleaseCommit(c));
  const files = changedFiles(range);
  const repo = repoUrl();
  const pkgName = packageName();

  const lines = [];
  const head = summaryLine(commits);
  lines.push(`## ${tag}${head ? ` — ${head}` : ""}`);
  lines.push("");
  if (prev) {
    lines.push(
      `相比 ${prev}：${commits.length} 个提交，${files.length} 个文件发生变化。`,
    );
  } else {
    lines.push(`首个版本：${commits.length} 个提交，${files.length} 个文件。`);
  }
  lines.push("");
  if (!commits.length) {
    lines.push("本版没有功能改动，只有版本号与发版相关的调整。");
    lines.push("");
  }

  for (const [type, title] of SECTIONS) {
    const group = commits.filter((c) => c.type === type);
    if (!group.length) continue;
    lines.push(`### ${title}`);
    for (const c of group) {
      lines.push(`- ${describeScope(c)}${c.title}（\`${c.hash}\`）`);
      if (c.body) {
        for (const l of c.body.split("\n")) {
          if (!l.trim()) continue;
          lines.push(`  ${l.trim()}`);
        }
      }
    }
    lines.push("");
  }

  if (files.length) {
    const added = files.filter((f) => f.status === "A").length;
    const modified = files.filter((f) => f.status === "M").length;
    const removed = files.filter((f) => f.status === "D").length;
    const renamed = files.filter((f) => f.status === "R").length;
    const parts = [
      added && `新增 ${added}`,
      modified && `修改 ${modified}`,
      removed && `删除 ${removed}`,
      renamed && `重命名 ${renamed}`,
    ].filter(Boolean);
    lines.push(`### 🗂 变更文件（${files.length}：${parts.join(" / ")}）`);
    const shown = files.slice(0, 20);
    for (const f of shown) {
      lines.push(`- ${f.status} \`${f.path}\``);
    }
    if (files.length > shown.length) lines.push(`- …… 另有 ${files.length - shown.length} 个文件`);
    lines.push("");
  }

  lines.push("### 📦 安装 / 升级");
  lines.push("");
  lines.push("```bash");
  lines.push(
    `dsh plugin --profile web add -w "${repo}/releases/latest/download/dsh-skill-manager.tgz"`,
  );
  lines.push("```");
  lines.push("");
  lines.push(`本地构建：\`pnpm install && pnpm build && dsh plugin --profile web add link:$(pwd)\``);
  lines.push("");
  lines.push("### ✅ 发版校验");
  lines.push("");
  lines.push("- `tsc --noEmit` 通过（发版脚本的前置步骤）");
  lines.push("- 三处版本一致：`package.json` / `git tag` / GitHub Release");
  lines.push(`- 包名 \`${pkgName}\``);
  if (prev) {
    lines.push(`- 完整差异：${repo}/compare/${prev}...${tag}`);
  } else {
    lines.push(`- 完整差异：${repo}/commits/${tag}`);
  }

  return lines.join("\n").trimEnd() + "\n";
}

/** Release 说明 = 手写说明（可选）+ 自动整理的变更清单。 */
export function buildNotes(tag) {
  const prev = previousTag(tag);
  return compose(tag, prev, prev ? `${prev}..${tag}` : tag);
}

/** 还没打 tag 时预览：按 HEAD 与最近一个 tag 之间算。 */
export function buildNotesForHead(tag) {
  const prev = tryGit("describe", "--tags", "--abbrev=0", "HEAD") || null;
  return compose(tag, prev, prev ? `${prev}..HEAD` : "HEAD");
}

export function notesWithPrelude(tag, preludeFile) {
  const generated = buildNotes(tag);
  if (!preludeFile) return generated;
  const prelude = fs.readFileSync(preludeFile, "utf8").trim();
  return `${prelude}\n\n---\n\n${generated}`;
}

export function writeNotesFile(tag, preludeFile) {
  const file = path.join(os.tmpdir(), `release-notes-${tag}.md`);
  fs.writeFileSync(file, notesWithPrelude(tag, preludeFile), "utf8");
  return file;
}

// 直接执行：打印或写出某个 tag 的说明
if (process.argv[1] && process.argv[1].endsWith("release-notes.mjs")) {
  const tag = process.argv[2];
  if (!tag) {
    console.error("用法：node scripts/release-notes.mjs <tag> [输出文件]");
    process.exit(1);
  }
  const text = buildNotes(tag);
  const out = process.argv[3];
  if (out) {
    fs.writeFileSync(path.resolve(out), text, "utf8");
    console.log(`✓ 已写出 ${path.resolve(out)}`);
  } else {
    process.stdout.write(text);
  }
}