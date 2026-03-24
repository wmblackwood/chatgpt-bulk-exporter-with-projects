(() => {
  'use strict';

  const CONFIG = {
    BASE_URL: 'https://chatgpt.com/backend-api',
    SESSION_URL: 'https://chatgpt.com/api/auth/session',
    ROOT_PAGE_SIZE: 100,
    PROJECT_PAGE_SIZE: 50,
    DELAY_BETWEEN_FETCHES: 700,
    DELAY_BETWEEN_PAGES: 250,
    MAX_RETRIES: 5,
    INITIAL_BACKOFF: 500,
    MAX_BACKOFF: 10000,
    INCLUDE_ARCHIVED: true,
    INCLUDE_PROJECTS: true,
  };

  if (typeof window.showDirectoryPicker !== 'function') {
    throw new Error('This script requires showDirectoryPicker(). Use Chrome or Edge.');
  }

  const existing = document.getElementById('chatgpt-export-launcher');
  if (existing) existing.remove();

  const launcher = document.createElement('button');
  launcher.id = 'chatgpt-export-launcher';
  launcher.textContent = 'Start ChatGPT Export';
  Object.assign(launcher.style, {
    position: 'fixed',
    top: '20px',
    right: '20px',
    zIndex: '2147483647',
    padding: '12px 16px',
    background: '#10a37f',
    color: '#fff',
    border: 'none',
    borderRadius: '10px',
    fontSize: '14px',
    fontWeight: '600',
    cursor: 'pointer',
    boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
  });
  document.body.appendChild(launcher);

  const log = (...args) => console.log('[Export]', ...args);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function getCookie(name) {
    const match = document.cookie
      .split(';')
      .find((c) => c.trim().startsWith(name + '='));
    return match ? match.split('=').slice(1).join('=').trim() : null;
  }

  function getAccountId() {
    return getCookie('_account');
  }

  async function getAccessToken() {
    const resp = await fetch(CONFIG.SESSION_URL, { credentials: 'include' });
    if (!resp.ok) throw new Error('Failed to get session');
    const data = await resp.json();
    if (!data.accessToken) throw new Error('No access token found');
    return data.accessToken;
  }

  function buildHeaders(token) {
    const headers = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    };

    const accountId = getAccountId();
    if (accountId) headers['Chatgpt-Account-Id'] = accountId;

    const oaiDid = getCookie('oai-did');
    if (oaiDid) headers['oai-device-id'] = oaiDid;

    return headers;
  }

  async function fetchRetry(url, headers) {
    let delay = CONFIG.INITIAL_BACKOFF;

    for (let i = 0; i < CONFIG.MAX_RETRIES; i++) {
      const resp = await fetch(url, {
        headers,
        credentials: 'include',
      });

      if (resp.ok) return resp;

      if (resp.status === 429 || (resp.status >= 500 && resp.status < 600)) {
        await sleep(delay);
        delay = Math.min(delay * 2, CONFIG.MAX_BACKOFF);
        continue;
      }

      const body = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status}${body ? ' | ' + body.slice(0, 300) : ''}`);
    }

    throw new Error('Failed after retries: ' + url);
  }

  function cleanName(name) {
    const cleaned = (name || 'Untitled')
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\.+$/g, '')
      .trim()
      .slice(0, 120);

    return cleaned || 'Untitled';
  }

  async function ensureDir(parentHandle, dirName) {
    return await parentHandle.getDirectoryHandle(cleanName(dirName), { create: true });
  }

  const usedNames = new WeakMap();

  async function writeJson(dirHandle, baseName, data) {
    const safeBase = cleanName(baseName);

    if (!usedNames.has(dirHandle)) usedNames.set(dirHandle, new Set());
    const used = usedNames.get(dirHandle);

    let filename = `${safeBase}.json`;
    let counter = 2;

    while (used.has(filename)) {
      filename = `${safeBase} (${counter}).json`;
      counter += 1;
    }

    used.add(filename);

    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(data, null, 2));
    await writable.close();

    return filename;
  }

  function uniqById(items) {
    const map = new Map();
    for (const item of items) {
      if (item && item.id && !map.has(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  }

  async function listRootConversations(headers, archived = false) {
    const out = [];
    let offset = 0;

    while (true) {
      const url =
        `${CONFIG.BASE_URL}/conversations?offset=${offset}&limit=${CONFIG.ROOT_PAGE_SIZE}` +
        (archived ? '&is_archived=true' : '');

      const resp = await fetchRetry(url, headers);
      const data = await resp.json();
      const items = Array.isArray(data.items) ? data.items : [];

      out.push(...items);

      if (items.length < CONFIG.ROOT_PAGE_SIZE) break;

      offset += CONFIG.ROOT_PAGE_SIZE;
      await sleep(CONFIG.DELAY_BETWEEN_PAGES);
    }

    return out.map((c) => ({
      id: c.id,
      title: c.title || 'Untitled',
      create_time: c.create_time ?? null,
      update_time: c.update_time ?? null,
      archived,
      project: null,
      source: archived ? 'archived' : 'root',
    }));
  }

  async function listProjects(headers) {
    const url = `${CONFIG.BASE_URL}/gizmos/snorlax/sidebar`;
    const resp = await fetchRetry(url, headers);
    const data = await resp.json();

    const projects = [];
    const seen = new Set();
    const items = Array.isArray(data.items) ? data.items : [];

    for (const item of items) {
      const g = item && item.gizmo ? item.gizmo : null;
      if (!g || !g.id || seen.has(g.id)) continue;

      seen.add(g.id);

      const name =
        (g.display && g.display.name) ||
        g.display_name ||
        g.name ||
        g.title ||
        g.id;

      projects.push({
        id: g.id,
        name,
      });
    }

    log('Projects found:', projects.length, projects);
    return projects;
  }

  async function listProjectConversations(project, headers) {
    const out = [];
    let cursor = '0';

    while (true) {
      const qs = new URLSearchParams();
      qs.set('cursor', cursor);
      qs.set('limit', String(CONFIG.PROJECT_PAGE_SIZE));

      const url = `${CONFIG.BASE_URL}/gizmos/${encodeURIComponent(project.id)}/conversations?${qs.toString()}`;
      const resp = await fetchRetry(url, headers);
      const data = await resp.json();
      const items = Array.isArray(data.items) ? data.items : [];

      out.push(...items);

      const nextCursor = data.cursor || null;
      if (!nextCursor) break;

      cursor = String(nextCursor);
      await sleep(CONFIG.DELAY_BETWEEN_PAGES);
    }

    return out.map((c) => ({
      id: c.id,
      title: c.title || 'Untitled',
      create_time: c.create_time ?? null,
      update_time: c.update_time ?? null,
      archived: false,
      project,
      source: 'project',
    }));
  }

  async function fetchConversation(id, headers) {
    const resp = await fetchRetry(
      `${CONFIG.BASE_URL}/conversation/${encodeURIComponent(id)}`,
      headers
    );
    return await resp.json();
  }

  async function runExport(outputRoot) {
    log('Starting...');
    const token = await getAccessToken();
    const headers = buildHeaders(token);

    const rootFolder = await ensureDir(outputRoot, 'root');
    const archivedFolder = await ensureDir(outputRoot, 'archived');
    const projectsFolder = await ensureDir(outputRoot, 'projects');

    const rootConversations = await listRootConversations(headers, false);
    const archivedConversations = CONFIG.INCLUDE_ARCHIVED
      ? await listRootConversations(headers, true)
      : [];

    const projects = CONFIG.INCLUDE_PROJECTS ? await listProjects(headers) : [];

    let projectConversations = [];
    for (const project of projects) {
      try {
        const convs = await listProjectConversations(project, headers);
        projectConversations.push(...convs);
        log(`Project "${project.name}": ${convs.length} conversation(s)`);
      } catch (err) {
        log(`Project listing failed for "${project.name}" (${project.id}): ${err.message}`);
      }
    }

    const allConversations = uniqById([
      ...rootConversations,
      ...archivedConversations,
      ...projectConversations,
    ]);

    log('TOTAL UNIQUE CONVERSATIONS:', allConversations.length);

    const manifest = {
      export_time: new Date().toISOString(),
      workspace_account_id: getAccountId() || null,
      counts: {
        root: rootConversations.length,
        archived: archivedConversations.length,
        projects: projects.length,
        project_conversations: projectConversations.length,
        total_unique: allConversations.length,
      },
      conversations: [],
      errors: [],
    };

    for (let i = 0; i < allConversations.length; i++) {
      const meta = allConversations[i];

      try {
        const full = await fetchConversation(meta.id, headers);

        let targetDir;
        let relativeFolder;

        if (meta.project) {
          const projectDir = await ensureDir(projectsFolder, meta.project.name);
          targetDir = projectDir;
          relativeFolder = 'projects/' + cleanName(meta.project.name);
        } else if (meta.archived) {
          targetDir = archivedFolder;
          relativeFolder = 'archived';
        } else {
          targetDir = rootFolder;
          relativeFolder = 'root';
        }

        const filename = await writeJson(targetDir, meta.title, {
          ...meta,
          conversation: full,
        });

        manifest.conversations.push({
          id: meta.id,
          title: meta.title,
          source: meta.source,
          archived: meta.archived,
          project: meta.project,
          file: `${relativeFolder}/${filename}`,
        });

        log(`${i + 1}/${allConversations.length}`, `${relativeFolder}/${filename}`);
      } catch (err) {
        manifest.errors.push({
          id: meta.id,
          title: meta.title,
          source: meta.source,
          archived: meta.archived,
          project: meta.project,
          error: err.message,
        });
        log('ERROR', meta.title, err.message);
      }

      await sleep(CONFIG.DELAY_BETWEEN_FETCHES);
    }

    await writeJson(outputRoot, 'manifest', manifest);

    log('DONE');
    log('Wrote manifest.json plus one JSON file per conversation');
    launcher.textContent = 'Export Complete';
    launcher.disabled = true;
  }

  launcher.addEventListener('click', async () => {
    try {
      launcher.disabled = true;
      launcher.textContent = 'Choose Folder...';

      const outputRoot = await window.showDirectoryPicker({ mode: 'readwrite' });
      launcher.textContent = 'Export Running...';

      await runExport(outputRoot);
    } catch (err) {
      console.error(err);
      launcher.disabled = false;
      launcher.textContent = 'Start ChatGPT Export';
    }
  });

  log('Exporter loaded. Click the "Start ChatGPT Export" button in the top-right.');
})();
