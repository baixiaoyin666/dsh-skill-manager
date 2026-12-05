// 独立试跑入口：不依赖 DSH 宿主，直接把插件路由挂到一个本地 HTTP 服务上。
// 仅监听 127.0.0.1，与插件本身的回环访问限制保持一致。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRoutes } from "../dist/routes.js";
import { ProviderToggles } from "../dist/provider-toggles.js";
import { ensureFixtures } from "./reset.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = process.env.DEMO_ROOT
  ? path.resolve(process.env.DEMO_ROOT)
  : ensureFixtures();

const port = Number(process.env.PORT ?? 3081);
const host = "127.0.0.1";

const dshHome = path.join(fixtures, ".dsh");
const agentsHome = path.join(fixtures, ".agents");
const projectRoot = path.join(fixtures, "project");
const customSkillDirs = [path.join(fixtures, "custom-skills")];

for (const dir of [
  path.join(dshHome, "skills"),
  path.join(agentsHome, "skills"),
  path.join(projectRoot, ".dsh", "skills"),
  ...customSkillDirs,
]) {
  fs.mkdirSync(dir, { recursive: true });
}

const toggles = new ProviderToggles(dshHome);

const resolveOptions = async (cwd) => ({
  projectRoots: [cwd ?? projectRoot],
  dshHome,
  agentsHome,
  customSkillDirs,
  // 运行时注册的技能没有对应文件，只提供 provider 级开关
  runtimeSkills: [
    { name: "runtime-demo", description: "运行时注册的技能示例（无文件，只能按 provider 启停）", provider: "demo-plugin" },
  ],
});

const handle = createRoutes(resolveOptions, toggles);

function sendFile(res, file, type) {
  try {
    const body = fs.readFileSync(file);
    res.writeHead(200, { "content-type": type, "referrer-policy": "no-referrer" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("not found");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? host}`);
  if (url.pathname === "/" || url.pathname === "/index.html") {
    sendFile(res, path.join(here, "index.html"), "text/html; charset=utf-8");
    return;
  }
  // 只放出 assets 下的静态图（图标/截图），不允许跳出该目录
  if (url.pathname.startsWith("/assets/")) {
    const rel = decodeURIComponent(url.pathname.slice("/assets/".length));
    const assetsDir = path.join(here, "..", "assets");
    const target = path.join(assetsDir, rel);
    if (!target.startsWith(assetsDir + path.sep) || !/\.(png|jpg|jpeg|webp)$/i.test(target)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    const type = target.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
    sendFile(res, target, type);
    return;
  }
  try {
    if (await handle(req, res, url.pathname)) return;
  } catch (err) {
    res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: String(err && err.message ? err.message : err) }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "not found" }));
});

server.listen(port, host, () => {
  console.log(`dsh-skill-manager demo: http://${host}:${port}`);
  console.log(`fixtures: ${fixtures}`);
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
