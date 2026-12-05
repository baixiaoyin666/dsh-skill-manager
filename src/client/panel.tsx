import * as React from "react";

const API = "/api/dsh-skill-manager";
const PREFS_KEY = "dsh-skill-manager:view-prefs";

interface SkillEntry {
  name: string;
  description: string;
  source: string;
  path?: string;
  provider?: string;
  modelInvocable: boolean;
  marker: "file" | "provider-file" | "runtime-only";
}

type Tab = "skills" | "create" | "import" | "edit";
type EnabledFilter = "all" | "on" | "off";

interface ViewPrefs { enabled: EnabledFilter; collapsedSources: string[]; query: string; }

function loadPrefs(): ViewPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { enabled: "all", collapsedSources: [], query: "" };
    const parsed = JSON.parse(raw);
    return {
      enabled: parsed.enabled ?? "all",
      collapsedSources: Array.isArray(parsed.collapsedSources) ? parsed.collapsedSources : [],
      query: typeof parsed.query === "string" ? parsed.query : "",
    };
  } catch { return { enabled: "all", collapsedSources: [], query: "" }; }
}

function savePrefs(prefs: ViewPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

class SkillPanelController {
  private snapshot: { tab: Tab; editing: SkillEntry | undefined } = { tab: "skills", editing: undefined };
  private listeners = new Set<() => void>();
  getSnapshot() { return this.snapshot; }
  subscribe(fn: () => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit() { this.listeners.forEach((fn) => fn()); }
  setTab(tab: Tab) { this.snapshot = { ...this.snapshot, tab }; this.emit(); }
  openEdit(skill: SkillEntry) { this.snapshot = { tab: "edit", editing: skill }; this.emit(); }
}

const controller = new SkillPanelController();

function filterSkills(skills: SkillEntry[], query: string, enabled: EnabledFilter): SkillEntry[] {
  const q = query.trim().toLowerCase();
  return skills
    .filter((s) => enabled === "all" || (enabled === "on" ? s.modelInvocable : !s.modelInvocable))
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
    .sort((a, b) => {
      const aHit = a.name.toLowerCase().includes(q) ? 0 : 1;
      const bHit = b.name.toLowerCase().includes(q) ? 0 : 1;
      return aHit - bHit;
    });
}

function ListTab({ reloadKey }: { reloadKey: number }) {
  const [skills, setSkills] = React.useState<SkillEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState(() => loadPrefs().query);
  const [enabled, setEnabled] = React.useState<EnabledFilter>(() => loadPrefs().enabled);
  const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set(loadPrefs().collapsedSources));

  const load = React.useCallback(async () => {
    setLoading(true);
    const res = await fetch(`${API}/list`);
    const data = await res.json();
    setSkills(data.skills ?? []);
    setLoading(false);
  }, []);

  React.useEffect(() => { void load(); }, [load, reloadKey]);
  React.useEffect(() => { savePrefs({ query, enabled, collapsedSources: [...collapsed] }); }, [query, enabled, collapsed]);

  const toggle = async (s: SkillEntry) => {
    if (s.marker === "provider-file" && s.provider) {
      await fetch(`${API}/set-provider-enabled`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider: s.provider, name: s.name, enabled: !s.modelInvocable }),
      });
    } else if (s.path) {
      await fetch(`${API}/set-enabled`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: s.name, path: s.path, enabled: !s.modelInvocable }),
      });
    }
    await load();
  };

  const remove = async (s: SkillEntry) => {
    if (!s.path) return;
    await fetch(`${API}/delete`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: s.name, path: s.path }),
    });
    await load();
  };

  if (loading) return <div>加载中…</div>;

  const filtered = filterSkills(skills, query, enabled);
  const grouped = new Map<string, SkillEntry[]>();
  for (const s of filtered) {
    const list = grouped.get(s.source) ?? [];
    list.push(s);
    grouped.set(s.source, list);
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input placeholder="搜索技能名或描述…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={enabled} onChange={(e) => setEnabled(e.target.value as EnabledFilter)}>
          <option value="all">全部</option>
          <option value="on">已启用</option>
          <option value="off">已禁用</option>
        </select>
      </div>
      {[...grouped.entries()].map(([source, entries]) => {
        const isCollapsed = collapsed.has(source);
        return (
          <div key={source} style={{ marginBottom: 16 }}>
            <h3 style={{ cursor: "pointer" }} onClick={() => {
              const next = new Set(collapsed);
              isCollapsed ? next.delete(source) : next.add(source);
              setCollapsed(next);
            }}>
              {isCollapsed ? "▸" : "▾"} {source} ({entries.length})
            </h3>
            {!isCollapsed && (
              <ul>
                {entries.map((s) => (
                  <li key={`${s.source}:${s.name}`}>
                    <strong>{s.name}</strong>
                    <p>{s.description}</p>
                    <button onClick={() => toggle(s)} disabled={s.marker === "runtime-only"}>
                      {s.modelInvocable ? "禁用" : "启用"}
                    </button>
                    {s.path && <button onClick={() => controller.openEdit(s)}>编辑</button>}
                    {s.path && <button onClick={() => remove(s)}>删除</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CreateTab({ onDone }: { onDone: () => void }) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [content, setContent] = React.useState("");
  const [scope, setScope] = React.useState<"user" | "project">("user");
  const [message, setMessage] = React.useState("");

  const submit = async () => {
    setMessage("");
    const res = await fetch(`${API}/create`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, description, content, scope }),
    });
    const data = await res.json();
    if (res.ok) { setMessage(`已创建：${data.path}`); onDone(); }
    else setMessage(`失败：${data.error}`);
  };

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <input placeholder="技能名（kebab-case）" value={name} onChange={(e) => setName(e.target.value)} />
      <input placeholder="描述" value={description} onChange={(e) => setDescription(e.target.value)} />
      <select value={scope} onChange={(e) => setScope(e.target.value as "user" | "project")}>
        <option value="user">用户级 (~/.dsh/skills)</option>
        <option value="project">项目级 (.dsh/skills)</option>
      </select>
      <textarea placeholder="SKILL.md 正文" rows={10} value={content} onChange={(e) => setContent(e.target.value)} />
      <button onClick={submit}>创建</button>
      {message && <p>{message}</p>}
    </div>
  );
}

function EditTab({ skill }: { skill: SkillEntry }) {
  const [description, setDescription] = React.useState("");
  const [whenToUse, setWhenToUse] = React.useState("");
  const [body, setBody] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);
  const [message, setMessage] = React.useState("");

  React.useEffect(() => {
    if (!skill.path) return;
    const params = new URLSearchParams({ name: skill.name, path: skill.path });
    fetch(`${API}/read?${params}`).then(async (res) => {
      const data = await res.json();
      if (res.ok) { setDescription(data.description); setWhenToUse(data.whenToUse); setBody(data.body); setLoaded(true); }
    });
  }, [skill]);

  const submit = async () => {
    const res = await fetch(`${API}/update`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: skill.name, path: skill.path, description, whenToUse, content: body }),
    });
    setMessage(res.ok ? "已保存" : "保存失败");
  };

  if (!loaded) return <div>加载中…</div>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <h3>编辑：{skill.name}</h3>
      <input placeholder="描述" value={description} onChange={(e) => setDescription(e.target.value)} />
      <input placeholder="适用场景" value={whenToUse} onChange={(e) => setWhenToUse(e.target.value)} />
      <textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} />
      <button onClick={submit}>保存</button>
      {message && <p>{message}</p>}
    </div>
  );
}

function ImportTab({ onDone }: { onDone: () => void }) {
  const [dir, setDir] = React.useState("");
  const [scope, setScope] = React.useState<"user" | "project">("user");
  const [message, setMessage] = React.useState("");

  const submit = async () => {
    setMessage("");
    const res = await fetch(`${API}/import`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ dir, scope }),
    });
    const data = await res.json();
    if (res.ok) { setMessage(`新建 ${data.created.length}，跳过 ${data.skipped.length}`); onDone(); }
    else setMessage(`失败：${data.error}`);
  };

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <input placeholder="宿主机目录路径" value={dir} onChange={(e) => setDir(e.target.value)} />
      <select value={scope} onChange={(e) => setScope(e.target.value as "user" | "project")}>
        <option value="user">用户级</option>
        <option value="project">项目级</option>
      </select>
      <button onClick={submit}>导入</button>
      {message && <p>{message}</p>}
    </div>
  );
}

export function SidebarEntry() {
  return <div className="dsh-skill-manager-entry">技能管理大全</div>;
}

export function SkillPanel() {
  const snap = React.useSyncExternalStore(
    controller.subscribe.bind(controller),
    controller.getSnapshot.bind(controller)
  );
  const [reloadKey, setReloadKey] = React.useState(0);
  const reload = () => { setReloadKey((k) => k + 1); controller.setTab("skills"); };

  return (
    <div data-dsh-plugin="skill-manager">
      <h2>技能管理大全</h2>
      <div data-dsh-part="tab-bar" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {(["skills", "create", "import"] as Tab[]).map((t) => (
          <button key={t} data-dsh-part="tab" onClick={() => controller.setTab(t)}>{t}</button>
        ))}
        {snap.editing && <button data-dsh-part="tab" onClick={() => controller.setTab("edit")}>编辑</button>}
      </div>
      {snap.tab === "skills" && <ListTab reloadKey={reloadKey} />}
      {snap.tab === "create" && <CreateTab onDone={reload} />}
      {snap.tab === "import" && <ImportTab onDone={reload} />}
      {snap.tab === "edit" && snap.editing && <EditTab skill={snap.editing} />}
    </div>
  );
}
