'use strict';

const fs = require('node:fs');
const path = require('node:path');

function assertString(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Agent ${field} must be a non-empty string`);
  }
  return value.trim();
}

function normalizeAgent(raw, filePath) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid agent JSON: ${filePath}`);
  }
  const projectId = assertString(raw.projectId, 'projectId');
  const id = assertString(raw.id, 'id');
  const name = assertString(raw.name || id, 'name');
  const systemPrompt = typeof raw.systemPrompt === 'string' ? raw.systemPrompt : '';
  const skills = Array.isArray(raw.skills) ? raw.skills.map(String) : [];
  const knowledgeSources = Array.isArray(raw.knowledgeSources)
    ? raw.knowledgeSources.map(String)
    : [];

  if (raw.llm || raw.model || raw.apiKey || raw.LLM_API_KEY) {
    throw new Error(`Agent must not embed model credentials: ${filePath}`);
  }

  return {
    projectId,
    id,
    name,
    description: typeof raw.description === 'string' ? raw.description : '',
    systemPrompt,
    skills,
    knowledgeSources,
    filePath,
  };
}

function agentKey(projectId, id) {
  return `${projectId}::${id}`;
}

function createAgentRegistry(agentsDir) {
  const dir = path.resolve(agentsDir);
  const byKey = new Map();

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    const filePath = path.join(dir, file);
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (err) {
      throw new Error(`Failed to parse agent file ${filePath}: ${err.message}`);
    }
    const agent = normalizeAgent(raw, filePath);
    const key = agentKey(agent.projectId, agent.id);
    if (byKey.has(key)) {
      throw new Error(`Duplicate agent id: ${key}`);
    }
    byKey.set(key, agent);
  }

  return {
    get(projectId, id) {
      return byKey.get(agentKey(projectId, id)) || null;
    },
    listPublic() {
      return [...byKey.values()].map((a) => ({
        projectId: a.projectId,
        id: a.id,
        name: a.name,
        description: a.description,
        skills: [...a.skills],
        knowledgeSources: [...a.knowledgeSources],
      }));
    },
    size() {
      return byKey.size;
    },
    keys() {
      return [...byKey.keys()];
    },
  };
}

module.exports = { createAgentRegistry, agentKey, normalizeAgent };
