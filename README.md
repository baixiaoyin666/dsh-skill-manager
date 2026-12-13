# dsh-skill-manager（技能管理大全）

<p align="center"><img src="assets/icon-256.png" width="132" alt="dsh-skill-manager 图标"></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/baixiaoyin666/dsh-skill-manager?style=flat-square&color=blue" alt="License"></a>
  <a href="https://github.com/baixiaoyin666/dsh-skill-manager/releases"><img src="https://img.shields.io/github/v/release/baixiaoyin666/dsh-skill-manager?style=flat-square&color=blue" alt="Release"></a>
  <a href="https://github.com/baixiaoyin666/dsh-skill-manager/stargazers"><img src="https://img.shields.io/github/stars/baixiaoyin666/dsh-skill-manager?style=flat-square" alt="Stars"></a>
  <img src="https://img.shields.io/badge/DSH-plugin-8a2be2?style=flat-square" alt="DSH plug-in">
  <img src="https://img.shields.io/badge/platform-web-brightgreen?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/TypeScript-5.4-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/React-18-61dafb?style=flat-square&logo=react&logoColor=white" alt="React">
</p>

DSH 技能中心：按来源分级浏览全部 skill，支持启用/禁用模型调用、创建、导入、编辑、删除（删除进可恢复回收站）。

> 基于 [`zhu1090093659/dsh-web`](https://github.com/zhu1090093659/dsh-web)（Apache-2.0）的 skill explorer 架构二次开发。本仓库同样采用 **Apache License 2.0**，修改说明见 [NOTICE](NOTICE)。

## 功能

- 按来源分级：bundled / project / user / custom / runtime
- 搜索 + 启用状态过滤 + 来源折叠，偏好存 localStorage
- 本地文件技能启停改写 `disable-model-invocation`
- 插件技能启停写入 `$DSH_HOME/dsh-skill-manager/provider-toggles.json`
- 创建 / 导入（目录一层扫描，只新建不覆盖，rank 裁决）/ 编辑 / 删除入 `.trash`

## 目录结构

```
dsh-skill-manager/
├── package.json
├── tsconfig.json
├── cordis.patch.yml        # dsh.bundle 挂载清单（dsh plugin add 用）
├── screenshots.json        # 市场截图声明
├── .gitignore
├── README.md
├── src/
│   ├── frontmatter.ts      # 轻量 frontmatter 解析
│   ├── http.ts             # 请求体读取与 JSON 窄化
│   ├── loopback.ts         # 回环访问判定
│   ├── access.ts           # 回环守卫薄封装
│   ├── provider-toggles.ts # 插件技能启停状态持久化
│   ├── collect.ts          # 汇总各来源技能与排序
│   ├── import.ts           # 目录扫描导入
│   ├── routes.ts           # HTTP 路由
│   ├── index.ts            # 插件入口
│   └── client/
│       ├── index.ts        # 客户端入口
│       └── panel.tsx       # 技能管理面板
├── test/
│   └── smoke.mjs           # 冒烟测试
├── scripts/
│   ├── release.mjs         # 发版：版本号 / tag / Release 一次对齐
│   └── check-version.mjs   # 校验三处版本是否一致
└── demo/
    ├── server.mjs          # 独立试跑服务（挂载真实路由）
    ├── reset.mjs           # 用 seed 重置试跑数据
    ├── index.html          # 简易管理界面
    ├── seed/               # 只读模板：示例技能（进仓库）
    └── fixtures/           # 运行时数据（由 seed 生成，已 gitignore）
```

## 本地试跑（不依赖 DSH）

只想看效果、还没有 `dsh web` 实例时，可以直接跑独立 demo：它把插件真实的 `createRoutes` 挂到一个本地 HTTP 服务上，界面走的是同一套 `/api/dsh-skill-manager/*` 接口。

![界面](assets/screenshot-1.png)

```bash
npm install
npm run demo        # 会自动先 npm run build
# → http://127.0.0.1:3081
```

- 数据来自 `demo/fixtures`，第一次运行时由 `demo/seed` 自动生成：`.dsh/skills`、`.agents/skills`、`project/.dsh/skills`、`custom-skills` 各放了一个示例技能，另有一个运行时注册的 `runtime-demo` 用来演示 provider 级开关。
- 界面里的启用/禁用、编辑、新建、导入、删除都是**真实写操作**，会直接改写这些 `SKILL.md` 或移入 `.trash`，刷新页面即可看到变化。
- 玩坏了想回到初始状态：

  ```bash
  npm run demo:reset    # 用 demo/seed 覆盖 demo/fixtures，seed 本身不会被改动
  ```

  服务运行中也可以直接执行，刷新页面就是干净的 6 个示例技能。
- 想换一套数据：`DEMO_ROOT=/path/to/your HOME npm run demo`；换端口用 `PORT=3099 npm run demo`。
- 服务只监听 `127.0.0.1`，与插件的回环访问限制一致。

## 安装

推荐用 Release 附件里的预构建包，不用本地构建（包里已带 `dist/`）：

```bash
dsh plugin --profile web add -w "https://github.com/baixiaoyin666/dsh-skill-manager/releases/latest/download/dsh-skill-manager.tgz"
```

从源码安装也可以，但要自己先构建：

```bash
pnpm install
pnpm build
dsh plugin --profile web add link:$(pwd)
```

重启 `dsh web`，侧边栏出现「技能管理大全」。

> 包名是 `@baixiaoyin666/dsh-skill-manager`。npm 上另有一个同名的 `dsh-skill-manager`，是别人的项目，与本仓库无关——别装错。

## 验证

```bash
curl -s http://127.0.0.1:3080/api/dsh-skill-manager/health
pnpm smoke
```

## API

`/api/dsh-skill-manager/` 下：`list` `read` `set-enabled` `set-provider-enabled` `update` `create` `import` `delete` `health`。默认仅回环访问。

## 版本与发版

版本号三处必须一致：`package.json`、git tag（`vX.Y.Z`）、GitHub Release。发版脚本一次做完，不用手动对：

```bash
npm run release 0.2.0      # 改版本号 → tsc 检查 → 提交 → 打 tag → 推送 → 建 Release → 传 tarball
npm run release -- 0.2.0 --dry-run   # 只校验，顺带预览这一版的说明
```

- 工作区不干净会直接拒绝，避免把无关改动裹进发版提交。
- 版本号没变时（比如首次给已有版本补打 tag），只打 tag、不产生空提交。
- `--no-push` 只做本地提交与 tag，`--no-release` 跳过 GitHub Release，`--no-tarball` 跳过预构建包上传。
- **每版都会自动写一份详细说明**，不再用 `--generate-notes` 那种只有标题的列表。说明里固定包含：这一版一句话概括、按 `feat`/`fix`/`perf`/`docs` 分类的逐条变更（带短 hash 与提交正文）、变更文件清单（新增/修改/删除计数）、升级命令、发版校验项和与上一版的 diff 链接。来源就是提交历史，所以提交信息要写清「改了什么、为什么」。
- 想自己补一段人话，写个文件传给 `--notes`，会排在自动清单前面：

  ```bash
  npm run release -- 0.2.0 --notes 本版说明.md
  ```

- 已经发出去的版本想改说明（补细节或修正），不用重发版：

  ```bash
  npm run release -- --notes-only v0.1.3     # 重新生成并覆盖那版的 Release 说明
  npm run notes v0.1.3                       # 只打印，不推送
  ```

- 发版最后会 `npm pack` 出 `dsh-skill-manager.tgz` 传到该 Release。文件名**不带版本号**且走 `latest/download/`，所以新版一发布，`.../releases/latest/download/dsh-skill-manager.tgz` 自动指向新包，不会像带版本号的文件名那样在下次发版后 404。
- 随时核对三处是否同步：

  ```bash
  npm run version:check
  ```

  README 顶部的版本徽章读的是 GitHub Release（`shields.io/github/v/release`），所以发版后自动跟着变，不用手改。

## 上架 / 市场同步

插件市场（dsh-market 的 Discover、`plugin_market` 工具）读的是 [`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 生成的索引 `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`。这条链路上有三道门，缺一道市场里就看不到这一版：

1. **条目**：`data/plugins/<owner>__<repo>.yml` 合并进列表（投稿 PR）。
2. **npm 包**：索引里的 8000 多条全是 npm 版本，`versions[].source.type` 全是 `npm`。只挂 GitHub 的条目会出现在网站上，但进不了索引，也不显示版本。
3. **归属**：npm 包的 `repository` 必须指回本仓库，市场才把包挂到条目上。

所以「每发一版同步上架」= 发版 + `npm publish`，索引下次构建自动跟上，不需要再提 PR。发版脚本跑完会自动核对一次：

```bash
npm run market:check          # npm latest / 条目 / icon / tarball
npm run market:check --full   # 额外拉索引，看市场认到的版本
```

发版脚本的第 7.5 步会 `npm publish --access public`（`--no-npm` 可跳过）；没登录 npm 时会打印一行提示而不是失败。登录方式（一次性）：

```bash
npm login --registry=https://registry.npmjs.org     # 或 npm config set //registry.npmjs.org/:_authToken=<token>
```

## 已知限制

- 插件技能开关是**面板视图决策**，不卸载宿主注册表。
- 纯运行时技能无写控件。
- Frontmatter 为轻量解析，复杂 YAML 请用官方 provider。
