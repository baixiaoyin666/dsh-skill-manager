import * as fs from "node:fs";
import * as path from "node:path";
import { parseFrontmatter } from "./frontmatter.js";
import type { ProviderToggles } from "./provider-toggles.js";

export type SkillSource =
  | "bundled" | "project" | "user" | "custom" | "runtime" | "provider-file";

export type SkillMarker = "file" | "provider-file" | "runtime-only";

export interface SkillEntry {
  name: string;
  description: string;
  source: SkillSource;
  path?: string;
  provider?: string;
  modelInvocable: boolean;
  userInvocable: boolean;
  marker: SkillMarker;
}

export interface SourceGroup { key: string; title: string; hint: string; }

export const SOURCE_GROUPS: SourceGroup[] = [
  { key: "bundled", title: "System bundled", hint: "DSH 与插件自带的全局技能" },
  { key: "project", title: "项目级技能", hint: ".dsh/skills 与 .agents/skills" },
  { key: "user", title: "用户级技能", hint: "~/.dsh/skills 与 ~/.agents/skills" },
  { key: "custom", title: "自定义目录", hint: "customSkillDirs 配置" },
  { key: "runtime", title: "运行时注册", hint: "插件在运行时注册的技能" },
];

export const SOURCE_RANK: Record<string, number> = {
  bundled: 0, project: 1, "provider-file": 2, runtime: 3, custom: 4, user: 5,
};

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function isSkillName(name: string): boolean {
  return SKILL_NAME_PATTERN.test(name);
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".trash", "dist", "build"]);

function scanSkillDir(root: string, source: SkillSource, provider?: string): SkillEntry[] {
  const out: SkillEntry[] = [];
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const ent of entries) {
    if (!ent.isDirectory() || SKIP_DIRS.has(ent.name) || ent.name.startsWith(".")) continue;
    const skillFile = path.join(root, ent.name, "SKILL.md");
    if (!fs.existsSync(skillFile)) continue;
    const raw = fs.readFileSync(skillFile, "utf8");
    const { data } = parseFrontmatter(raw);
    out.push({
      name: ent.name,
      description: String(data.description ?? ""),
      source,
      path: path.join(root, ent.name),
      provider,
      modelInvocable: data["disable-model-invocation"] !== true,
      userInvocable: data["user-invocable"] !== false,
      marker: provider ? "provider-file" : "file",
    });
  }
  return out;
}

export interface RuntimeSkill {
  name: string;
  description: string;
  provider: string;
}

export interface CollectOptions {
  projectRoots: string[];
  dshHome: string;
  agentsHome: string;
  customSkillDirs: string[];
  runtimeSkills?: RuntimeSkill[];
}

export function collectSkills(opts: CollectOptions, toggles: ProviderToggles): SkillEntry[] {
  const result: SkillEntry[] = [];

  for (const proj of opts.projectRoots) {
    result.push(...scanSkillDir(path.join(proj, ".dsh", "skills"), "project"));
    result.push(...scanSkillDir(path.join(proj, ".agents", "skills"), "project"));
  }
  result.push(...scanSkillDir(path.join(opts.dshHome, "skills"), "user"));
  result.push(...scanSkillDir(path.join(opts.agentsHome, "skills"), "user"));
  for (const dir of opts.customSkillDirs) result.push(...scanSkillDir(dir, "custom"));

  for (const rt of opts.runtimeSkills ?? []) {
    const disabled = toggles.isDisabled(rt.provider, rt.name);
    result.push({
      name: rt.name,
      description: rt.description,
      source: "provider-file",
      provider: rt.provider,
      modelInvocable: !disabled,
      userInvocable: true,
      marker: "provider-file",
    });
  }

  return result;
}

export function customSkillDirsFromLoader(loaderConfig: any): string[] {
  const raw = loaderConfig?.customSkillDirs ?? [];
  return Array.isArray(raw) ? raw.filter((d): d is string => typeof d === "string") : [];
}

export function normalizeSkillRoots(dirs: string[]): string[] {
  return [...new Set(dirs.map((d) => d.trim()).filter(Boolean))];
}
