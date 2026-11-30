/* ACWA // DLL FORGE — canvas rendering and block manipulation */
'use strict';

if (!F.collapsed) F.collapsed = new Set();

/* ------------------------------------------------------------------ palette */

function renderPalette() {
  const scroll = $('#paletteScroll');
  if (!scroll || !F.meta) return;
  const query = ($('#paletteSearch') ? $('#paletteSearch').value : '').trim().toLowerCase();
  let shown = 0;
  let total = 0;
  const sections = [];

  for (const cat of F.meta.categories) {
    const blocks = F.meta.blocks.filter(block => {
      if (block.cat !== cat.id) return false;
      total += 1;
      if (!query) return true;
      const haystack = (block.label + ' ' + block.desc + ' ' + block.key + ' ' + cat.label).toLowerCase();
      return haystack.includes(query);
    });
    if (!blocks.length) continue;
    shown += blocks.length;
    const items = blocks.map(block => {
      return '<div class="pal-item" style="--cat:' + esc(cat.color) + '" data-type="' + esc(block.key) + '" ' +
        'draggable="true" role="button" tabindex="0" title="' + esc(block.desc) + '">' +
        '<div class="pi-top"><span class="pi-glyph">' + esc(block.glyph) + '</span><span>' + esc(block.label) + '</span></div>' +
        '<div class="pi-desc">' + esc(block.desc) + '</div></div>';
    }).join('');
    sections.push(
      '<div class="palette-cat">' +
      '<div class="palette-cat-head"><span class="cat-bar" style="--cat:' + esc(cat.color) + '"></span>' +
      esc(cat.label) + '<span class="cat-count">' + blocks.length + '</span></div>' +
      items + '</div>'
    );
  }

  scroll.innerHTML = sections.length
    ? sections.join('')
    : '<div class="search-empty">No blocks match “' + esc(query) + '”. Try “url”, “registry” or “message”.</div>';

  const count = $('#paletteCount');
  if (count) count.textContent = query ? shown + '/' + total : String(total);
}

/* ------------------------------------------------------------------- canvas */

function renderAll() {
  if (!F.project) return;
  renderPalette();
  renderWorkspace();
  if (typeof renderExports === 'function') renderExports();
  updateProjectChrome();
  if (typeof renderCompiler === 'function') renderCompiler();
}

function signatureHtml(fn) {
  const params = (fn.params || '').trim() || 'void';
  return '<b>' + esc(fn.returnType || 'int') + '</b> ' + esc(fn.name || 'Export') + '(' + esc(params) + ')';
}

function renderStack(nodes, owner, emptyText) {
  const body = (Array.isArray(nodes) ? nodes : []).map(renderNode).join('');
  const active = owner === F.activeStack ? ' active-stack' : '';
  return '<div class="stack' + active + '" data-owner="' + esc(owner) + '">' +
    (body || '<div class="empty-hint">' + esc(emptyText) + '</div>') + '</div>';
}

function emptyTextFor(node) {
  if (!node) return 'Drop blocks here';
  switch (node.type) {
    case 'if': return 'Blocks run when the condition is true';
    case 'repeat': return 'Blocks run on every repetition';
    case 'while': return 'Blocks run while the condition stays true';
    default: return 'Drop blocks here';
  }
}

function renderField(node, field) {
  const value = node.f[field.key] != null ? node.f[field.key] : (field.default || '');
  const classes = ['field'];
  if (field.wide) classes.push('wide');
  if (field.raw) classes.push('raw');
  else if (field.env) classes.push('mono');
  let style = '';
  if (field.wide) style = 'flex:1 1 100%';
  else if (field.type === 'select') style = 'width:122px';
  else if (['ms', 'freq', 'dur', 'times'].includes(field.key)) style = 'width:88px';
  else if (['name', 'var', 'store', 'title', 'value'].includes(field.key)) style = 'width:148px';
  const attrs = ' data-node="' + esc(node.id) + '" data-field="' + esc(field.key) + '"';
  const placeholder = field.placeholder || '';
  let control;
  if (field.type === 'select') {
    const options = (field.options || []).map(opt => {
      const selected = String(opt.value) === String(value) ? ' selected' : '';
      return '<option value="' + esc(opt.value) + '"' + selected + '>' + esc(opt.label) + '</option>';
    }).join('');
    control = '<select' + attrs + '>' + options + '</select>';
  } else if (field.type === 'textarea') {
    control = '<textarea' + attrs + ' rows="' + (field.rows || 2) + '" placeholder="' + esc(placeholder) + '" spellcheck="false">' + esc(value) + '</textarea>';
  } else {
    control = '<input' + attrs + ' type="text" value="' + esc(value) + '" placeholder="' + esc(placeholder) + '" spellcheck="false" autocomplete="off">';
  }
  const hint = field.hint ? ' title="' + esc(field.hint) + '"' : '';
  return '<label class="' + classes.join(' ') + '" style="' + style + '"' + hint + '>' +
    '<span class="flabel">' + esc(field.label) + '</span>' + control + '</label>';
}

function renderNode(node) {
  const meta = F.blockMap[node.type] || {
    key: node.type,
    label: node.type,
    glyph: '?',
    cat: 'advanced',
    desc: 'Unknown block',
    fields: [],
  };
  const cat = F.catMap[meta.cat] || { color: '#ba294d', label: 'Block' };
  const collapsed = F.collapsed.has(node.id);
  const fields = (meta.fields || []).map(field => renderField(node, field)).join('');
  const body = meta.container
    ? '<div class="block-body">' + renderStack(node.body || [], node.id, emptyTextFor(node)) + '</div>'
    : '';
  const collapse = meta.container
    ? '<button class="act-btn" data-act="block-collapse" title="Collapse / expand">' + icon('down', 'collapse-btn') + '</button>'
    : '';
  return '<div class="block' + (collapsed ? ' collapsed' : '') + '" data-id="' + esc(node.id) + '" style="--cat:' + esc(cat.color) + '">' +
    '<div class="block-head" draggable="true" data-drag-handle title="Drag to move this block">' +
      '<span class="grip">⋮⋮</span>' +
      '<span class="block-glyph">' + esc(meta.glyph) + '</span>' +
      '<span class="block-title">' + esc(meta.label) + '</span>' +
      '<span class="block-cat">' + esc(cat.label) + '</span>' +
      '<div class="block-actions">' +
        collapse +
        '<button class="act-btn" data-act="block-up" title="Move up">' + icon('up') + '</button>' +
        '<button class="act-btn" data-act="block-down" title="Move down">' + icon('down') + '</button>' +
        '<button class="act-btn" data-act="block-dup" title="Duplicate block">' + icon('dup') + '</button>' +
        '<button class="act-btn danger" data-act="block-del" title="Delete block">' + icon('trash') + '</button>' +
      '</div>' +
    '</div>' +
    '<div class="block-fields">' + fields + '</div>' +
    body +
  '</div>';
}

function renderFunctionCard(fn, index) {
  const isVoid = String(fn.returnType || '').trim().toLowerCase() === 'void';
  const returnField = isVoid ? '' :
    '<label class="hf retval"><span>default return</span>' +
    '<input data-fn="' + esc(fn.id) + '" data-fnfield="returnValue" value="' + esc(fn.returnValue) + '" spellcheck="false" autocomplete="off"></label>';
  return '<div class="function-card" data-fn="' + esc(fn.id) + '">' +
    '<div class="function-hat">' +
      '<div class="hat-top">' +
        '<span class="hat-badge">EXPORT ' + (index + 1) + '</span>' +
        '<span class="hat-sig">' + signatureHtml(fn) + '</span>' +
        '<div class="hat-actions">' +
          '<button class="hat-action" data-act="fn-up" title="Move export up">' + icon('up') + '</button>' +
          '<button class="hat-action" data-act="fn-down" title="Move export down">' + icon('down') + '</button>' +
          '<button class="hat-action" data-act="fn-dup" title="Duplicate export">' + icon('dup') + '</button>' +
          '<button class="hat-action danger" data-act="fn-del" title="Delete export">' + icon('trash') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="hat-fields">' +
        '<label class="hf name"><span>export name</span><input data-fn="' + esc(fn.id) + '" data-fnfield="name" value="' + esc(fn.name) + '" spellcheck="false" autocomplete="off"></label>' +
        '<label class="hf returns"><span>returns</span><input data-fn="' + esc(fn.id) + '" data-fnfield="returnType" value="' + esc(fn.returnType) + '" spellcheck="false" autocomplete="off"></label>' +
        '<label class="hf cc"><span>calling</span><select data-fn="' + esc(fn.id) + '" data-fnfield="cc">' +
          '<option value="__cdecl"' + (fn.cc !== '__stdcall' ? ' selected' : '') + '>__cdecl</option>' +
          '<option value="__stdcall"' + (fn.cc === '__stdcall' ? ' selected' : '') + '>__stdcall</option>' +
        '</select></label>' +
        '<label class="hf params"><span>parameters</span><input data-fn="' + esc(fn.id) + '" data-fnfield="params" value="' + esc(fn.params) + '" placeholder="int a, int b" spellcheck="false" autocomplete="off"></label>' +
        returnField +
      '</div>' +
    '</div>' +
    '<div class="fn-body">' + renderStack(fn.stack, fn.id, 'Drop blocks here — or click a palette block to append') + '</div>' +
  '</div>';
}

function renderWorkspace() {
  const grid = $('#workspaceGrid');
  if (!grid || !F.project) return;
  const parts = [];
  parts.push(
    '<div class="ws-tip"><span class="tip-dot"></span><span>Drag blocks onto the canvas, or click a palette block to append. ' +
    'Text fields expand <code>{param}</code> to parameter values; write <code>{{</code> for a literal brace. ' +
    'Paths such as <code>%TEMP%</code> are expanded when the DLL runs.</span></div>'
  );

  if (F.project.startup && F.project.startup.enabled) {
    parts.push(
      '<div class="function-card startup-card" data-startup-card>' +
        '<div class="function-hat">' +
          '<div class="hat-top">' +
            '<span class="hat-badge">DLLMAIN</span>' +
            '<span class="hat-sig"><b>BOOL</b> DllMain(DLL_PROCESS_ATTACH)</span>' +
            '<div class="hat-actions">' +
              '<button class="hat-action" data-act="startup-clear" title="Clear startup blocks">' + icon('trash') + '</button>' +
              '<button class="hat-action danger" data-act="startup-off" title="Disable startup">' + icon('x') + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="startup-note">Runs inside DllMain when the DLL loads. Keep it fast; do not call LoadLibrary or create threads here.</div>' +
        '</div>' +
        '<div class="fn-body">' + renderStack(F.project.startup.stack, '__startup', 'Startup is empty — drop blocks here') + '</div>' +
      '</div>'
    );
  }

  if (F.project.functions.length) {
    parts.push(F.project.functions.map(renderFunctionCard).join(''));
  } else {
    parts.push(
      '<div class="forge-empty"><div class="fe-mark">fn</div><h2>No exports yet</h2>' +
      '<p>A DLL needs at least one exported function. Add one, then drag blocks into its body.</p>' +
      '<button class="btn btn-primary" data-action="add-function">Add the first export</button></div>'
    );
  }

  parts.push('<button class="add-fn-card" data-action="add-function">+ Add another exported function</button>');
  grid.innerHTML = parts.join('');
  applySelection();
  updateStatusCounts();

  const startupBtn = $('#startupBtn');
  if (startupBtn) {
    const on = !!(F.project.startup && F.project.startup.enabled);
    startupBtn.classList.toggle('accent', on);
    startupBtn.title = on ? 'Startup blocks are enabled (DllMain)' : 'Add blocks that run inside DllMain';
  }
  const toggle = $('#startupToggle');
  if (toggle) toggle.checked = !!(F.project.startup && F.project.startup.enabled);
}

function applySelection() {
  $$('.block').forEach(block => block.classList.toggle('selected', block.dataset.id === F.selectedId));
}

function selectBlock(id) {
  F.selectedId = id;
  const found = findNode(id);
  if (found) F.activeStack = found.owner;
  applySelection();
  $$('.stack').forEach(stack => stack.classList.toggle('active-stack', stack.dataset.owner === F.activeStack));
}

/* --------------------------------------------------------------- operations */

function setActiveStack(owner) {
  F.activeStack = owner;
  $$('.stack').forEach(stack => stack.classList.toggle('active-stack', stack.dataset.owner === owner));
}

function flashAndScroll(id) {
  requestAnimationFrame(() => {
    const el = document.querySelector('.block[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1200);
  });
}

function addFunction() {
  if (!F.project) return;
  const fn = createFunction(uniqueExportName());
  F.project.functions.push(fn);
  F.activeStack = fn.id;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  const card = document.querySelector('.function-card[data-fn="' + (window.CSS && CSS.escape ? CSS.escape(fn.id) : fn.id) + '"]');
  if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  toast('Added export ' + fn.name + '. Drop blocks into its body.', 'success');
}

function addStartup() {
  if (!F.project) return;
  if (!F.project.startup) F.project.startup = { enabled: false, stack: [] };
  if (F.project.startup.enabled) {
    const card = $('[data-startup-card]');
    if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast('Startup is already enabled. Drop blocks into the DLLMAIN card.', 'info');
    return;
  }
  F.project.startup.enabled = true;
  F.activeStack = '__startup';
  markDirty(true);
  renderWorkspace();
  updateProjectChrome();
  const card = $('[data-startup-card]');
  if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  toast('Startup enabled. These blocks run when the DLL is loaded.', 'info');
}

function addBlockToActive(type) {
  if (!F.project || !F.blockMap[type]) return;
  if (!F.project.functions.length && !(F.project.startup && F.project.startup.enabled)) {
    F.project.functions.push(createFunction('Export1'));
  }
  let owner = F.activeStack;
  let stack = findStack(owner);
  if (!stack || (owner === '__startup' && !F.project.startup.enabled)) {
    owner = F.project.functions.length ? F.project.functions[0].id : '__startup';
    stack = findStack(owner);
  }
  if (!stack) return;
  const node = createNode(type);
  stack.push(node);
  F.selectedId = node.id;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  flashAndScroll(node.id);
}

function shiftNode(id, direction) {
  const found = findNode(id);
  if (!found) return;
  const target = found.index + direction;
  if (target < 0 || target >= found.stack.length) return;
  const [node] = found.stack.splice(found.index, 1);
  found.stack.splice(target, 0, node);
  markDirty(true);
  renderWorkspace();
  updateProjectChrome();
}

function duplicateNode(id) {
  const found = findNode(id);
  if (!found) return;
  const copy = regenerateIds(clone(found.node));
  found.stack.splice(found.index + 1, 0, copy);
  F.selectedId = copy.id;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  flashAndScroll(copy.id);
}

async function deleteBlock(id, skipConfirm) {
  const found = findNode(id);
  if (!found) return;
  const meta = F.blockMap[found.node.type];
  const hasChildren = Array.isArray(found.node.body) && found.node.body.length > 0;
  if (!skipConfirm && hasChildren) {
    const ok = await confirmDialog({
      title: 'Delete this container?',
      message: 'The ' + (meta ? meta.label : 'block') + ' block contains nested blocks. Deleting it removes everything inside.',
      confirmLabel: 'Delete block',
      danger: true,
    });
    if (!ok) return;
  }
  found.stack.splice(found.index, 1);
  if (F.selectedId === id) F.selectedId = null;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
}

function deleteSelectedBlock() {
  if (F.selectedId) deleteBlock(F.selectedId);
}

function moveFunction(id, direction) {
  const index = F.project.functions.findIndex(fn => fn.id === id);
  if (index < 0) return;
  const target = index + direction;
  if (target < 0 || target >= F.project.functions.length) return;
  const [fn] = F.project.functions.splice(index, 1);
  F.project.functions.splice(target, 0, fn);
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
}

function uniqueFunctionName(base) {
  const used = new Set(F.project.functions.map(fn => fn.name));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(base + index)) index += 1;
  return base + index;
}

function duplicateFunction(id) {
  const fn = findFunction(id);
  if (!fn) return;
  const copy = clone(fn);
  copy.id = uid('fn');
  copy.name = uniqueFunctionName(fn.name + 'Copy');
  copy.stack = copy.stack.map(regenerateIds);
  const index = F.project.functions.findIndex(item => item.id === id);
  F.project.functions.splice(index + 1, 0, copy);
  F.activeStack = copy.id;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  const card = document.querySelector('.function-card[data-fn="' + (window.CSS && CSS.escape ? CSS.escape(copy.id) : copy.id) + '"]');
  if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

async function deleteFunction(id) {
  const fn = findFunction(id);
  if (!fn) return;
  if (F.project.functions.length <= 1) {
    toast('A project needs at least one exported function.', 'warn');
    return;
  }
  const ok = await confirmDialog({
    title: 'Delete ' + fn.name + '?',
    message: 'The export and its ' + plural(countNodes(fn.stack), 'block', 'blocks') + ' will be removed from this project.',
    confirmLabel: 'Delete export',
    danger: true,
  });
  if (!ok) return;
  F.project.functions = F.project.functions.filter(item => item.id !== id);
  if (F.activeStack === id) F.activeStack = F.project.functions[0].id;
  if (F.selectedId && !findNode(F.selectedId)) F.selectedId = null;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  toast('Deleted export ' + fn.name + '.', 'info');
}

function nodeContains(container, id) {
  if (!container) return false;
  if (container.id === id) return true;
  for (const child of container.body || []) {
    if (nodeContains(child, id)) return true;
  }
  return false;
}

function performDrop(owner, index) {
  if (!F.drag || !F.project) return;
  const targetStack = findStack(owner);
  if (!targetStack) {
    toast('That stack is not available.', 'warn');
    return;
  }
  const at = Math.max(0, Math.min(index, targetStack.length));
  if (F.drag.kind === 'new') {
    const node = createNode(F.drag.type);
    targetStack.splice(at, 0, node);
    F.activeStack = owner;
    F.selectedId = node.id;
    markDirty(true);
    renderWorkspace();
    renderExports();
    updateProjectChrome();
    flashAndScroll(node.id);
    return;
  }
  const found = findNode(F.drag.id);
  if (!found) return;
  if (nodeContains(found.node, owner)) {
    toast('A block cannot be dropped inside itself.', 'warn');
    return;
  }
  let insert = at;
  if (found.stack === targetStack && found.index < at) insert -= 1;
  found.stack.splice(found.index, 1);
  insert = Math.max(0, Math.min(insert, targetStack.length));
  targetStack.splice(insert, 0, found.node);
  F.activeStack = owner;
  F.selectedId = found.node.id;
  markDirty(true);
  renderWorkspace();
  renderExports();
  updateProjectChrome();
  flashAndScroll(found.node.id);
}

/* -------------------------------------------------------------- drag helpers */

function dragMeta(type) {
  const block = F.blockMap[type] || { label: type, glyph: '?', cat: 'advanced' };
  const cat = F.catMap[block.cat] || { color: '#ba294d' };
  return { label: block.label, glyph: block.glyph, color: cat.color };
}

function makeDragGhost(event, type, kind) {
  if (!event.dataTransfer) return;
  const meta = dragMeta(type);
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.style.left = '-1000px';
  ghost.style.top = '0';
  ghost.innerHTML = '<div class="dg-card" style="--cat:' + esc(meta.color) + '">' +
    '<span class="block-glyph">' + esc(meta.glyph) + '</span>' +
    '<span class="block-title">' + esc(meta.label) + '</span>' +
    '<span class="dg-label">' + (kind === 'new' ? 'NEW' : 'MOVE') + '</span></div>';
  document.body.appendChild(ghost);
  try {
    event.dataTransfer.setDragImage(ghost, 26, 20);
  } catch (err) {
    /* the browser will fall back to its default drag image */
  }
  setTimeout(() => ghost.remove(), 0);
}

function dropIndexFor(stack, clientY) {
  const blocks = Array.from(stack.children).filter(el => el.classList.contains('block'));
  for (let index = 0; index < blocks.length; index += 1) {
    const rect = blocks[index].getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) return index;
  }
  return blocks.length;
}

function showDropIndicator(stack, index) {
  if (F.drop && F.drop.stack === stack && F.drop.index === index && stack.querySelector(':scope > .drop-indicator')) return;
  const existing = $('.drop-indicator');
  if (existing) existing.remove();
  $$('.stack.drop-active').forEach(item => item.classList.remove('drop-active'));
  stack.classList.add('drop-active');
  const indicator = document.createElement('div');
  indicator.className = 'drop-indicator';
  const blocks = Array.from(stack.children).filter(el => el.classList.contains('block'));
  if (!blocks.length) {
    const hint = Array.from(stack.children).find(el => el.classList.contains('empty-hint'));
    if (hint) stack.insertBefore(indicator, hint);
    else stack.appendChild(indicator);
  } else if (index >= blocks.length) {
    stack.appendChild(indicator);
  } else {
    stack.insertBefore(indicator, blocks[index]);
  }
  F.drop = { stack, index };
}

function cleanupDrag() {
  document.body.classList.remove('is-dragging');
  $$('.drag-source').forEach(el => el.classList.remove('drag-source'));
  $$('.drop-indicator').forEach(el => el.remove());
  $$('.stack.drop-active').forEach(el => el.classList.remove('drop-active'));
  F.drag = null;
  F.drop = null;
}
