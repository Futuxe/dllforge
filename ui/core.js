/* ACWA // DLL FORGE — state, API client, project model, build + toolchain */
'use strict';

const F = {
  meta: null,
  blockMap: {},
  catMap: {},
  project: null,
  selectedId: null,
  activeStack: null,
  dirty: false,
  busy: false,
  compiler: null,
  install: null,
  installTimer: null,
  lastBuild: null,
  activeInspector: 'project',
  view: 'blocks',
  drag: null,
  bound: false,
  history: { entries: [], index: -1, lastAt: 0 },
};

const DRAFT_KEY = 'acwa.dllforge.draft.v1';
let draftTimer = null;

/* ----------------------------------------------------------------- settings */

const SETTINGS_KEY = 'dllforge.settings.v1';
const DEFAULT_SETTINGS = { theme: 'crimson', reduceMotion: false };

function readSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
  } catch (err) {
    saved = {};
  }
  return {
    theme: saved.theme === 'minimal' || saved.theme === 'minimal-black' ? saved.theme : 'crimson',
    reduceMotion: !!saved.reduceMotion,
  };
}

let SETTINGS = readSettings();

function applySettings() {
  const root = document.documentElement;
  if (SETTINGS.theme === 'minimal' || SETTINGS.theme === 'minimal-black') {
    root.dataset.theme = SETTINGS.theme;
  } else {
    delete root.dataset.theme;
  }
  if (SETTINGS.reduceMotion) {
    root.dataset.motion = 'reduced';
  } else {
    delete root.dataset.motion;
  }
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', SETTINGS.theme === 'minimal' ? 'light' : 'dark');
}

function settingValue(key) {
  return SETTINGS[key];
}

function updateSetting(key, value) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return;
  SETTINGS = Object.assign({}, SETTINGS, { [key]: value });
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(SETTINGS));
  } catch (err) {
    /* storage can be disabled; the theme still applies for this session */
  }
  applySettings();
}

applySettings();

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function icon(name, cls = '') {
  return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function uid(prefix) {
  return prefix + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(2) + ' MB';
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

/* ------------------------------------------------------------------ network */

async function request(path, body, method) {
  const options = {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: {},
    cache: 'no-store',
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch (err) {
    throw new Error('Cannot reach the local DLL Forge service. Is the app still running?');
  }
  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = null;
  }
  if (!response.ok) {
    throw new Error((data && data.error) || 'The server returned HTTP ' + response.status + '.');
  }
  return data || {};
}

async function api(path, body) {
  const data = await request(path, body);
  if (data && data.ok === false) throw new Error(data.error || 'The request failed.');
  return data;
}

/* ------------------------------------------------------------------- models */

function normalizeNode(raw) {
  if (!raw || typeof raw !== 'object' || !raw.type) return null;
  const meta = F.blockMap[raw.type];
  const node = {
    id: String(raw.id || uid('n')),
    type: String(raw.type),
    f: raw.f && typeof raw.f === 'object' ? Object.assign({}, raw.f) : {},
  };
  if (meta) {
    for (const field of meta.fields || []) {
      if (node.f[field.key] === undefined) node.f[field.key] = field.default || '';
    }
  }
  if ((meta && meta.container) || Array.isArray(raw.body)) {
    node.body = (Array.isArray(raw.body) ? raw.body : []).map(normalizeNode).filter(Boolean);
  }
  return node;
}

function normalizeFunction(raw, index) {
  const fn = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(fn.id || uid('fn')),
    name: String(fn.name || 'Export' + (index + 1)),
    returnType: String(fn.returnType || 'int'),
    params: String(fn.params || ''),
    cc: ['__cdecl', '__stdcall'].includes(fn.cc) ? fn.cc : '__cdecl',
    returnValue: String(fn.returnValue == null ? '0' : fn.returnValue),
    stack: (Array.isArray(fn.stack) ? fn.stack : []).map(normalizeNode).filter(Boolean),
  };
}

function normalizeProject(raw) {
  const project = raw && typeof raw === 'object' ? raw : {};
  project.version = 1;
  project.name = String(project.name || 'Untitled forge');
  project.dllName = String(project.dllName || 'my_library');
  project.description = String(project.description || '');
  project.functions = (Array.isArray(project.functions) ? project.functions : []).map(normalizeFunction);
  const startup = project.startup && typeof project.startup === 'object' ? project.startup : {};
  project.startup = {
    enabled: !!startup.enabled,
    stack: (Array.isArray(startup.stack) ? startup.stack : []).map(normalizeNode).filter(Boolean),
  };
  const settings = project.settings && typeof project.settings === 'object' ? project.settings : {};
  project.settings = {
    outputDir: String(settings.outputDir || ''),
    compilerPath: String(settings.compilerPath || ''),
    extraFlags: String(settings.extraFlags || ''),
    openAfterBuild: !!settings.openAfterBuild,
  };
  return project;
}

function createNode(type) {
  const meta = F.blockMap[type];
  if (!meta) throw new Error('Unknown block type: ' + type);
  const fields = {};
  for (const field of meta.fields || []) fields[field.key] = field.default || '';
  const node = { id: uid('n'), type, f: fields };
  if (meta.container) node.body = [];
  return node;
}

function createFunction(name) {
  return {
    id: uid('fn'),
    name: name || uniqueExportName(),
    returnType: 'int',
    params: '',
    cc: '__cdecl',
    returnValue: '0',
    stack: [],
  };
}

function uniqueExportName() {
  const used = new Set((F.project ? F.project.functions : []).map(fn => fn.name));
  let index = 1;
  while (used.has('Export' + index)) index += 1;
  return 'Export' + index;
}

function blankProject() {
  return normalizeProject({
    version: 1,
    name: 'Untitled forge',
    dllName: 'my_library',
    description: 'A fresh DLL project.',
    functions: [createFunction('Export1')],
    startup: { enabled: false, stack: [] },
    settings: { outputDir: '', compilerPath: '', extraFlags: '', openAfterBuild: false },
  });
}

function findFunction(id) {
  return (F.project.functions || []).find(fn => fn.id === id) || null;
}

function findStack(owner) {
  if (!F.project) return null;
  if (owner === '__startup') return F.project.startup ? F.project.startup.stack : null;
  const fn = findFunction(owner);
  if (fn) return fn.stack;
  let result = null;
  const walk = nodes => {
    for (const node of nodes) {
      if (result) return;
      if (node.id === owner && Array.isArray(node.body)) {
        result = node.body;
        return;
      }
      if (Array.isArray(node.body)) walk(node.body);
    }
  };
  for (const fn of F.project.functions) walk(fn.stack);
  if (F.project.startup) walk(F.project.startup.stack);
  return result;
}

function locateNode(id, stack, owner) {
  for (let index = 0; index < stack.length; index += 1) {
    const node = stack[index];
    if (node.id === id) return { node, stack, index, owner };
    if (Array.isArray(node.body)) {
      const found = locateNode(id, node.body, node.id);
      if (found) return found;
    }
  }
  return null;
}

function findNode(id) {
  if (!F.project) return null;
  for (const fn of F.project.functions) {
    const found = locateNode(id, fn.stack, fn.id);
    if (found) return found;
  }
  if (F.project.startup) {
    const found = locateNode(id, F.project.startup.stack, '__startup');
    if (found) return found;
  }
  return null;
}

function countNodes(nodes) {
  if (!Array.isArray(nodes)) return 0;
  let total = 0;
  for (const node of nodes) {
    total += 1;
    total += countNodes(node.body);
  }
  return total;
}

function projectBlockCount() {
  if (!F.project) return 0;
  let total = 0;
  for (const fn of F.project.functions) total += countNodes(fn.stack);
  total += countNodes(F.project.startup ? F.project.startup.stack : []);
  return total;
}

function signature(fn) {
  return (fn.returnType || 'int') + ' ' + (fn.name || 'Export') + '(' + (fn.params.trim() || 'void') + ')';
}

function regenerateIds(node) {
  node.id = uid('n');
  if (Array.isArray(node.body)) node.body.forEach(regenerateIds);
  return node;
}

/* ------------------------------------------------------------------ history */

const HISTORY_LIMIT = 80;
const HISTORY_GROUP_MS = 650;

function historySnapshot() {
  return JSON.stringify({
    project: F.project,
    selectedId: F.selectedId,
    activeStack: F.activeStack,
  });
}

function resetHistory() {
  F.history = {
    entries: F.project ? [historySnapshot()] : [],
    index: F.project ? 0 : -1,
    lastAt: 0,
  };
  updateHistoryButtons();
}

function pushHistory(force) {
  if (!F.project) return;
  const snap = historySnapshot();
  const history = F.history;
  if (history.index >= 0 && history.entries[history.index] === snap) return;
  const now = Date.now();
  const canGroup = !force && history.index > 0 && now - history.lastAt < HISTORY_GROUP_MS;
  if (canGroup) {
    history.entries[history.index] = snap;
  } else {
    history.entries = history.entries.slice(0, history.index + 1);
    history.entries.push(snap);
    history.index = history.entries.length - 1;
    if (history.entries.length > HISTORY_LIMIT) {
      history.entries.shift();
      history.index -= 1;
    }
  }
  history.lastAt = now;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  const undoBtn = $('#undoBtn');
  const redoBtn = $('#redoBtn');
  if (undoBtn) undoBtn.disabled = F.history.index <= 0;
  if (redoBtn) redoBtn.disabled = F.history.index >= F.history.entries.length - 1;
}

function applyHistory(snapshot) {
  let data;
  try {
    data = JSON.parse(snapshot);
  } catch (err) {
    return;
  }
  if (!data || !data.project) return;
  F.project = normalizeProject(data.project);
  F.selectedId = data.selectedId || null;
  F.activeStack = data.activeStack || (F.project.functions.length ? F.project.functions[0].id : '__startup');
  F.dirty = true;
  F.lastBuild = null;
  syncProjectFields();
  updateProjectChrome();
  updateSaveState();
  if (typeof renderAll === 'function') renderAll();
  if (typeof renderBuildPanel === 'function') renderBuildPanel(null);
  saveDraftNow();
  updateHistoryButtons();
}

function undoHistory() {
  if (!F.project) return;
  pushHistory(true);
  if (F.history.index <= 0) {
    toast('Nothing left to undo.', 'info');
    return;
  }
  F.history.index -= 1;
  applyHistory(F.history.entries[F.history.index]);
  F.history.lastAt = 0;
}

function redoHistory() {
  if (!F.project) return;
  pushHistory(true);
  if (F.history.index >= F.history.entries.length - 1) {
    toast('Nothing left to redo.', 'info');
    return;
  }
  F.history.index += 1;
  applyHistory(F.history.entries[F.history.index]);
  F.history.lastAt = 0;
}

/* -------------------------------------------------------------------- draft */

function scheduleDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraftNow, 650);
}

function saveDraftNow() {
  if (!F.project) return;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), project: F.project }));
  } catch (err) {
    /* storage may be unavailable; drafts are a convenience only */
  }
}

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.project || !Array.isArray(data.project.functions)) return null;
    return normalizeProject(data.project);
  } catch (err) {
    return null;
  }
}

/* ------------------------------------------------------------------ UI bits */

function toast(message, kind = 'info', title = '') {
  const wrap = $('#toastWrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  const glyph = kind === 'success' ? 'check' : kind === 'error' ? 'alert' : kind === 'warn' ? 'alert' : 'info';
  el.innerHTML =
    '<span class="toast-icon">' + icon(glyph) + '</span>' +
    '<div class="toast-text">' + (title ? '<strong>' + esc(title) + '</strong>' : '') + esc(message) + '</div>';
  wrap.appendChild(el);
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    el.style.opacity = '0';
    el.style.transition = 'opacity .2s ease';
    setTimeout(() => el.remove(), 230);
  };
  el.addEventListener('click', remove);
  setTimeout(remove, kind === 'error' ? 7600 : 4400);
}

async function copyText(text, message = 'Copied to the clipboard.') {
  if (!text) {
    toast('Nothing to copy yet.', 'warn');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(message, 'success');
  } catch (err) {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast(message, 'success');
    } catch (fallbackError) {
      toast('The clipboard is blocked in this window.', 'error');
    }
    area.remove();
  }
}

function setAppStatus(text, kind = '') {
  const dot = $('#appStatusDot');
  const label = $('#appStatus');
  if (label) label.textContent = text;
  if (dot) dot.className = 'status-dot' + (kind ? ' ' + kind : '');
}

function updateSaveState() {
  const el = $('#saveState');
  if (!el) return;
  el.textContent = F.dirty ? 'Unsaved changes' : 'Saved';
  el.classList.toggle('dirty', F.dirty);
}

function markDirty(forceHistory = false) {
  F.dirty = true;
  pushHistory(!!forceHistory);
  updateSaveState();
  updateProjectChrome();
  const check = $('#checkResult');
  if (check) check.hidden = true;
  scheduleDraft();
}

function updateStatusCounts() {
  if (!F.project) return;
  const blocks = projectBlockCount();
  const exportsCount = F.project.functions.length;
  const blockStat = $('#blockStat');
  const exportStat = $('#exportStat');
  if (blockStat) blockStat.textContent = plural(blocks, 'block', 'blocks');
  if (exportStat) exportStat.textContent = plural(exportsCount, 'export', 'exports');
  const e1 = $('#exportCount');
  const e2 = $('#exportCount2');
  if (e1) e1.textContent = String(exportsCount);
  if (e2) e2.textContent = String(exportsCount);
  const paletteCount = $('#paletteCount');
  if (paletteCount && F.meta) paletteCount.textContent = String(F.meta.blocks.length);
}

function updateProjectChrome() {
  if (!F.project) return;
  const name = F.project.name || 'Untitled forge';
  const dll = (F.project.dllName || 'my_library').replace(/\.dll$/i, '') + '.dll';
  const label = $('#projectNameLabel');
  if (label) label.textContent = name;
  const sub = $('#wsSub');
  if (sub) {
    const parts = [
      plural(F.project.functions.length, 'export', 'exports'),
      plural(projectBlockCount(), 'block', 'blocks'),
      F.meta ? 'x64 · C++17' : '',
    ].filter(Boolean);
    sub.textContent = parts.join('  ·  ');
  }
  const dllStat = $('#dllStat');
  if (dllStat) dllStat.textContent = dll;
  const target = $('#buildTargetName');
  if (target) target.textContent = dll;
  document.title = name + ' — ACWA // DLL FORGE';
  updateStatusCounts();
}

function syncProjectFields() {
  if (!F.project) return;
  const values = {
    name: F.project.name,
    dllName: (F.project.dllName || '').replace(/\.dll$/i, ''),
    description: F.project.description,
    outputDir: F.project.settings.outputDir,
    compilerPath: F.project.settings.compilerPath,
    extraFlags: F.project.settings.extraFlags,
  };
  for (const [key, value] of Object.entries(values)) {
    $$('[data-project-field="' + key + '"]').forEach(input => {
      if (input.type !== 'checkbox' && input.value !== value) input.value = value;
    });
  }
  $$('[data-project-field="openAfterBuild"]').forEach(input => {
    input.checked = !!F.project.settings.openAfterBuild;
  });
  const startupToggle = $('#startupToggle');
  if (startupToggle) startupToggle.checked = !!(F.project.startup && F.project.startup.enabled);
}

function updateProjectField(input) {
  if (!F.project) return;
  const key = input.dataset.projectField;
  if (!key) return;
  const value = input.type === 'checkbox' ? input.checked : input.value;
  if (key === 'openAfterBuild') {
    F.project.settings.openAfterBuild = value;
    $$('[data-project-field="openAfterBuild"]').forEach(cb => { cb.checked = value; });
  } else if (['outputDir', 'compilerPath', 'extraFlags'].includes(key)) {
    F.project.settings[key] = value;
  } else if (key === 'dllName') {
    F.project.dllName = value;
  } else {
    F.project[key] = value;
  }
  markDirty();
  updateProjectChrome();
}

function setProject(project, options = {}) {
  F.project = normalizeProject(clone(project));
  F.selectedId = null;
  F.activeStack = F.project.functions.length ? F.project.functions[0].id : '__startup';
  F.dirty = !!options.dirty;
  F.lastBuild = null;
  resetHistory();
  syncProjectFields();
  updateProjectChrome();
  updateSaveState();
  saveDraftNow();
  if (typeof renderAll === 'function') renderAll();
  if (typeof renderBuildPanel === 'function') renderBuildPanel(null);
}

/* ---------------------------------------------------------------- toolchain */

function compilerFound() {
  return !!(F.compiler && F.compiler.found);
}

function installBusy() {
  return !!(F.install && ['downloading', 'extracting', 'starting'].includes(F.install.status));
}

function renderCompiler() {
  const found = compilerFound();
  const busy = installBusy();
  const compiler = F.compiler || {};
  const install = F.install || {};
  const dotClass = found ? 'ok' : busy ? 'loading' : 'err';

  const chipDot = $('#compilerDot');
  if (chipDot) chipDot.className = 'status-dot ' + dotClass;
  const chipLabel = $('#compilerLabel');
  if (chipLabel) {
    chipLabel.textContent = found
      ? (compiler.bundled ? 'MinGW-w64 ready' : (compiler.name || 'Compiler ready'))
      : busy ? 'Installing compiler…' : 'No compiler';
  }
  const chip = $('#compilerChip');
  if (chip) {
    chip.title = found
      ? (compiler.name || 'Compiler') + '\n' + (compiler.version || '') + '\n' + (compiler.path || '')
      : 'Click to inspect or install the bundled MinGW-w64 toolchain';
  }

  const insDot = $('#inspectorCompilerDot');
  if (insDot) insDot.className = 'status-dot ' + dotClass;
  const name = $('#compilerName');
  if (name) name.textContent = found ? (compiler.name || 'Compiler ready') : busy ? 'Installing toolchain…' : 'No C++ compiler detected';
  const version = $('#compilerVersion');
  if (version) version.textContent = found ? (compiler.version || 'version unknown') : 'Install the bundled MinGW-w64 to build DLLs.';
  const path = $('#compilerPath');
  if (path) path.textContent = found ? (compiler.path || '') : 'Stored once in %LOCALAPPDATA%\\ACWA\\DLLForge.';

  const wrap = $('#installWrap');
  if (wrap) wrap.hidden = found;
  const btn = $('#installBtn');
  if (btn) {
    btn.disabled = busy;
    btn.textContent = install.status === 'error' ? 'Retry compiler install' : busy ? 'Installing…' : 'Install bundled MinGW-w64';
  }
  const progress = $('#installProgress');
  const bar = $('#installBar');
  const message = $('#installMessage');
  if (progress) progress.hidden = !busy && install.status !== 'error';
  if (bar) bar.style.width = Math.max(0, Math.min(100, Number(install.progress) || 0)) + '%';
  if (message) message.textContent = install.message || '';
  const stat = $('#compilerStat');
  if (stat) {
    stat.textContent = found
      ? (compiler.name || 'compiler') + (compiler.version ? ' · ' + compiler.version : '')
      : busy ? 'installing toolchain…' : 'toolchain missing';
  }
  if (typeof renderCompilerModalCard === 'function') renderCompilerModalCard();
}

async function refreshCompiler(path) {
  try {
    const data = path ? await request('/api/compiler', { path }) : await request('/api/compiler');
    F.compiler = data.compiler || F.compiler;
    renderCompiler();
  } catch (err) {
    /* the chip already reflects the last known state */
  }
}

async function startCompilerInstall() {
  const btn = $('#installBtn');
  if (btn) btn.disabled = true;
  try {
    const data = await request('/api/install-compiler', {});
    F.install = data.install || F.install;
    renderCompiler();
    toast('The portable compiler is downloading in the background.', 'info', 'Toolchain install');
    pollInstall();
  } catch (err) {
    toast(err.message, 'error', 'Compiler install');
    if (btn) btn.disabled = false;
  }
}

function pollInstall() {
  clearTimeout(F.installTimer);
  const tick = async () => {
    try {
      const data = await request('/api/install-status');
      F.install = data.install || F.install;
      renderCompiler();
      if (F.install && F.install.status === 'done') {
        await refreshCompiler();
        if (compilerFound()) {
          toast('MinGW-w64 is ready. Builds are now available.', 'success', 'Toolchain ready');
          setAppStatus('Toolchain ready', 'ok');
        }
        return;
      }
      if (F.install && F.install.status === 'error') {
        toast(F.install.message || 'The compiler install failed.', 'error', 'Toolchain install');
        return;
      }
    } catch (err) {
      /* retry while the server finishes writing files */
    }
    F.installTimer = setTimeout(tick, 1300);
  };
  F.installTimer = setTimeout(tick, 700);
}

/* -------------------------------------------------------------------- build */

function setBuildBusy(busy) {
  F.busy = busy;
  for (const id of ['#buildBtn', '#inspectorBuildBtn']) {
    const btn = $(id);
    if (!btn) continue;
    btn.disabled = busy;
    btn.classList.toggle('is-busy', busy);
    const span = btn.querySelector('span');
    if (span) span.textContent = busy ? 'Building…' : 'Build DLL';
  }
}

async function buildCurrent() {
  if (!F.project) return;
  if (F.busy) return;
  setBuildBusy(true);
  setAppStatus('Building DLL…', 'loading');
  const log = $('#buildLog');
  if (log) log.textContent = '$ g++ is compiling ' + (F.project.dllName || 'my_library') + '.dll…\n';
  switchInspector('build');

  let result;
  try {
    result = await request('/api/build', { project: F.project });
  } catch (err) {
    result = { ok: false, error: err.message, log: err.message };
  }

  F.lastBuild = result;
  setBuildBusy(false);
  renderBuildPanel(result);

  if (result.ok) {
    setAppStatus('Build complete', 'ok');
    toast('Built ' + (result.dllPath || 'the DLL') + (result.sizeBytes ? ' · ' + formatBytes(result.sizeBytes) : ''), 'success', 'Build complete');
    refreshCompiler();
    if (F.project.settings.openAfterBuild && result.outputDir) {
      request('/api/open', { path: result.outputDir }).catch(() => {});
    }
  } else {
    setAppStatus('Build failed', 'err');
    toast(result.error || 'Compilation failed. Check the build log.', 'error', 'Build failed');
    if (result.needCompiler && typeof openCompilerModal === 'function') {
      setTimeout(openCompilerModal, 350);
    }
  }
}

async function validateCurrent() {
  if (!F.project) return;
  switchInspector('build');
  const box = $('#checkResult');
  if (box) {
    box.hidden = false;
    box.className = 'check-result';
    box.innerHTML = '<span class="spinner"></span> Checking the block canvas…';
  }
  try {
    const data = await api('/api/validate', { project: F.project });
    renderValidation(data);
    if (data.valid) {
      toast('The project generates clean C++' + (data.problems && data.problems.length ? ' with notes.' : '.'), 'success', 'Check passed');
    } else {
      toast(data.error || 'The project has a blocking problem.', 'error', 'Check failed');
    }
  } catch (err) {
    if (box) {
      box.hidden = false;
      box.className = 'check-result err';
      box.innerHTML = '<strong>Check failed</strong>' + esc(err.message);
    }
    toast(err.message, 'error', 'Check failed');
  }
}

function renderValidation(data) {
  const box = $('#checkResult');
  if (!box) return;
  const result = data || {};
  box.hidden = false;
  if (!result.valid) {
    box.className = 'check-result err';
    box.innerHTML = '<strong>Blocking problem</strong>' +
      esc(result.error || 'The generator rejected this project.') +
      ((result.problems || []).length > 1
        ? '<br>' + result.problems.slice(1).map(esc).join('<br>')
        : '');
    return;
  }
  const problems = result.problems || [];
  box.className = 'check-result' + (problems.length ? '' : ' ok');
  const bits = [
    plural(result.functionCount || 0, 'export', 'exports'),
    plural(result.blockCount || 0, 'block', 'blocks'),
    (result.libs || []).length ? 'links ' + result.libs.join(', ') : 'no extra libraries',
  ];
  box.innerHTML = '<strong>' + (problems.length ? 'Ready with notes' : 'Ready to build') + '</strong>' +
    esc(bits.join(' · ')) +
    (problems.length ? '<br>' + problems.map(esc).join('<br>') : '');
}

function renderBuildPanel(result) {
  const meta = $('#buildMeta');
  const artifact = $('#artifactCard');
  const artifactPath = $('#artifactPath');
  const headerCard = $('#headerCard');
  const headerPath = $('#headerPath');
  const log = $('#buildLog');

  if (!result) {
    if (meta) meta.innerHTML = 'No build yet. Generated source is written to <code>build\\</code>.';
    if (artifact) artifact.hidden = true;
    if (headerCard) headerCard.hidden = true;
    if (log) log.textContent = '$ Waiting for the first build…';
    return;
  }

  if (meta) {
    if (result.ok) {
      const bits = [
        plural(result.functionCount || 0, 'export', 'exports'),
        plural(result.blockCount || 0, 'block', 'blocks'),
        result.durationMs != null ? result.durationMs + ' ms' : '',
        result.sizeBytes != null ? formatBytes(result.sizeBytes) : '',
      ].filter(Boolean);
      meta.innerHTML = bits.map(esc).join(' · ') +
        (result.sourcePath ? '<br><code>' + esc(result.sourcePath) + '</code>' : '');
    } else {
      meta.innerHTML = '<span style="color:var(--err)">' + esc(result.error || 'Build failed.') + '</span>' +
        (result.sourcePath ? '<br><code>' + esc(result.sourcePath) + '</code>' : '');
    }
  }
  if (artifact && artifactPath) {
    if (result.ok && result.dllPath) {
      artifact.hidden = false;
      artifactPath.textContent = result.dllPath;
    } else {
      artifact.hidden = true;
    }
  }
  if (headerCard && headerPath) {
    if (result.ok && result.headerPath) {
      headerCard.hidden = false;
      headerPath.textContent = result.headerPath;
    } else {
      headerCard.hidden = true;
    }
  }
  if (log) {
    log.textContent = result.log || result.error || 'No compiler output.';
  }
}

function currentOutputFolder() {
  if (F.lastBuild && F.lastBuild.outputDir) return F.lastBuild.outputDir;
  if (F.lastBuild && F.lastBuild.dllPath) {
    const parts = F.lastBuild.dllPath.split(/[\\/]/);
    parts.pop();
    return parts.join('\\');
  }
  return '';
}

async function openOutputFolder() {
  const folder = currentOutputFolder();
  if (!folder) {
    toast('Build the DLL first, then the output folder appears here.', 'warn');
    return;
  }
  try {
    await api('/api/open', { path: folder });
  } catch (err) {
    toast(err.message, 'error', 'Cannot open folder');
  }
}

async function saveCurrent() {
  if (!F.project) return;
  try {
    const data = await api('/api/projects/save', { project: F.project });
    F.dirty = false;
    updateSaveState();
    saveDraftNow();
    setAppStatus('Project saved', 'ok');
    toast('Saved ' + data.project.file + ' in projects\\.', 'success', 'Project saved');
  } catch (err) {
    setAppStatus('Save failed', 'err');
    toast(err.message, 'error', 'Could not save');
  }
}

/* -------------------------------------------------------------- chrome bind */

function switchInspector(name) {
  F.activeInspector = name;
  $$('.itab').forEach(tab => tab.classList.toggle('active', tab.dataset.itab === name));
  $$('[data-ipanel]').forEach(panel => {
    panel.hidden = panel.dataset.ipanel !== name;
  });
  if (name === 'exports' && typeof renderExports === 'function') renderExports();
  if (name === 'build' && typeof renderBuildPanel === 'function') renderBuildPanel(F.lastBuild);
}

function handleAction(action, button) {
  switch (action) {
    case 'build':
      buildCurrent();
      break;
    case 'validate':
      validateCurrent();
      break;
    case 'undo':
      undoHistory();
      break;
    case 'redo':
      redoHistory();
      break;
    case 'save':
      saveCurrent();
      break;
    case 'export-project':
      exportProjectJson();
      break;
    case 'import-project':
      importProjectJson();
      break;
    case 'source':
      switchView('source');
      break;
    case 'examples':
      openExamplesModal();
      break;
    case 'projects':
      openProjectsModal();
      break;
    case 'docs':
      openDocsModal();
      break;
    case 'settings':
      openSettingsModal();
      break;
    case 'compiler':
      openCompilerModal();
      break;
    case 'recheck-compiler':
      refreshCompiler(F.project ? F.project.settings.compilerPath : '');
      toast('Compiler detection refreshed.', 'info');
      break;
    case 'install-compiler':
      startCompilerInstall();
      break;
    case 'add-function':
      addFunction();
      break;
    case 'add-startup':
      addStartup();
      break;
    case 'open-output':
      openOutputFolder();
      break;
    case 'copy-dll':
      copyText(F.lastBuild && F.lastBuild.dllPath ? F.lastBuild.dllPath : '', 'DLL path copied.');
      break;
    case 'copy-header':
      copyText(F.lastBuild && F.lastBuild.headerPath ? F.lastBuild.headerPath : '', 'Header path copied.');
      break;
    case 'copy-def':
      copyText(F.lastBuild && F.lastBuild.defPath ? F.lastBuild.defPath : '', '.def path copied.');
      break;
    case 'source-refresh':
      previewSource();
      break;
    case 'source-copy':
      copyText(F.sourceCode || '', 'C++ source copied.');
      break;
    case 'source-download':
      downloadSource();
      break;
    default:
      break;
  }
  if (button) button.blur();
}

function bindChrome() {
  if (F.bound) return;
  F.bound = true;

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    if (!button || button.disabled) return;
    event.preventDefault();
    handleAction(button.dataset.action, button);
  });

  $$('.top-tab').forEach(tab => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });

  $$('.itab').forEach(tab => {
    tab.addEventListener('click', () => switchInspector(tab.dataset.itab));
  });

  document.addEventListener('input', event => {
    const projectInput = event.target.closest('[data-project-field]');
    if (projectInput) {
      updateProjectField(projectInput);
      return;
    }
    if (typeof handleEditorInput === 'function') handleEditorInput(event);
  });

  document.addEventListener('change', event => {
    const projectInput = event.target.closest('[data-project-field]');
    if (projectInput) {
      if (projectInput.dataset.projectField === 'dllName') {
        const cleaned = projectInput.value.replace(/\.dll$/i, '').trim();
        projectInput.value = cleaned;
        F.project.dllName = cleaned || 'my_library';
      }
      updateProjectField(projectInput);
      if (projectInput.dataset.projectField === 'compilerPath') {
        refreshCompiler(projectInput.value);
      }
      return;
    }
    const startupToggle = event.target.closest('[data-startup-toggle]');
    if (startupToggle) {
      if (!F.project.startup) F.project.startup = { enabled: false, stack: [] };
      F.project.startup.enabled = startupToggle.checked;
      markDirty(true);
      if (typeof renderWorkspace === 'function') renderWorkspace();
      toast(startupToggle.checked ? 'Startup blocks will run inside DllMain when the DLL loads.' : 'Startup blocks are disabled.', 'info');
      return;
    }
    if (typeof handleEditorChange === 'function') handleEditorChange(event);
  });

  document.addEventListener('keydown', event => {
    const target = event.target;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      saveCurrent();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z' && !typing) {
      event.preventDefault();
      undoHistory();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'y' ||
        (event.shiftKey && event.key.toLowerCase() === 'z')) && !typing) {
      event.preventDefault();
      redoHistory();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
      event.preventDefault();
      buildCurrent();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault();
      openProjectsModal();
      return;
    }
    if (event.key === 'F1') {
      event.preventDefault();
      openDocsModal();
      return;
    }
    if (event.key === 'Escape' && typeof closeModal === 'function') closeModal();
    if (event.key === 'Delete' && !typing && F.selectedId && typeof deleteSelectedBlock === 'function') {
      event.preventDefault();
      deleteSelectedBlock();
    }
  });

  window.addEventListener('beforeunload', saveDraftNow);

  setInterval(() => {
    fetch('/api/ping', { cache: 'no-store' }).catch(() => {});
  }, 45000);
}

/* --------------------------------------------------------------------- boot */

async function loadMeta() {
  setAppStatus('Loading catalogue…', 'loading');
  const data = await request('/api/meta');
  F.meta = data;
  const versionLabel = data.version ? 'v' + data.version : '';
  if (versionLabel) {
    const brandVersion = $('#appVersion');
    const footerVersion = $('#footerVersion');
    if (brandVersion) brandVersion.textContent = versionLabel;
    if (footerVersion) footerVersion.textContent = versionLabel;
  }
  F.blockMap = {};
  for (const block of data.blocks || []) F.blockMap[block.key] = block;
  F.catMap = {};
  for (const cat of data.categories || []) F.catMap[cat.id] = cat;
  F.compiler = data.compiler || { found: false };
  F.install = data.install || { status: 'idle', progress: 0, message: '' };

  const draft = readDraft();
  let project = null;
  if (draft) {
    project = draft;
  } else {
    const examples = data.examples || [];
    const preferred = examples.find(item => item.id === data.defaultExample) || examples[0];
    project = preferred ? clone(preferred.project) : blankProject();
  }

  F.project = normalizeProject(project);
  F.activeStack = F.project.functions.length ? F.project.functions[0].id : '__startup';
  resetHistory();
  syncProjectFields();
  updateProjectChrome();
  updateSaveState();
  renderCompiler();
  if (typeof renderAll === 'function') renderAll();
  if (typeof renderBuildPanel === 'function') renderBuildPanel(null);
  setAppStatus('Ready', 'ok');
  if (installBusy()) pollInstall();
}

async function boot() {
  bindChrome();
  try {
    await loadMeta();
  } catch (err) {
    setAppStatus('Backend unavailable', 'err');
    const grid = $('#workspaceGrid');
    if (grid) {
      grid.innerHTML =
        '<div class="forge-empty"><div class="fe-mark">!</div>' +
        '<h2>The local service is not responding</h2>' +
        '<p>' + esc(err.message) + '</p>' +
        '<button class="btn btn-primary" onclick="location.reload()">Reload the app</button></div>';
    }
    toast(err.message, 'error', 'Cannot load DLL Forge');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
