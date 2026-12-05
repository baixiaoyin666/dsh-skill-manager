export interface Frontmatter {
  [key: string]: string | boolean | number | undefined;
}

export function parseFrontmatter(source: string): { data: Frontmatter; body: string } {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { data: {}, body: source };
  const data: Frontmatter = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/);
    if (!m) continue;
    let value: string | boolean | number = m[2].trim();
    if (value === "true") value = true;
    else if (value === "false") value = false;
    else if (/^\d+$/.test(value)) value = Number(value);
    else value = value.replace(/^["']|["']$/g, "");
    data[m[1]] = value;
  }
  return { data, body: source.slice(match[0].length) };
}

export function serializeFrontmatter(data: Frontmatter, body: string): string {
  const lines = Object.entries(data).map(([k, v]) => `${k}: ${v}`);
  return `---\n${lines.join("\n")}\n---\n${body}`;
}

export function setDisableModelInvocation(source: string, disabled: boolean): string {
  const { data, body } = parseFrontmatter(source);
  data["disable-model-invocation"] = disabled;
  return serializeFrontmatter(data, body);
}
