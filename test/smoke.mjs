#!/usr/bin/env node
const BASE = "http://127.0.0.1:3080/api/dsh-skill-manager";

async function json(path, init) {
  const res = await fetch(`${BASE}${path}`, init);
  const body = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  console.log("✓ health", await json("/health"));

  const { skills } = await json("/list");
  console.log(`✓ list: ${skills.length} skills`);

  const target = skills.find((s) => s.path && s.marker === "file");
  if (target) {
    await json("/set-enabled", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: target.name, path: target.path, enabled: !target.modelInvocable }),
    });
    console.log(`✓ set-enabled: ${target.name}`);
  }

  const name = `smoke-${Date.now()}`;
  const created = await json("/create", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, description: "smoke", content: "body", scope: "user" }),
  });
  console.log(`✓ create: ${created.path}`);

  await json("/delete", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, path: created.path }),
  });
  console.log("✓ delete");
  console.log("\nAll smoke checks passed.");
}

main().catch((err) => { console.error("✗", err); process.exit(1); });
