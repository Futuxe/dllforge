/* ACWA // DLL FORGE — dialogs, examples, project library, docs, toolchain */
'use strict';

let modalResolver = null;

/* ------------------------------------------------------------------- modal */

function openModal(options) {
  const root = $('#modalRoot');
  const box = $('#modalBox');
  if (!root || !box) return null;
  if (modalResolver) {
    const stale = modalResolver;
    modalResolver = null;
    stale(false);
  }
  const opts = options || {};
  $('#modalKicker').textContent = opts.kicker || 'ACWA // DLL FORGE';
  $('#modalTitle').textContent = opts.title || '';
  $('#modalSub').textContent = opts.sub || '';
  $('#modalSub').hidden = !opts.sub;
  $('#modalBody').innerHTML = opts.body || '';
  $('#modalFoot').innerHTML = opts.foot || '';
  box.className = 'modal' + (opts.wide ? ' wide' : '') + (opts.slim ? ' slim' : '');
  root.hidden = false;
  const target = box.querySelector('input, textarea, .btn-danger, .btn-primary, .modal-close');
  if (target) {
    try { target.focus({ preventScroll: true }); } catch (err) { target.focus(); }
  }
  return box;
}

function closeModal() {
  const root = $('#modalRoot');
  if (!root || root.hidden) return;
  root.hidden = true;
  const body = $('#modalBody');
  const foot = $('#modalFoot');
  if (body) body.innerHTML = '';
  if (foot) foot.innerHTML = '';
  const resolver = modalResolver;
  modalResolver = null;
  if (resolver) resolver(false);
}

function confirmDialog(options) {
  const opts = options || {};
  return new Promise(resolve => {
    const box = openModal({
      slim: true,
      kicker: 'PLEASE CONFIRM',
      title: opts.title || 'Are you sure?',
      sub: opts.sub || '',
      body: '<p style="margin:0;color:#a08b92;font-size:10px;line-height:1.75">' + esc(opts.message || '') + '</p>',
      foot: '<button class="btn btn-ghost btn-sm" data-modal-close>Cancel</button>' +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + ' btn-sm" data-confirm-yes>' +
        esc(opts.confirmLabel || 'Continue') + '</button>',
    });
    if (!box) {
      resolve(false);
      return;
    }
    modalResolver = resolve;
  });
}

/* ------------------------------------------------------------------ helpers */

function timeAgo(ms) {
  const value = Number(ms) || 0;
  const diff = Math.max(0, Date.now() - value);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' h ago';
  const days = Math.floor(hours / 24);
  if (days < 30) return days + ' d ago';
  try { return new Date(value).toLocaleDateString(); } catch (err) { return ''; }
}

function countBlocks(nodes) {
  if (!Array.isArray(nodes)) return 0;
  let total = 0;
  for (const node of nodes) total += 1 + countBlocks(node.body);
  return total;
}

/* ----------------------------------------------------------------- examples */

function openExamplesModal() {
  const examples = (F.meta && F.meta.examples) || [];
  const cards = examples.map(ex => {
    const fns = (ex.project.functions || []).length;
    const blocks = (ex.project.functions || []).reduce((sum, fn) => sum + countBlocks(fn.stack), 0);
    return '<button type="button" class="example-card" data-example="' + esc(ex.id) + '">' +
      '<div class="ex-top"><span class="ex-tag">' + esc(ex.tag || 'SAMPLE') + '</span>' +
      '<span class="panel-kicker">' + fns + ' exports · ' + blocks + ' blocks</span></div>' +
      '<h3>' + esc(ex.name) + '</h3>' +
      '<p>' + esc(ex.description) + '</p>' +
      '<span class="ex-load">Load project →</span></button>';
  }).join('');

  openModal({
    wide: true,
    kicker: 'STARTERS',
    title: 'Start from an example',
    sub: 'Every example is a complete block document you can bend, break and rebuild.',
    body: cards
      ? '<div class="example-grid">' + cards + '</div>'
      : '<div class="empty-state">No examples were shipped with this build.</div>',
    foot: '<span class="note">Loading an example replaces the current canvas. Anything unsaved is lost.</span>' +
      '<button class="btn btn-ghost btn-sm" data-modal-close>Close</button>',
  });
}

async function chooseExample(id) {
  const examples = (F.meta && F.meta.examples) || [];
  const example = examples.find(item => item.id === id);
  if (!example) return;
  if (F.dirty) {
    const ok = await confirmDialog({
      title: 'Replace the current canvas?',
      message: 'Loading “' + example.name + '” replaces the blocks on the canvas. Save the current project first if you want to keep it.',
      confirmLabel: 'Load example',
    });
    if (!ok) return;
  }
  setProject(example.project, { dirty: false });
  closeModal();
  switchView('blocks');
  toast('Loaded the ' + example.name + ' example.', 'success', 'Example loaded');
}

/* ----------------------------------------------------------------- projects */

async function openProjectsModal() {
  openModal({
    wide: true,
    kicker: 'PROJECT LIBRARY',
    title: 'Saved projects',
    sub: 'Project documents live in the projects folder next to the app.',
    body: '<div class="loading-line"><span class="spinner"></span> Reading projects…</div>',
    foot: '<span class="note">Saving uses the DLL file name as the project file name.</span>' +
      '<button class="btn btn-ghost btn-sm" data-project-new>New blank</button>' +
      '<button class="btn btn-ghost btn-sm" data-modal-close>Close</button>',
  });
  await refreshProjectsModal();
}

async function refreshProjectsModal() {
  const body = $('#modalBody');
  const root = $('#modalRoot');
  if (!body || !root || root.hidden) return;
  try {
    const data = await request('/api/projects');
    renderProjectsModal(body, data.projects || []);
  } catch (err) {
    body.innerHTML = '<div class="code-error"><strong>Cannot read the project folder</strong><br>' + esc(err.message) + '</div>';
  }
}

function renderProjectsModal(body, projects) {
  const rows = projects.length
    ? projects.map(project =>
        '<div class="project-row">' +
          '<div class="project-meta"><strong>' + esc(project.name) + '</strong>' +
          '<span>' + esc(project.dllName) + '.dll · ' + project.functions + ' exports · ' +
          project.blocks + ' blocks · ' + esc(timeAgo(project.updated)) + '</span></div>' +
          '<div class="project-actions">' +
            '<button class="mini-btn" data-project-load="' + esc(project.file) + '">Load</button>' +
            '<button class="mini-btn" data-project-delete="' + esc(project.file) + '">Delete</button>' +
          '</div></div>')
      .join('')
    : '<div class="empty-state">Nothing saved yet. Save the current canvas and it will appear here.</div>';

  body.innerHTML =
    '<div class="save-box">' +
      '<input id="saveProjectName" value="' + esc((F.project.dllName || '').replace(/\.dll$/i, '')) + '" placeholder="project file name" spellcheck="false" autocomplete="off">' +
      '<button class="mini-btn" data-project-save>Save current</button>' +
    '</div>' +
    '<div class="path-line">Files are stored as JSON in <code>projects\\</code>. The file name comes from the DLL name, so saving the same project twice overwrites it.</div>' +
    '<div class="modal-section-title"><span>On disk</span><span>' + projects.length + '</span></div>' +
    '<div class="projects-list">' + rows + '</div>';
}

async function saveProjectFromModal() {
  const input = $('#saveProjectName');
  if (input) {
    const cleaned = input.value.replace(/\.dll$/i, '').trim();
    F.project.dllName = cleaned || 'my_library';
    syncProjectFields();
    updateProjectChrome();
  }
  await saveCurrent();
  await refreshProjectsModal();
}

function projectFileStem() {
  const raw = (F.project && F.project.dllName) || 'my_library';
  return raw.replace(/\.dll$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+|[._-]+$/g, '') || 'my_library';
}

function exportProjectJson() {
  if (!F.project) return;
  const name = projectFileStem() + '.forge.json';
  const text = JSON.stringify(F.project, null, 2);
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  toast('Exported ' + name + '.', 'success', 'Project exported');
}

function importProjectJson() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.remove();
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast('That JSON file is larger than 8 MB.', 'error', 'Cannot import');
      return;
    }
    let project;
    try {
      project = JSON.parse(await file.text());
    } catch (err) {
      toast('The selected file is not valid JSON.', 'error', 'Cannot import');
      return;
    }
    if (!project || typeof project !== 'object' || !Array.isArray(project.functions)) {
      toast('The JSON does not contain a DLL Forge project.', 'error', 'Cannot import');
      return;
    }
    if (F.dirty) {
      const ok = await confirmDialog({
        title: 'Replace the current canvas?',
        message: 'Importing “' + file.name + '” replaces the current blocks. Save the current project first if you want to keep it.',
        confirmLabel: 'Import project',
      });
      if (!ok) return;
    }
    setProject(project, { dirty: false });
    switchView('blocks');
    toast('Imported ' + file.name + '.', 'success', 'Project imported');
  }, { once: true });
  input.click();
}

async function loadProjectFile(file) {
  if (!file) return;
  if (F.dirty) {
    const ok = await confirmDialog({
      title: 'Replace the current canvas?',
      message: 'Loading this project replaces the blocks on the canvas. Save the current project first if you want to keep it.',
      confirmLabel: 'Load project',
    });
    if (!ok) return;
  }
  try {
    const data = await request('/api/projects/open', { file });
    setProject(data.project, { dirty: false });
    closeModal();
    switchView('blocks');
    toast('Loaded ' + file + '.', 'success', 'Project loaded');
  } catch (err) {
    toast(err.message, 'error', 'Cannot load project');
  }
}

async function deleteProjectFile(file) {
  if (!file) return;
  const ok = await confirmDialog({
    title: 'Delete this project file?',
    message: file + ' will be removed from the projects folder. This cannot be undone.',
    confirmLabel: 'Delete file',
    danger: true,
  });
  if (!ok) return;
  try {
    await request('/api/projects/delete', { file });
    toast('Deleted ' + file + '.', 'info');
    await openProjectsModal();
  } catch (err) {
    toast(err.message, 'error', 'Cannot delete project');
  }
}

/* -------------------------------------------------------------------- docs */

function openDocsModal() {
  const python = [
    'import ctypes',
    '',
    'dll = ctypes.CDLL(r"C:\\path\\hello_acwa.dll")',
    'dll.ShowHello()                    # void export',
    '',
    'dll.Add.argtypes = [ctypes.c_int, ctypes.c_int]',
    'dll.Add.restype = ctypes.c_int',
    'print(dll.Add(20, 22))             # 42',
  ].join('\n');
  const csharp = [
    'using System.Runtime.InteropServices;',
    '',
    '[DllImport(@"C:\\path\\hello_acwa.dll",',
    '    CallingConvention = CallingConvention.Cdecl)]',
    'static extern void ShowHello();',
    '',
    'ShowHello();',
  ].join('\n');

  const body =
    '<div class="docs-body">' +
      '<h2>From blocks to a native DLL</h2>' +
      '<p>ACWA // DLL FORGE turns a Scratch-style canvas into C++17 and compiles it into a real Windows x64 DLL with the bundled MinGW-w64 toolchain. Everything runs locally: no cloud, no account, no telemetry.</p>' +
      '<div class="doc-callout"><strong>Generated code is honest code.</strong> Preview it before building. Builds are unsigned; review blocks that start processes, download files or touch the registry before loading the DLL into another program.</div>' +

      '<h2>The five-step flow</h2>' +
      '<ul>' +
        '<li><strong>1 · Exports.</strong> An export is a function host programs can call. Name it, choose the return type, parameters and calling convention.</li>' +
        '<li><strong>2 · Blocks.</strong> Drag blocks into an export body. Container blocks (If, Repeat, While) hold their own stacks.</li>' +
        '<li><strong>3 · Check.</strong> The Check button generates the C++ without compiling and reports generator errors or notes before you build.</li>' +
        '<li><strong>4 · Build.</strong> The app writes C++ to <code>build\\</code>, invokes g++ with the system libraries your blocks need, and ships a matching <code>.h</code> header plus <code>.def</code> file next to the DLL.</li>' +
        '<li><strong>5 · Load.</strong> Include the generated header, use ctypes, P/Invoke or any native loader. Exports use plain C names.</li>' +
      '</ul>' +

      '<h2>Undo, import and export</h2>' +
      '<p>The canvas keeps an undo history for structural edits and coalesces fast typing into one step. Use <span class="kbd">Ctrl</span> + <span class="kbd">Z</span> to undo and <span class="kbd">Ctrl</span> + <span class="kbd">Y</span> (or <span class="kbd">Ctrl</span> + <span class="kbd">Shift</span> + <span class="kbd">Z</span>) to redo. Project JSON can be exported and imported from the Project panel, so a project is easy to back up, review in Git or share without the local projects folder.</p>' +

      '<h2>Exports and DllMain</h2>' +
      '<p>Exports are generated as <code>extern "C" __declspec(dllexport)</code>. The optional startup section runs inside <code>DllMain</code> on <code>DLL_PROCESS_ATTACH</code>. Keep startup work short: Windows holds the loader lock while it runs, so avoid <code>LoadLibrary</code>, COM initialisation and thread creation there.</p>' +
      '<p>Text variables are <code>std::string</code> (UTF-8 at rest). Message boxes, ShellExecute and file APIs are called through wide Win32 functions, so Polish characters and emoji survive the trip.</p>' +

      '<h2>Text, variables and parameters</h2>' +
      '<p>Inside text fields, a token like <span class="token-chip">{name}</span> expands to the matching C++ parameter or local variable. This is how one export can greet different callers:</p>' +
      '<div class="docs-code">' + esc('std::string greeting = "Hello " + {name};') + '</div>' +
      '<p>Write <span class="token-chip">{{</span> and <span class="token-chip">}}</span> when you need literal braces, for example in a PowerShell script block. Environment variables in paths (<code>%TEMP%</code>, <code>%USERPROFILE%</code>) are expanded when the DLL runs.</p>' +
      '<p>Conditions, repeat counts, Sleep durations and return values are raw C++ expressions. That is powerful and sharp: <code>choice == IDYES</code> works only if a previous Message box stored its result in <code>choice</code>.</p>' +

      '<h3>Useful constants</h3>' +
      '<div class="doc-grid">' +
        '<div class="doc-card"><div class="dc-head"><span>Message box</span><span class="dc-cat">IDYES</span></div><p>Yes / No dialogs return <code>IDYES</code> or <code>IDNO</code>. OK dialogs return <code>IDOK</code>. Store the result, then test it with an If block.</p></div>' +
        '<div class="doc-card"><div class="dc-head"><span>ShellExecute</span><span class="dc-cat">VERB</span></div><p><code>open</code> opens files and URLs. <code>runas</code> raises a UAC prompt. The result is a handle-like value; 32 or less usually means failure.</p></div>' +
      '</div>' +

      '<h2>Loading the finished DLL</h2>' +
      '<h3>Python · ctypes</h3>' +
      '<div class="docs-code">' + esc(python) + '</div>' +
      '<h3>C# · P/Invoke</h3>' +
      '<div class="docs-code">' + esc(csharp) + '</div>' +
      '<p>Match the calling convention: exports default to <code>__cdecl</code>. If you choose <code>__stdcall</code> in the export header, declare <code>CallingConvention.StdCall</code> on the host side.</p>' +

      '<h2>Build output and toolchain</h2>' +
      '<p>The generated source is written to <code>build\\&lt;dll-name&gt;\\&lt;dll-name&gt;.cpp</code>. The DLL goes to <code>build\\&lt;dll-name&gt;</code> unless the project sets another output folder. A matching <code>&lt;dll-name&gt;.h</code> and <code>&lt;dll-name&gt;.def</code> are written beside it. The bundled compiler lives in <code>%LOCALAPPDATA%\\ACWA\\DLLForge\\w64devkit</code>; it needs no installer, no admin rights and no PATH changes.</p>' +
      '<p>The build command uses <code>-std=c++17 -shared -O2 -Wall</code> and static libgcc/libstdc++ so the DLL does not depend on MinGW runtime DLLs. Extra flags are split with Windows backslash rules, so paths such as <code>-IC:\\libs</code> survive intact.</p>' +

      '<h2>Security notes</h2>' +
      '<div class="doc-callout warn"><strong>Unsigned, freshly compiled binaries.</strong> On this machine Windows Smart App Control blocked a locally compiled test executable from running. If Windows also blocks loading your DLL, allow the file through Windows security or test on a machine whose application-control policy you control. Never disable protections you do not understand.</div>' +
      '<p>DLL code runs with the privileges of the host process. A DLL loaded by an administrator can do anything that administrator can do. Prefer per-user actions, keep UAC prompts explicit and never download code you have not inspected.</p>' +

      '<h2>Keyboard</h2>' +
      '<p><span class="kbd">Ctrl</span> + <span class="kbd">S</span> save · ' +
      '<span class="kbd">Ctrl</span> + <span class="kbd">B</span> build · ' +
      '<span class="kbd">Ctrl</span> + <span class="kbd">O</span> projects · ' +
      '<span class="kbd">Ctrl</span> + <span class="kbd">Z</span> undo · ' +
      '<span class="kbd">Ctrl</span> + <span class="kbd">Y</span> redo · ' +
      '<span class="kbd">F1</span> docs · <span class="kbd">Esc</span> close dialog · <span class="kbd">Del</span> remove the selected block.</p>' +
    '</div>';

  openModal({
    wide: true,
    kicker: 'FIELD MANUAL',
    title: 'Docs & survival guide',
    sub: 'Enough to go from an empty canvas to a DLL another program can call.',
    body,
    foot: '<span class="note">Theme inspired by acwa.pl · compiled locally with g++.</span>' +
      '<button class="btn btn-ghost btn-sm" data-action="examples">Examples</button>' +
      '<button class="btn btn-ghost btn-sm" data-modal-close>Close</button>',
  });
}

/* ---------------------------------------------------------------- toolchain */

function compilerCardHtml() {
  const found = compilerFound();
  const busy = installBusy();
  const compiler = F.compiler || {};
  const install = F.install || {};
  const dot = found ? 'ok' : busy ? 'loading' : 'err';
  let action = '';
  if (found) {
    action = '<button class="mini-btn" data-action="recheck-compiler">Recheck</button>';
  } else {
    action = '<button class="mini-btn btn-install" data-action="install-compiler"' + (busy ? ' disabled' : '') + '>' +
      (install.status === 'error' ? 'Retry install' : busy ? 'Installing…' : 'Install') + '</button>';
  }
  const progress = busy || install.status === 'error'
    ? '<div class="install-progress"><div class="bar"><i style="width:' +
      Math.max(0, Math.min(100, Number(install.progress) || 0)) + '%"></i></div><span>' +
      esc(install.message || '') + '</span></div>'
    : '';
  return '<div class="compiler-card" style="margin-top:0">' +
    '<div class="compiler-row"><span class="status-dot ' + dot + '"></span>' +
      '<div class="compiler-meta"><strong>' +
        (found ? esc(compiler.name || 'Compiler ready') : busy ? 'Installing toolchain…' : 'No compiler detected') +
      '</strong><span>' + (found ? esc(compiler.version || '') : 'The portable w64devkit build') + '</span></div>' +
      action +
    '</div>' +
    '<div class="compiler-path">' + esc(found ? (compiler.path || '') : '%LOCALAPPDATA%\\ACWA\\DLLForge\\w64devkit') + '</div>' +
    progress +
  '</div>';
}

function renderCompilerModalCard() {
  const host = $('#compilerModalCard');
  if (!host) return;
  host.innerHTML = compilerCardHtml();
}

function openCompilerModal() {
  openModal({
    kicker: 'BUILD ENGINE',
    title: 'The toolchain',
    sub: 'A portable MinGW-w64 distribution is downloaded once and kept outside the app folder.',
    body: '<div id="compilerModalCard"></div>' +
      '<div class="docs-body" style="margin-top:14px">' +
        '<h2 style="margin-top:4px">What gets installed</h2>' +
        '<p><strong>w64devkit 2.11.0</strong> with GCC 16.2, about 66 MB. It is extracted into <code>%LOCALAPPDATA%\\ACWA\\DLLForge\\w64devkit</code>. No installer, no registry writes and no administrator rights are needed.</p>' +
        '<p>If a compiler is already on PATH, DLL Forge uses it instead. You can also point a project at a custom <code>g++.exe</code> in the Project panel.</p>' +
        '<div class="doc-callout warn"><strong>Unsigned builds.</strong> Windows Smart App Control can block freshly compiled binaries on managed machines. If loading the DLL is blocked by policy, allow the file through Windows security or test on a machine you control.</div>' +
      '</div>',
    foot: '<span class="note">Downloads from the official w64devkit GitHub release.</span>' +
      '<button class="btn btn-ghost btn-sm" data-modal-close>Close</button>',
  });
  renderCompilerModalCard();
}

/* ----------------------------------------------------------------- settings */

function themeCardHtml(value, name, desc, badge, active) {
  const pressed = value === active ? 'true' : 'false';
  return '<button type="button" class="theme-card' + (value === active ? ' active' : '') + '"' +
      ' data-theme-choice="' + value + '" aria-pressed="' + pressed + '">' +
    '<span class="theme-preview tp-' + value + '" aria-hidden="true">' +
      '<i class="tp-side"></i><i class="tp-top"></i><i class="tp-card"></i><i class="tp-accent"></i>' +
    '</span>' +
    '<span class="theme-card-copy">' +
      '<span class="theme-card-name">' + esc(name) +
        (badge ? '<em class="theme-badge">' + esc(badge) + '</em>' : '') +
        icon('check', 'theme-check') +
      '</span>' +
      '<span class="theme-card-desc">' + esc(desc) + '</span>' +
    '</span>' +
  '</button>';
}

function syncThemeCards() {
  const current = settingValue('theme');
  $$('[data-theme-choice]').forEach(card => {
    const active = card.dataset.themeChoice === current;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function openSettingsModal() {
  const theme = settingValue('theme');
  const reduce = settingValue('reduceMotion');
  const version = (F.meta && F.meta.version) || '1.2.0';
  const found = typeof compilerFound === 'function' && compilerFound();

  const body =
    '<div class="settings-body">' +
      '<section class="settings-section">' +
        '<div class="settings-head"><h3>Appearance</h3><span class="panel-kicker">THEME</span></div>' +
        '<p class="settings-hint">Choose how the forge looks. The selection is saved in this browser profile.</p>' +
        '<div class="theme-grid" role="group" aria-label="Theme">' +
          themeCardHtml('crimson', 'Crimson', 'Signature black canvas with a red pulse.', 'Default', theme) +
          themeCardHtml('minimal', 'Minimal', 'Quiet light surfaces, thin borders, no glow.', '', theme) +
          themeCardHtml('minimal-black', 'Minimal Black', 'Monochrome dark with crisp white accents.', 'New', theme) +
        '</div>' +
      '</section>' +
      '<section class="settings-section">' +
        '<div class="settings-head"><h3>Motion</h3><span class="panel-kicker">ACCESSIBILITY</span></div>' +
        '<label class="setting-row">' +
          '<span class="setting-copy"><strong>Reduce motion</strong>' +
            '<span>Disable transitions, pulses and animated glows.</span></span>' +
          '<input type="checkbox" class="switch" data-setting-toggle="reduceMotion"' +
            (reduce ? ' checked' : '') + ' aria-label="Reduce motion">' +
        '</label>' +
      '</section>' +
      '<section class="settings-section">' +
        '<div class="settings-head"><h3>About</h3><span class="panel-kicker">BUILD</span></div>' +
        '<div class="about-grid">' +
          '<div><span>Version</span><strong>v' + esc(version) + '</strong></div>' +
          '<div><span>Toolchain</span><strong>' + (found ? 'MinGW-w64 ready' : 'Not installed') + '</strong></div>' +
          '<div><span>Repository</span><strong><a href="https://github.com/Futuxe/dllforge" ' +
            'target="_blank" rel="noreferrer">Futuxe/dllforge</a></strong></div>' +
          '<div><span>License</span><strong>MIT</strong></div>' +
        '</div>' +
      '</section>' +
    '</div>';

  openModal({
    wide: true,
    kicker: 'PREFERENCES',
    title: 'Settings',
    sub: 'Themes, motion and build details for this workstation.',
    body,
    foot: '<span class="note">Stored locally. No account, no sync.</span>' +
      '<button class="btn btn-ghost btn-sm" data-setting-reset>Reset</button>' +
      '<button class="btn btn-primary btn-sm" data-modal-close>Done</button>',
  });
  syncThemeCards();
}

/* ----------------------------------------------------------------- events */

function bindModals() {
  if (F.modalsBound) return;
  F.modalsBound = true;

  document.addEventListener('click', event => {
    if (event.target.closest('[data-modal-close]')) {
      event.preventDefault();
      closeModal();
      return;
    }
    const themeChoice = event.target.closest('[data-theme-choice]');
    if (themeChoice) {
      event.preventDefault();
      updateSetting('theme', themeChoice.dataset.themeChoice);
      syncThemeCards();
      return;
    }
    if (event.target.closest('[data-setting-reset]')) {
      event.preventDefault();
      updateSetting('theme', DEFAULT_SETTINGS.theme);
      updateSetting('reduceMotion', DEFAULT_SETTINGS.reduceMotion);
      openSettingsModal();
      return;
    }
    const confirmYes = event.target.closest('[data-confirm-yes]');
    if (confirmYes) {
      event.preventDefault();
      const resolver = modalResolver;
      modalResolver = null;
      closeModal();
      if (resolver) resolver(true);
      return;
    }
    const example = event.target.closest('[data-example]');
    if (example) {
      event.preventDefault();
      chooseExample(example.dataset.example);
      return;
    }
    const load = event.target.closest('[data-project-load]');
    if (load) {
      event.preventDefault();
      loadProjectFile(load.dataset.projectLoad);
      return;
    }
    const remove = event.target.closest('[data-project-delete]');
    if (remove) {
      event.preventDefault();
      deleteProjectFile(remove.dataset.projectDelete);
      return;
    }
    const save = event.target.closest('[data-project-save]');
    if (save) {
      event.preventDefault();
      saveProjectFromModal();
      return;
    }
    const blank = event.target.closest('[data-project-new]');
    if (blank) {
      event.preventDefault();
      (async () => {
        if (F.dirty) {
          const ok = await confirmDialog({
            title: 'Start a blank project?',
            message: 'The current canvas will be replaced. Save it first if you want to keep it.',
            confirmLabel: 'Start blank',
          });
          if (!ok) return;
        }
        setProject(blankProject(), { dirty: false });
        closeModal();
        switchView('blocks');
        toast('Blank canvas ready. Add an export and drag in blocks.', 'info');
      })();
    }
  });

  document.addEventListener('change', event => {
    const toggle = event.target.closest('[data-setting-toggle]');
    if (!toggle) return;
    updateSetting(toggle.dataset.settingToggle, !!toggle.checked);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindModals);
} else {
  bindModals();
}
