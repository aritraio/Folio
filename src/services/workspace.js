import { WorkspaceConflictError, isPlainObject } from './validation.js';

// V2 never writes the assignment version's ledger_* browser keys.
const PREFIX = 'folio_v2_workspace:';
const CHANNEL_NAME = 'folio-workspace';
const MAX_CONFLICT_RETRIES = 2;

const TAB_ID =
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

let defaultScope = 'local';
let channel = null;

function getChannel() {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
  } catch {
    channel = null;
  }
  return channel;
}

function broadcastChange(scopeName, rev) {
  const ch = getChannel();
  if (!ch) return;
  try {
    ch.postMessage({ type: 'workspace-updated', scope: scopeName, rev, tabId: TAB_ID });
  } catch {
    /* ignore closed channel */
  }
}

/**
 * Create an isolated workspace client for a given scope.
 * Caches the parsed JSON blob keyed by raw localStorage string to avoid repeated full-blob parsing.
 */
export function createWorkspaceClient(initialScope = 'local') {
  let clientScope = initialScope || 'local';
  let staged = null;
  let cachedRaw = undefined;
  let cachedScope = null;
  let cachedParsed = {};

  const storageKey = () => PREFIX + clientScope;

  function parseRaw(raw) {
    if (!raw) return {};
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Workspace is damaged. Restore a backup in Settings.');
    }
    return value;
  }

  function read() {
    if (staged) return staged;
    const key = storageKey();
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (cachedScope === clientScope && cachedRaw === raw) {
      return cachedParsed;
    }
    const parsed = parseRaw(raw);
    cachedScope = clientScope;
    cachedRaw = raw;
    cachedParsed = parsed;
    return parsed;
  }

  function commitObject(obj, expectedRev = null) {
    const key = storageKey();
    const currentRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    const currentObj = parseRaw(currentRaw);
    const currentRev = Number(currentObj.__meta?.rev || 0);

    if (expectedRev !== null && currentRev !== expectedRev) {
      throw new WorkspaceConflictError();
    }

    const next = {
      ...obj,
      __meta: {
        rev: currentRev + 1,
        updatedAt: new Date().toISOString(),
        tabId: TAB_ID,
      },
    };
    const serialized = JSON.stringify(next);
    localStorage.setItem(key, serialized);
    cachedScope = clientScope;
    cachedRaw = serialized;
    cachedParsed = next;
    broadcastChange(clientScope, currentRev + 1);
    return next;
  }

  function invalidateCache() {
    cachedRaw = undefined;
    cachedScope = null;
    cachedParsed = {};
  }

  return {
    getItem(key) {
      return read()[key] ?? null;
    },
    setItem(key, value) {
      const current = read();
      const next = { ...current, [key]: value };
      if (staged) {
        staged = next;
      } else {
        const expectedRev = Number(current.__meta?.rev || 0);
        commitObject(next, expectedRev);
      }
    },
    removeItem(key) {
      const current = read();
      const next = { ...current };
      delete next[key];
      if (staged) {
        staged = next;
      } else {
        const expectedRev = Number(current.__meta?.rev || 0);
        commitObject(next, expectedRev);
      }
    },
    atomic(change) {
      if (staged) return change();

      let attempt = 0;
      while (attempt <= MAX_CONFLICT_RETRIES) {
        invalidateCache();
        const initial = read();
        const startRev = Number(initial.__meta?.rev || 0);
        staged = { ...initial };
        try {
          const result = change();
          commitObject(staged, startRev);
          return result;
        } catch (err) {
          if (err instanceof WorkspaceConflictError && attempt < MAX_CONFLICT_RETRIES) {
            attempt += 1;
            continue;
          }
          throw err;
        } finally {
          staged = null;
        }
      }
    },
    getReadSnapshot() {
      return { ...read() };
    },
    snapshotWorkspace() {
      const copy = { ...read() };
      delete copy.__meta;
      return copy;
    },
    snapshotWorkspaceForCloud() {
      const copy = {};
      for (const [k, v] of Object.entries(read())) {
        if (k === '__meta') continue;
        if (/^(ledger|folio)_profile_/.test(k)) continue;
        if (k.startsWith('backup_pre_migration_')) continue;
        copy[k] = v;
      }
      return copy;
    },
    restoreWorkspace(value) {
      if (!isPlainObject(value)) {
        throw new Error('Invalid workspace payload.');
      }
      const next = { ...value };
      delete next.__meta;
      invalidateCache();
      const current = read();
      const currentRev = Number(current.__meta?.rev || 0);
      commitObject(next, currentRev);
    },
    setScope(next) {
      clientScope = next || 'local';
      invalidateCache();
    },
    getScope() {
      return clientScope;
    },
    isStaging() {
      return staged !== null;
    },
    invalidateCache,
    getSizeBytes() {
      if (typeof localStorage === 'undefined') return 0;
      const raw = localStorage.getItem(storageKey()) || '';
      return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(raw).length : raw.length * 2;
    },
  };
}

const defaultClient = createWorkspaceClient(defaultScope);

export const workspace = {
  getItem: (key) => defaultClient.getItem(key),
  setItem: (key, value) => defaultClient.setItem(key, value),
  removeItem: (key) => defaultClient.removeItem(key),
};

export function atomic(change) {
  return defaultClient.atomic(change);
}
export function setWorkspaceScope(next) {
  defaultScope = next || 'local';
  defaultClient.setScope(defaultScope);
}
export function getWorkspaceScope() {
  return defaultClient.getScope();
}
export function snapshotWorkspace() {
  return defaultClient.snapshotWorkspace();
}
export function snapshotWorkspaceForCloud() {
  return defaultClient.snapshotWorkspaceForCloud();
}
export function getWorkspaceReadSnapshot() {
  return defaultClient.getReadSnapshot();
}
export function restoreWorkspace(value) {
  return defaultClient.restoreWorkspace(value);
}
export function invalidateWorkspaceCache() {
  return defaultClient.invalidateCache();
}
export function getWorkspaceSizeBytes() {
  return defaultClient.getSizeBytes();
}
export const isStaging = () => defaultClient.isStaging();

export function subscribeWorkspaceChannel(listener) {
  const ch = getChannel();
  if (!ch) return () => {};
  const onMsg = (event) => {
    if (event?.data?.type === 'workspace-updated' && event.data.tabId !== TAB_ID) {
      defaultClient.invalidateCache();
      listener(event.data);
    }
  };
  ch.addEventListener('message', onMsg);
  return () => ch.removeEventListener('message', onMsg);
}
