import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { profileFacts } from "./company-profiles.js";
import { normalizeRequirements } from "./material-policy.js";
import type { Database, User } from "./types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../data");
const file = path.join(root, "store.json");

const emptyDb = (): Database => ({ users: [], projects: [], materials: [], tasks: [], purchases: [], sessions: [] });

export function hashPassword(password: string, salt = randomUUID()): string {
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

class JsonStore {
  private db: Database = emptyDb();
  private writeChain = Promise.resolve();

  async init() {
    await mkdir(root, { recursive: true });
    try {
      this.db = JSON.parse(await readFile(file, "utf8")) as Database;
    } catch {
      this.db = emptyDb();
    }
    this.db.tasks.filter((task) => task.status === "running").forEach((task) => {
      task.status = "queued";
      task.progress = 0;
      delete task.startedAt;
    });
    this.db.tasks.forEach((task) => { task.events ??= []; });
    this.db.tasks.filter((task) => task.status === "failed" && task.error?.startsWith("前置任务")).forEach((task) => {
      task.status = "cancelled";
    });
    this.db.tasks.filter((task) => task.type === "material_extraction" && task.status === "failed" && task.materialId).forEach((task) => {
      const material = this.db.materials.find((item) => item.id === task.materialId && item.projectId === task.projectId);
      if (material?.status === "processing") material.status = "failed";
      const replacement = this.db.tasks.find((item) => item.materialId === task.materialId && item.status === "completed" && item.createdAt > task.createdAt);
      if (replacement) task.supersededBy = replacement.id;
    });
    this.db.materials.forEach((material) => {
      material.attachmentPolicy ??= material.fileName?.toLowerCase().endsWith(".pdf") ? "embed_scan_pages" : material.fileName ? "embed_original" : "text_only";
    });
    this.db.projects.forEach((project) => {
      if (project.analysis) project.analysis.requiredMaterials = normalizeRequirements(project.analysis.requiredMaterials);
    });
    this.db.users.forEach((user) => {
      user.companyProfiles ??= [];
      if (user.company && user.companyProfiles.length === 0) {
        const now = new Date().toISOString();
        const profile = { id: randomUUID(), alias: user.company.companyName, ...user.company, createdAt: now, updatedAt: now };
        user.companyProfiles.push(profile);
        user.defaultCompanyProfileId = profile.id;
      }
      const selected = user.companyProfiles.find((item) => item.id === user.defaultCompanyProfileId) ?? user.companyProfiles[0];
      if (selected) {
        user.defaultCompanyProfileId = selected.id;
        user.company = profileFacts(selected);
      }
    });
    await this.save();
  }

  data() {
    return this.db;
  }

  async save() {
    this.writeChain = this.writeChain.then(async () => {
      const temp = `${file}.tmp`;
      await writeFile(temp, JSON.stringify(this.db, null, 2));
      await rename(temp, file);
    });
    return this.writeChain;
  }
}

export const store = new JsonStore();
