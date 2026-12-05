import * as fs from "node:fs";
import * as path from "node:path";
import { SOURCE_RANK, isSkillName, type SkillEntry } from "./collect.js";
import { parseFrontmatter } from "./frontmatter.js";

export class ImportRequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export interface ImportCandidate {
  name: string;
  source: "project" | "user";
  content: string;
}

export interface ImportResult {
  created: string[];
  skipped: { name: string; reason: string }[];
}

/** 扫描宿主机目录一层，生成候选项。跳过符号链接、点目录、非法技能名。 */
export function scanImportDir(dir: string, source: "project" | "user"): ImportCandidate[] {
  const out: ImportCandidate[] = [];
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch { throw new ImportRequestError(`无法读取目录: ${dir}`, 400); }

  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    if (ent.isSymbolicLink()) continue;

    if (ent.isDirectory()) {
      const file = path.join(dir, ent.name, "SKILL.md");
      if (!fs.existsSync(file)) continue;
      if (!isSkillName(ent.name)) continue;
      const content = fs.readFileSync(file, "utf8");
      parseFrontmatter(content);
      out.push({ name: ent.name, source, content });
    } else if (ent.isFile() && ent.name.endsWith(".md")) {
      const name = ent.name.replace(/\.md$/, "");
      if (!isSkillName(name)) continue;
      const content = fs.readFileSync(path.join(dir, ent.name), "utf8");
      out.push({ name, source, content });
    }
  }
  return out;
}

export function importSkills(
  candidates: ImportCandidate[],
  existingSkills: SkillEntry[],
  targetRoots: { project: string; user: string }
): ImportResult {
  const result: ImportResult = { created: [], skipped: [] };
  const existingByName = new Map(existingSkills.map((s) => [s.name, s]));

  for (const c of candidates) {
    if (!c.name || !c.content) throw new ImportRequestError("name and content required");

    const existing = existingByName.get(c.name);
    if (existing) {
      const existingRank = SOURCE_RANK[existing.source] ?? 99;
      const incomingRank = SOURCE_RANK[c.source];
      if (incomingRank >= existingRank) {
        result.skipped.push({
          name: c.name,
          reason: incomingRank === existingRank ? "exists" : "shadowed",
        });
        continue;
      }
    }

    const root = c.source === "project" ? targetRoots.project : targetRoots.user;
    const dir = path.join(root, c.name);
    if (fs.existsSync(dir)) { result.skipped.push({ name: c.name, reason: "exists" }); continue; }

    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "SKILL.md"), c.content, "utf8");
    result.created.push(c.name);
  }
  return result;
}
