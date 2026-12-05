export const name = "skill-manager";
export const inject = ["slots", "locale"] as const;

export function apply(ctx: any): void {
  ctx.slots.register(
    { name: "sidebar.panellist", id: "skill-manager" },
    () => import("./panel.js").then((m) => m.SidebarEntry)
  );
  ctx.slots.register(
    { name: "main", id: "skill-manager" },
    () => import("./panel.js").then((m) => m.SkillPanel)
  );
}
