'use strict';

const fs = require('node:fs');
const path = require('node:path');

function isInsideDir(rootDir, candidatePath) {
  const root = path.resolve(rootDir);
  const candidate = path.resolve(candidatePath);
  const rel = path.relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveInside(skillRoot, relativePath, label) {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error(`${label} path is required`);
  }
  if (path.isAbsolute(relativePath)) {
    throw new Error(`${label} must be a relative path inside the skill package`);
  }
  const resolved = path.resolve(skillRoot, relativePath);
  if (!isInsideDir(skillRoot, resolved)) {
    throw new Error(`${label} escapes skill package directory: ${relativePath}`);
  }
  return resolved;
}

function readManifest(skillRoot) {
  const manifestPath = path.join(skillRoot, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest.json in ${skillRoot}`);
  }
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid manifest.json in ${skillRoot}`);
  }
  const id = String(raw.id || path.basename(skillRoot)).trim();
  if (!id) throw new Error(`Skill id missing in ${manifestPath}`);
  return {
    id,
    name: String(raw.name || id),
    description: typeof raw.description === 'string' ? raw.description : '',
    version: String(raw.version || '1.0.0'),
    actions: Array.isArray(raw.actions) ? raw.actions.map(String) : [],
    entry: raw.entry || 'SKILL.md',
    runtime: raw.runtime || null,
    contract: raw.contract || null,
    kind: raw.kind || (raw.runtime ? 'deterministic' : 'prompt'),
  };
}

function loadSkillPackage(skillRoot) {
  const manifest = readManifest(skillRoot);
  const entryPath = resolveInside(skillRoot, manifest.entry, 'entry');
  if (!fs.existsSync(entryPath)) {
    throw new Error(`Skill entry not found: ${entryPath}`);
  }
  const skillMd = fs.readFileSync(entryPath, 'utf8');

  let contract = null;
  if (manifest.contract) {
    const contractPath = resolveInside(skillRoot, manifest.contract, 'contract');
    contract = JSON.parse(fs.readFileSync(contractPath, 'utf8'));
  }

  let runtime = null;
  let runFn = null;
  if (manifest.runtime) {
    const runtimePath = resolveInside(skillRoot, manifest.runtime, 'runtime');
    // eslint-disable-next-line import/no-dynamic-require, global-require
    runtime = require(runtimePath);
    runFn = runtime.safeRun || runtime.run;
    if (typeof runFn !== 'function') {
      throw new Error(`Skill runtime must export safeRun or run: ${runtimePath}`);
    }
  }

  return {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
    actions: manifest.actions,
    kind: manifest.kind,
    skillMd,
    contract,
    runtime,
    run: runFn,
    root: skillRoot,
  };
}

function createSkillLoader(skillsDir) {
  const dir = path.resolve(skillsDir);
  const byId = new Map();

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (ent.name.startsWith('.')) continue;
    const skillRoot = path.join(dir, ent.name);
    const skill = loadSkillPackage(skillRoot);
    if (byId.has(skill.id)) {
      throw new Error(`Duplicate skill id: ${skill.id}`);
    }
    byId.set(skill.id, skill);
  }

  return {
    get(id) {
      return byId.get(id) || null;
    },
    select(ids) {
      const list = Array.isArray(ids) ? ids : [];
      return list.map((id) => {
        const skill = byId.get(id);
        if (!skill) throw new Error(`Unknown skill: ${id}`);
        return skill;
      });
    },
    listPublic() {
      return [...byId.values()].map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        version: s.version,
        actions: [...s.actions],
        kind: s.kind,
      }));
    },
    size() {
      return byId.size;
    },
  };
}

module.exports = {
  createSkillLoader,
  loadSkillPackage,
  resolveInside,
  isInsideDir,
};
