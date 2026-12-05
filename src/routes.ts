import type { IncomingMessage, ServerResponse } from "node:http";
import * as fs from "node:fs";
import * as path from "node:path";
import { collectSkills, isSkillName, type CollectOptions } from "./collect.js";
import { parseFrontmatter, serializeFrontmatter, setDisableModelInvocation } from "./frontmatter.js";
import { denyIfNotLoopback } from "./access.js";
import { ProviderToggles } from "./provider-toggles.js";
import { importSkills, scanImportDir, ImportRequestError } from "./import.js";
import { asJsonObject, readJsonBody } from "./http.js";

type Resolver = (cwd?: string) => Promise<CollectOptions>;

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "referrer-policy": "no-referrer",
  });
  res.end(JSON.stringify(body));
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  return asJsonObject(await readJsonBody(req, { objectOnly: true }));
}

export function createRoutes(resolveOptions: Resolver, toggles: ProviderToggles) {
  return async function handle(
    req: IncomingMessage,
    res: ServerResponse,
    pathname: string
  ): Promise<boolean> {
    if (denyIfNotLoopback(req)) { json(res, 403, { error: "loopback only" }); return true; }

    const url = new URL(req.url ?? "/", "http://localhost");
    const cwd = url.searchParams.get("cwd") ?? undefined;

    if (pathname === "/api/dsh-skill-manager/health") {
      json(res, 200, { ok: true });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/list") {
      const opts = await resolveOptions(cwd);
      json(res, 200, { skills: collectSkills(opts, toggles) });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/read") {
      const name = url.searchParams.get("name");
      const skillPath = url.searchParams.get("path");
      if (!name || !skillPath) { json(res, 400, { error: "name and path required" }); return true; }
      const fresh = collectSkills(await resolveOptions(cwd), toggles);
      const match = fresh.find((s) => s.name === name && s.path === skillPath);
      if (!match) { json(res, 404, { error: "skill not found or path mismatch" }); return true; }
      const raw = fs.readFileSync(path.join(skillPath, "SKILL.md"), "utf8");
      const { data, body } = parseFrontmatter(raw);
      json(res, 200, {
        name: match.name,
        description: data.description ?? "",
        whenToUse: data["when-to-use"] ?? "",
        body,
      });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/set-enabled") {
      const body = await bodyOf(req);
      const name = typeof body?.name === "string" ? body.name : "";
      const skillPath = typeof body?.path === "string" ? body.path : "";
      const enabled = body?.enabled === true;
      const fresh = collectSkills(await resolveOptions(cwd), toggles);
      const match = fresh.find((s) => s.name === name && s.path === skillPath && s.marker === "file");
      if (!match) { json(res, 404, { error: "skill not found or path mismatch" }); return true; }
      const file = path.join(skillPath, "SKILL.md");
      const raw = fs.readFileSync(file, "utf8");
      fs.writeFileSync(file, setDisableModelInvocation(raw, !enabled), "utf8");
      json(res, 200, { ok: true });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/set-provider-enabled") {
      const body = await bodyOf(req);
      const provider = typeof body?.provider === "string" ? body.provider : "";
      const name = typeof body?.name === "string" ? body.name : "";
      const enabled = body?.enabled === true;
      const fresh = collectSkills(await resolveOptions(cwd), toggles);
      const match = fresh.find((s) => s.provider === provider && s.name === name && s.marker === "provider-file");
      if (!match) { json(res, 404, { error: "provider skill not found" }); return true; }
      if (enabled) toggles.enable(provider, name);
      else if (!toggles.disable(provider, name, true)) { json(res, 409, { error: "stale row" }); return true; }
      json(res, 200, { ok: true });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/update") {
      const body = await bodyOf(req);
      const name = typeof body?.name === "string" ? body.name : "";
      const skillPath = typeof body?.path === "string" ? body.path : "";
      const fresh = collectSkills(await resolveOptions(cwd), toggles);
      const match = fresh.find((s) => s.name === name && s.path === skillPath && s.marker === "file");
      if (!match) { json(res, 404, { error: "skill not found or path mismatch" }); return true; }
      const file = path.join(skillPath, "SKILL.md");
      const { data } = parseFrontmatter(fs.readFileSync(file, "utf8"));
      if (typeof body?.description === "string") data.description = body.description;
      if (typeof body?.whenToUse === "string") data["when-to-use"] = body.whenToUse;
      const content = typeof body?.content === "string" ? body.content : "";
      fs.writeFileSync(file, serializeFrontmatter(data, content), "utf8");
      json(res, 200, { ok: true });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/create") {
      const body = await bodyOf(req);
      const name = typeof body?.name === "string" ? body.name : "";
      const content = typeof body?.content === "string" ? body.content : "";
      const description = typeof body?.description === "string" ? body.description : "";
      const scope = body?.scope === "project" ? "project" : "user";
      if (!isSkillName(name)) { json(res, 400, { error: "invalid skill name" }); return true; }
      if (!content) { json(res, 400, { error: "content required" }); return true; }
      const opts = await resolveOptions(cwd);
      const root = scope === "project" && opts.projectRoots[0]
        ? path.join(opts.projectRoots[0], ".dsh", "skills")
        : path.join(opts.dshHome, "skills");
      const dir = path.join(root, name);
      if (fs.existsSync(dir)) { json(res, 409, { error: "skill already exists" }); return true; }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "SKILL.md"), `---\ndescription: ${description}\n---\n${content}`, "utf8");
      json(res, 200, { ok: true, path: dir });
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/import") {
      try {
        const body = await bodyOf(req);
        const dir = typeof body?.dir === "string" ? body.dir : "";
        const scope = body?.scope === "project" ? "project" : "user";
        if (!dir) throw new ImportRequestError("dir required");
        const opts = await resolveOptions(cwd);
        const existing = collectSkills(opts, toggles);
        const candidates = scanImportDir(dir, scope);
        const roots = {
          project: path.join(opts.projectRoots[0] ?? process.cwd(), ".dsh", "skills"),
          user: path.join(opts.dshHome, "skills"),
        };
        json(res, 200, importSkills(candidates, existing, roots));
      } catch (e) {
        const status = e instanceof ImportRequestError ? e.status : 500;
        json(res, status, { error: (e as Error).message });
      }
      return true;
    }

    if (pathname === "/api/dsh-skill-manager/delete") {
      const body = await bodyOf(req);
      const name = typeof body?.name === "string" ? body.name : "";
      const skillPath = typeof body?.path === "string" ? body.path : "";
      const fresh = collectSkills(await resolveOptions(cwd), toggles);
      const match = fresh.find((s) => s.name === name && s.path === skillPath && s.marker === "file");
      if (!match) { json(res, 404, { error: "skill not found or path mismatch" }); return true; }
      const trash = path.join(path.dirname(skillPath), ".trash");
      fs.mkdirSync(trash, { recursive: true });
      const dest = path.join(trash, `${Date.now()}-${name}`);
      fs.renameSync(skillPath, dest);
      json(res, 200, { ok: true, trashed: dest });
      return true;
    }

    return false;
  };
}
