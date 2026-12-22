// Pure helpers for the GCP project selector options.
//
// Cloud Resource Manager `projects.create` returns an Operation LRO, and
// `projects.list` is eventually consistent: a project that was just created
// can be absent from the first list response(s). The wizard must show the new
// project immediately and keep it pinned across refreshes until the server
// list includes it — then the canonical server entry takes over (deduped by
// projectId).

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

const nonEmptyString = (value) => (typeof value === 'string' && value.trim() ? value.trim() : '');

// Normalize a project resource (or the LRO returned by projects.create, which
// wraps the resource in `.response`) to the exact shape the dropdown renders:
// `{ projectId, name, lifecycleState }`.
export const normalizeProjectOption = (project, fallback = {}) => {
  const raw = isObject(project) ? project : {};
  const source = isObject(raw.response) && !raw.projectId ? raw.response : raw;
  const fb = isObject(fallback) ? fallback : {};
  const projectId = nonEmptyString(source.projectId) || nonEmptyString(fb.projectId);
  if (!projectId) return null;
  // An Operation LRO carries its own `name` (`operations/...`) which is not
  // the project's display name.
  const sourceIsOperation =
    source === raw &&
    (Object.prototype.hasOwnProperty.call(raw, 'done') ||
      (typeof raw.name === 'string' && raw.name.startsWith('operations/')));
  const name =
    nonEmptyString(sourceIsOperation ? '' : source.name) ||
    nonEmptyString(fb.name) ||
    projectId;
  const lifecycleState =
    nonEmptyString(source.lifecycleState) || nonEmptyString(fb.lifecycleState) || 'ACTIVE';
  return { projectId, name, lifecycleState };
};

// Insert or replace a project in the options list, deduplicated by projectId.
// Keeps the existing position when the project is already present.
export const upsertProjectOption = (projects = [], candidate) => {
  const normalized = normalizeProjectOption(candidate);
  if (!normalized) return Array.isArray(projects) ? projects.slice() : [];
  const list = Array.isArray(projects) ? projects : [];
  let found = false;
  const next = [];
  for (const entry of list) {
    const option = normalizeProjectOption(entry);
    if (!option) continue;
    if (option.projectId === normalized.projectId) {
      if (!found) next.push(normalized);
      found = true;
    } else {
      next.push(option);
    }
  }
  if (!found) next.push(normalized);
  return next;
};

// State transition for a successfully created (or reused) project: normalize
// it into the selector shape, upsert it into the options list, pin it against
// eventual-consistency refreshes, and return the projectId to auto-select.
export const applyCreatedProject = ({
  projects = [],
  pinnedProjects = [],
  createdProject,
} = {}) => {
  const normalized = normalizeProjectOption(createdProject, { lifecycleState: 'ACTIVE' });
  if (!normalized) {
    return {
      projects: upsertProjectOption(projects, null),
      pinnedProjects: Array.isArray(pinnedProjects) ? pinnedProjects.slice() : [],
      selectedProjectId: '',
    };
  }
  return {
    projects: upsertProjectOption(projects, normalized),
    pinnedProjects: upsertProjectOption(pinnedProjects, normalized),
    selectedProjectId: normalized.projectId,
  };
};

const optionMap = (projects) => {
  const map = new Map();
  for (const entry of Array.isArray(projects) ? projects : []) {
    const option = normalizeProjectOption(entry);
    if (option && !map.has(option.projectId)) map.set(option.projectId, option);
  }
  return map;
};

// Merge a fresh server list with locally created projects ("pins") that the
// eventually-consistent list may not return yet. Server entries are canonical
// and win on duplicate projectId; any missing pin is appended once.
export const reconcileProjectOptions = (serverProjects = [], pinnedProjects = []) => {
  const merged = [];
  for (const [projectId, option] of optionMap(serverProjects)) {
    merged.push(option);
  }
  const seen = new Set(merged.map((p) => p.projectId));
  for (const option of optionMap(pinnedProjects).values()) {
    if (seen.has(option.projectId)) continue;
    seen.add(option.projectId);
    merged.push(option);
  }
  return merged;
};

// Pins whose projectId has not yet appeared in the server list. Callers keep
// only these so the pin is released once the canonical entry is visible.
export const unresolvedPinnedProjects = (pinnedProjects = [], serverProjects = []) => {
  const serverIds = new Set(optionMap(serverProjects).keys());
  return Array.from(optionMap(pinnedProjects).values()).filter(
    (option) => !serverIds.has(option.projectId)
  );
};
