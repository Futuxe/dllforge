/* ACWA // DLL FORGE — inspector lists, source preview and event wiring */
'use strict';

/* ------------------------------------------------------------------ exports */

function renderExports() {
  const list = $('#exportsList');
  if (!list || !F.project) return;
  if (!F.project.functions.length) {
    list.innerHTML = '<div class="empty-state">No exports yet. Add one to start forging.</div>';
    return;
  }
  list.innerHTML = F.project.functions.map(fn => {
    let params = (fn.params || '').trim() || 'void';
    if (params.length > 22) params = params.slice(0, 21) + '…';
    return '<button type="button" class="export-row" data-export="' + esc(fn.id) + '">' +
      '<span class="ex-glyph">fn</span>' +
      '<span class="ex-name">' + esc(fn.name) + '</span>' +
      '<span class="ex-sig">' + esc(fn.returnType || 'int') + '(' + esc(params) + ')</span>' +
      '</button>';
  }).join('');
}

/* ------------------------------------------------------------------- edits */

function refreshFunctionSignature(id) {
  const fn = findFunction(id);
  if (!fn) return;
  const card = document.querySelector('.function-card[data-fn="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
  if (!card) return;
  const sig = card.querySelector('.hat-sig');
  if (sig) sig.innerHTML = signatureHtml(fn);
}

function handleEditorInput(event) {
  const fieldEl = event.target.closest('[data-field][data-node]');
  if (fieldEl) {
    const found = findNode(fieldEl.dataset.node);
    if (found) {
      found.node.f[fieldEl.dataset.field] = fieldEl.value;
      markDirty();
    }
    return;
  }
  const fnEl = event.target.closest('[data-fnfield]');
  if (fnEl) {
    const fn = findFunction(fnEl.dataset.fn);
    if (fn) {
      fn[fnEl.dataset.fnfield] = fnEl.value;
      markDirty();
      refreshFunctionSignature(fn.id);
    }
  }
}

function handleEditorChange(event) {
  const fnEl = event.target.closest('[data-fnfield]');
  if (fnEl) {
    const fn = findFunction(fnEl.dataset.fn);
    if (!fn) return;
    const field = fnEl.dataset.fnfield;
    fn[field] = fnEl.value;
    markDirty();
    refreshFunctionSignature(fn.id);
    if (field === 'returnType') {
      renderWorkspace();
      renderExports();
    } else if (['name', 'params', 'cc'].includes(field)) {
      renderExports();
    }
    return;
  }
  const fieldEl = event.target.closest('[data-field][data-node]');
  if (fieldEl) {
    const found = findNode(fieldEl.dataset.node);
    if (found) {
      found.node.f[fieldEl.dataset.field] = fieldEl.value;
      markDirty();
    }
  }
}

/* ------------------------------------------------------------------- source */

const CPP_KEYWORDS = new Set([
  'if', 'else', 'while', 'for', 'switch', 'case', 'default', 'break', 'return',
  'continue', 'do', 'new', 'delete', 'true', 'false', 'nullptr', 'this', 'extern',
]);
const CPP_TYPES = new Set([
  'int', 'void', 'bool', 'char', 'wchar_t', 'unsigned', 'signed', 'long', 'short',
  'float', 'double', 'auto', 'const', 'static', 'inline', 'struct', 'class', 'enum',
  'namespace', 'using', 'std', 'string', 'wstring', 'DWORD', 'BOOL', 'HANDLE',
  'HMODULE', 'LPVOID', 'HKEY', 'LONG', 'BYTE', 'WINAPI', 'APIENTRY', 'TRUE',
  'FALSE', 'WORD', 'LPWSTR', 'LPCWSTR', 'SIZE_T', 'UINT', 'HWND', '__declspec',
  'dllexport', '__cdecl', '__stdcall', 'LSTATUS',
]);

function highlightCpp(code) {
  let out = '';
  let index = 0;
  const length = code.length;
  const push = (cls, text) => {
    out += cls ? '<span class="tok-' + cls + '">' + esc(text) + '</span>' : esc(text);
  };
  while (index < length) {
    const char = code[index];
    const next = code[index + 1];
    if (char === '/' && next === '/') {
      let end = code.indexOf('\n', index);
      if (end < 0) end = length;
      push('cm', code.slice(index, end));
      index = end;
      continue;
    }
    if (char === '/' && next === '*') {
      let end = code.indexOf('*/', index + 2);
      end = end < 0 ? length : end + 2;
      push('cm', code.slice(index, end));
      index = end;
      continue;
    }
    if (char === '#' && (index === 0 || code[index - 1] === '\n')) {
      let end = code.indexOf('\n', index);
      if (end < 0) end = length;
      push('pp', code.slice(index, end));
      index = end;
      continue;
    }
    if (char === '"' || char === "'") {
      const quote = char;
      let end = index + 1;
      while (end < length) {
        if (code[end] === '\\') { end += 2; continue; }
        if (code[end] === quote) { end += 1; break; }
        if (code[end] === '\n') break;
        end += 1;
      }
      push('str', code.slice(index, end));
      index = end;
      continue;
    }
    if (/[0-9]/.test(char) && !/[A-Za-z_]/.test(code[index - 1] || '')) {
      let end = index + 1;
      while (end < length && /[0-9a-fA-FxX.]/.test(code[end])) end += 1;
      push('num', code.slice(index, end));
      index = end;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      let end = index + 1;
      while (end < length && /[A-Za-z0-9_]/.test(code[end])) end += 1;
      const word = code.slice(index, end);
      if (CPP_KEYWORDS.has(word)) push('kw', word);
      else if (CPP_TYPES.has(word)) push('type', word);
      else {
        let look = end;
        while (look < length && (code[look] === ' ' || code[look] === '\t')) look += 1;
        push(code[look] === '(' ? 'fn' : '', word);
      }
      index = end;
      continue;
    }
    push('', char);
    index += 1;
  }
  return out;
}

function switchView(view) {
  F.view = view;
  $$('.top-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.view === view));
  const layout = $('#layout');
  if (layout) layout.classList.toggle('source-mode', view === 'source');
  const sourceView = $('#sourceView');
  if (sourceView) sourceView.hidden = view !== 'source';
  const workspace = $('#workspace');
  if (workspace) workspace.hidden = view === 'source';
  if (view === 'source') previewSource();
}

async function previewSource() {
  const content = $('#sourceContent');
  const stats = $('#sourceStats');
  if (!content || !F.project) return null;
  content.innerHTML = '<div class="loading-line"><span class="spinner"></span> Generating C++ from the block canvas…</div>';
  if (stats) stats.textContent = 'generating…';
  try {
    const data = await request('/api/preview', { project: F.project });
    if (data.ok === false) throw new Error(data.error || 'Generation failed.');
    F.sourceCode = data.code || '';
    const warnings = Array.isArray(data.warnings) && data.warnings.length
      ? '<div class="source-note"><strong>Notes</strong><span>' + data.warnings.map(esc).join('<br>') + '</span></div>'
      : '';
    content.innerHTML = warnings + '<pre class="code-block"><code>' + highlightCpp(F.sourceCode) + '</code></pre>';
    if (stats) {
      stats.textContent = (data.functionCount || 0) + ' exports · ' + (data.blockCount || 0) +
        ' blocks · ' + ((data.libs || []).join(', ') || 'no extra libraries');
    }
    return data;
  } catch (err) {
    F.sourceCode = '';
    content.innerHTML = '<div class="code-error"><strong>Cannot generate C++</strong><br>' + esc(err.message) + '</div>';
    if (stats) stats.textContent = 'generation failed';
    return null;
  }
}

async function downloadSource() {
  if (!F.sourceCode) await previewSource();
  if (!F.sourceCode) {
    toast('Generate the source successfully before downloading it.', 'warn');
    return;
  }
  const name = ((F.project && F.project.dllName) || 'library').replace(/\.dll$/i, '') + '.cpp';
  const blob = new Blob([F.sourceCode], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  toast('Downloaded ' + name + '.', 'success');
}

/* ----------------------------------------------------------------- bindings */

function handleBlockAction(button) {
  const action = button.dataset.act;
  const blockEl = button.closest('.block');
  const fnEl = button.closest('.function-card');
  const blockId = blockEl ? blockEl.dataset.id : '';
  const fnId = fnEl ? fnEl.dataset.fn : '';

  switch (action) {
    case 'block-up': shiftNode(blockId, -1); break;
    case 'block-down': shiftNode(blockId, 1); break;
    case 'block-dup': duplicateNode(blockId); break;
    case 'block-del': deleteBlock(blockId); break;
    case 'block-collapse':
      if (F.collapsed.has(blockId)) F.collapsed.delete(blockId);
      else F.collapsed.add(blockId);
      if (blockEl) blockEl.classList.toggle('collapsed', F.collapsed.has(blockId));
      break;
    case 'fn-up': moveFunction(fnId, -1); break;
    case 'fn-down': moveFunction(fnId, 1); break;
    case 'fn-dup': duplicateFunction(fnId); break;
    case 'fn-del': deleteFunction(fnId); break;
    case 'startup-clear':
      if (!F.project.startup || !F.project.startup.stack.length) return;
      confirmDialog({
        title: 'Clear startup blocks?',
        message: 'This removes every block from DllMain. The startup section stays enabled.',
        confirmLabel: 'Clear blocks',
        danger: true,
      }).then(ok => {
        if (!ok) return;
        F.project.startup.stack = [];
        markDirty(true);
        renderWorkspace();
        updateProjectChrome();
      });
      break;
    case 'startup-off':
      F.project.startup.enabled = false;
      markDirty(true);
      renderWorkspace();
      updateProjectChrome();
      toast('Startup disabled. Its blocks were kept for later.', 'info');
      break;
    default:
      break;
  }
}

function bindWorkspace() {
  if (F.editorBound) return;
  F.editorBound = true;

  const grid = $('#workspaceGrid');
  const paletteScroll = $('#paletteScroll');
  const search = $('#paletteSearch');

  if (search) search.addEventListener('input', renderPalette);

  if (paletteScroll) {
    paletteScroll.addEventListener('click', event => {
      const item = event.target.closest('.pal-item');
      if (!item) return;
      addBlockToActive(item.dataset.type);
    });
    paletteScroll.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const item = event.target.closest('.pal-item');
      if (!item) return;
      event.preventDefault();
      addBlockToActive(item.dataset.type);
    });
    paletteScroll.addEventListener('dragstart', event => {
      const item = event.target.closest('.pal-item');
      if (!item || !event.dataTransfer) return;
      F.drag = { kind: 'new', type: item.dataset.type };
      event.dataTransfer.effectAllowed = 'copy';
      try {
        event.dataTransfer.setData('text/plain', 'forge-new:' + item.dataset.type);
      } catch (err) { /* not critical */ }
      makeDragGhost(event, item.dataset.type, 'new');
      document.body.classList.add('is-dragging');
    });
  }

  if (grid) {
    grid.addEventListener('click', event => {
      const action = event.target.closest('[data-act]');
      if (action) {
        event.preventDefault();
        event.stopPropagation();
        handleBlockAction(action);
        return;
      }
      const block = event.target.closest('.block');
      if (block) selectBlock(block.dataset.id);
      const stack = event.target.closest('.stack');
      if (stack) setActiveStack(stack.dataset.owner);
    });

    grid.addEventListener('dragstart', event => {
      if (event.target.closest('.act-btn')) {
        event.preventDefault();
        return;
      }
      const head = event.target.closest('.block-head');
      if (!head || !event.dataTransfer) return;
      const block = head.closest('.block');
      if (!block) return;
      const found = findNode(block.dataset.id);
      if (!found) return;
      F.drag = { kind: 'move', id: block.dataset.id };
      event.dataTransfer.effectAllowed = 'move';
      try {
        event.dataTransfer.setData('text/plain', 'forge-move:' + block.dataset.id);
      } catch (err) { /* not critical */ }
      makeDragGhost(event, found.node.type, 'move');
      block.classList.add('drag-source');
      document.body.classList.add('is-dragging');
    });

    grid.addEventListener('dragover', event => {
      if (!F.drag) return;
      const stack = event.target.closest('.stack');
      if (!stack || !grid.contains(stack)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = F.drag.kind === 'new' ? 'copy' : 'move';
      showDropIndicator(stack, dropIndexFor(stack, event.clientY));
    });

    grid.addEventListener('dragleave', event => {
      if (!F.drag) return;
      if (event.relatedTarget && grid.contains(event.relatedTarget)) return;
      const indicator = $('.drop-indicator');
      if (indicator) indicator.remove();
      $$('.stack.drop-active').forEach(item => item.classList.remove('drop-active'));
      F.drop = null;
    });

    grid.addEventListener('drop', event => {
      if (!F.drag) return;
      const stack = event.target.closest('.stack');
      if (!stack) return;
      event.preventDefault();
      const index = F.drop && F.drop.stack === stack ? F.drop.index : dropIndexFor(stack, event.clientY);
      const owner = stack.dataset.owner;
      performDrop(owner, index);
      cleanupDrag();
    });
  }

  const exportsList = $('#exportsList');
  if (exportsList) {
    exportsList.addEventListener('click', event => {
      const row = event.target.closest('[data-export]');
      if (!row) return;
      const card = document.querySelector('.function-card[data-fn="' +
        (window.CSS && CSS.escape ? CSS.escape(row.dataset.export) : row.dataset.export) + '"]');
      if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  document.addEventListener('dragend', cleanupDrag);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bindWorkspace);
} else {
  bindWorkspace();
}
