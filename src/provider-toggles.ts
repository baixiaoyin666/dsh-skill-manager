import * as fs from "node:fs";
import * as path from "node:path";

export interface ProviderSkillIdentity {
  provider: string;
  skillName: string;
}

export class ProviderToggles {
  private file: string;
  private data: Record<string, boolean> = {};

  constructor(dshHome: string) {
    const dir = path.join(dshHome, "dsh-skill-manager");
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, "provider-toggles.json");
    if (fs.existsSync(this.file)) {
      try { this.data = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { this.data = {}; }
    }
  }

  private key(provider: string, skillName: string): string {
    return `${provider}::${skillName}`;
  }

  isDisabled(provider: string, skillName: string): boolean {
    return this.data[this.key(provider, skillName)] === true;
  }

  disable(provider: string, skillName: string, freshHasRow: boolean): boolean {
    if (!freshHasRow) return false;
    this.data[this.key(provider, skillName)] = true;
    this.persistAtomically();
    return true;
  }

  enable(provider: string, skillName: string): void {
    delete this.data[this.key(provider, skillName)];
    this.persistAtomically();
  }

  private persistAtomically(): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), "utf8");
    fs.renameSync(tmp, this.file);
  }
}
