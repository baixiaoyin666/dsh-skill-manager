// 把 demo/seed 里的示例技能复制回 demo/fixtures，回到初始状态。
// 关键点：seed 是只读模板（进仓库），fixtures 是运行时可写目录（进 .gitignore）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const SEED_DIR = path.join(here, "seed");
export const FIXTURES_DIR = path.join(here, "fixtures");

function countSkills(root) {
  let n = 0;
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (fs.existsSync(path.join(dir, ent.name, "SKILL.md"))) n += 1;
      walk(path.join(dir, ent.name));
    }
  };
  walk(root);
  return n;
}

export function resetFixtures({ quiet = false } = {}) {
  if (!fs.existsSync(SEED_DIR)) {
    throw new Error(`seed 目录不存在：${SEED_DIR}`);
  }
  fs.rmSync(FIXTURES_DIR, { recursive: true, force: true });
  fs.cpSync(SEED_DIR, FIXTURES_DIR, { recursive: true });
  const n = countSkills(FIXTURES_DIR);
  if (!quiet) {
    console.log(`已重置 demo 数据：${FIXTURES_DIR}`);
    console.log(`共 ${n} 个示例技能（seed 为只读模板，改动不会影响它）`);
  }
  return { fixtures: FIXTURES_DIR, skills: n };
}

export function ensureFixtures() {
  if (!fs.existsSync(FIXTURES_DIR)) resetFixtures({ quiet: true });
  return FIXTURES_DIR;
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    resetFixtures();
  } catch (err) {
    console.error("重置失败：", err && err.message ? err.message : err);
    process.exit(1);
  }
}
