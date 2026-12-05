import * as os from "node:os";
import * as path from "node:path";
import { createRoutes } from "./routes.js";
import { ProviderToggles } from "./provider-toggles.js";
import { normalizeSkillRoots, type CollectOptions } from "./collect.js";

export interface PluginConfig {
  customSkillDirs?: string[];
  dshHome?: string;
  agentsHome?: string;
}

export function activate(_ctx: unknown, config: PluginConfig = {}) {
  const dshHome = config.dshHome ?? path.join(os.homedir(), ".dsh");
  const agentsHome = config.agentsHome ?? path.join(os.homedir(), ".agents");
  const customSkillDirs = normalizeSkillRoots(config.customSkillDirs ?? []);
  const toggles = new ProviderToggles(dshHome);

  const resolveOptions = async (cwd?: string): Promise<CollectOptions> => ({
    projectRoots: [cwd ?? process.cwd()],
    dshHome,
    agentsHome,
    customSkillDirs,
    runtimeSkills: [],
  });

  return { handle: createRoutes(resolveOptions, toggles) };
}
