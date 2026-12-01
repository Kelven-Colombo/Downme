// Factory presets are read-only JSON files; the only thing editable on them is "Baixar capa",
// stored as an override so "Restaurar padrão" can undo it. User presets live in user-presets.json
// and can be created, duplicated, edited and deleted.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from './jsonStore.js';
import { normalizeUserPreset } from './presetSchema.js';

export const FACTORY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'presets');

const byKindAndOrder = (a, b) => (a.kind === b.kind ? a.order - b.order : a.kind.localeCompare(b.kind));

export function loadFactoryPresets(dir = FACTORY_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .sort(byKindAndOrder);
}

export class PresetStore {
  constructor(dataDir, factoryDir = FACTORY_DIR) {
    this.overridesFile = path.join(dataDir, 'preset-overrides.json');
    this.userFile = path.join(dataDir, 'user-presets.json');
    this.factory = loadFactoryPresets(factoryDir);
    this.overrides = readJson(this.overridesFile, {});
    // Re-validate on load so a hand-edited or older file can't break downloads.
    this.user = readJson(this.userFile, [])
      .filter((p) => p && typeof p.id === 'string')
      .map((p) => normalizeUserPreset(p, { id: p.id, order: p.order }));
  }

  applyOverride(p) {
    const merged = structuredClone(p);
    merged.modified = false;
    const o = this.overrides[p.id];
    if (o && merged.cover && typeof o.coverEmbed === 'boolean' && o.coverEmbed !== merged.cover.embed) {
      merged.cover.embed = o.coverEmbed;
      merged.modified = true;
    }
    return merged;
  }

  list() {
    return [...this.factory.map((p) => this.applyOverride(p)), ...this.user.map((p) => structuredClone(p)).sort(byKindAndOrder)];
  }

  get(id) {
    const f = this.factory.find((x) => x.id === id);
    if (f) return this.applyOverride(f);
    const u = this.user.find((x) => x.id === id);
    return u ? structuredClone(u) : null;
  }

  saveUser() {
    writeJson(this.userFile, this.user);
  }

  setCoverEmbed(id, embed) {
    const u = this.user.find((x) => x.id === id);
    if (u) {
      if (u.cover.unsupported) return null;
      u.cover.embed = !!embed;
      this.saveUser();
      return this.get(id);
    }
    const p = this.factory.find((x) => x.id === id);
    if (!p || !p.cover) return null;
    this.overrides[id] = { ...(this.overrides[id] || {}), coverEmbed: !!embed };
    writeJson(this.overridesFile, this.overrides);
    return this.get(id);
  }

  reset(id) {
    if (!this.factory.find((x) => x.id === id)) return null;
    delete this.overrides[id];
    writeJson(this.overridesFile, this.overrides);
    return this.get(id);
  }

  nextOrder() {
    return 100 + this.user.reduce((max, p) => Math.max(max, p.order - 100 + 1), 0);
  }

  create(input) {
    const preset = normalizeUserPreset(input || {}, { id: `user-${randomUUID().slice(0, 8)}`, order: this.nextOrder() });
    this.user.push(preset);
    this.saveUser();
    return structuredClone(preset);
  }

  duplicate(id) {
    const src = this.get(id);
    if (!src) return null;
    return this.create({ ...src, name: `${src.name} (cópia)`.slice(0, 40) });
  }

  update(id, input) {
    const i = this.user.findIndex((x) => x.id === id);
    if (i === -1) return null;
    // Kind never changes on edit: an audio preset stays audio.
    this.user[i] = normalizeUserPreset({ ...input, kind: this.user[i].kind }, { id, order: this.user[i].order });
    this.saveUser();
    return structuredClone(this.user[i]);
  }

  remove(id) {
    const i = this.user.findIndex((x) => x.id === id);
    if (i === -1) return false;
    this.user.splice(i, 1);
    this.saveUser();
    return true;
  }
}
