'use strict';

/* ------------------------------------------------------------------ *
 * Page scanner — injected into the page (and its iframes).
 * Must be fully self-contained: it runs in the page, not in the popup.
 * ------------------------------------------------------------------ */
function scanFormFields() {
  const SKIP_TYPES = new Set(['submit', 'button', 'reset', 'image']);
  const clean = (s) =>
    (s || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[\s:*]+$/, '')
      .trim();

  // Collect controls, descending into open shadow roots (web components).
  const controls = [];
  const walk = (root) => {
    root
      .querySelectorAll('input, select, textarea, [contenteditable="true"], [contenteditable=""]')
      .forEach((el) => controls.push(el));
    root.querySelectorAll('*').forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot);
    });
  };
  walk(document);

  const textOfLabel = (labelEl) => {
    const clone = labelEl.cloneNode(true);
    clone.querySelectorAll('input, select, textarea, button, script, style').forEach((n) => n.remove());
    return clean(clone.textContent);
  };

  const textByIds = (el, attr) => {
    const ids = (el.getAttribute(attr) || '').split(/\s+/).filter(Boolean);
    const root = el.getRootNode();
    return clean(
      ids
        .map((id) => (root.getElementById ? root.getElementById(id) : document.getElementById(id)))
        .filter(Boolean)
        .map((n) => n.textContent)
        .join(' ')
    );
  };

  // Text immediately before the control (e.g. "Name: <input>" or a table cell to the left).
  const nearbyText = (el) => {
    let node = el;
    for (let depth = 0; depth < 3 && node; depth++) {
      let prev = node.previousSibling;
      while (prev) {
        const t = clean(prev.textContent);
        if (t && !(prev.querySelector && prev.querySelector('input, select, textarea'))) {
          return t.length <= 80 ? t : '';
        }
        if (t) break;
        prev = prev.previousSibling;
      }
      node = node.parentElement;
      if (node && /^(FORM|BODY)$/.test(node.tagName)) break;
    }
    return '';
  };

  const humanize = (s) =>
    clean(
      (s || '')
        .replace(/\[\]$/, '')
        .replace(/[_\-.[\]]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
    ).replace(/^./, (c) => c.toUpperCase());

  const labelFor = (el) => {
    if (el.labels && el.labels.length) {
      const t = textOfLabel(el.labels[0]);
      if (t) return t;
    }
    const byIds = textByIds(el, 'aria-labelledby');
    if (byIds) return byIds;
    const aria = clean(el.getAttribute('aria-label'));
    if (aria) return aria;
    const near = nearbyText(el);
    if (near) return near;
    const ph = clean(el.getAttribute('placeholder'));
    if (ph) return ph;
    const title = clean(el.getAttribute('title'));
    if (title) return title;
    if (el.name) return humanize(el.name);
    if (el.id) return humanize(el.id);
    return '';
  };

  const groupFor = (el) => {
    const form = el.form || el.closest('form');
    if (!form) return 'Fields outside a form';
    const forms = Array.from(document.querySelectorAll('form'));
    const name =
      clean(form.getAttribute('aria-label')) ||
      textByIds(form, 'aria-labelledby') ||
      clean(form.getAttribute('name')) ||
      clean(form.id) ||
      '';
    return name ? `Form: ${humanize(name)}` : `Form ${forms.indexOf(form) + 1}`;
  };

  const sectionFor = (el) => {
    const fs = el.closest('fieldset');
    const legend = fs && fs.querySelector(':scope > legend');
    return legend ? clean(legend.textContent) : '';
  };

  const fields = [];
  const radioGroups = new Map();

  controls.forEach((el, index) => {
    const tag = el.tagName.toLowerCase();
    const type = el.isContentEditable && tag !== 'input' && tag !== 'textarea'
      ? 'richtext'
      : tag === 'input'
        ? (el.type || 'text').toLowerCase()
        : tag;

    if (SKIP_TYPES.has(type)) return;
    // Skip nested contenteditable children (only take the editable root).
    if (type === 'richtext' && el.parentElement && el.parentElement.isContentEditable) return;

    const base = {
      key: `${index}`,
      type,
      group: groupFor(el),
      section: sectionFor(el),
      hidden: type === 'hidden',
      isPassword: type === 'password',
      name: el.getAttribute('name') || el.id || '',
    };

    if (type === 'radio') {
      const groupKey = `${base.group}::${el.name || `__radio_${index}`}`;
      let entry = radioGroups.get(groupKey);
      if (!entry) {
        const fs = el.closest('fieldset');
        const legend = fs && fs.querySelector(':scope > legend');
        const groupLabel =
          (legend && clean(legend.textContent)) ||
          textByIds(el.closest('[role="radiogroup"]') || el, 'aria-labelledby') ||
          (el.name ? humanize(el.name) : labelFor(el));
        // If the legend became the label, don't also emit it as a section heading.
        entry = { ...base, label: groupLabel, value: '', section: base.section === groupLabel ? '' : base.section };
        radioGroups.set(groupKey, entry);
        fields.push(entry);
      }
      if (el.checked) entry.value = labelFor(el) || el.value;
      return;
    }

    let value;
    if (type === 'checkbox') value = el.checked ? 'Yes' : 'No';
    else if (type === 'file') value = Array.from(el.files || []).map((f) => f.name).join(', ');
    else if (tag === 'select')
      value = Array.from(el.selectedOptions || [])
        .map((o) => clean(o.textContent) || o.value)
        .join(', ');
    else if (type === 'richtext') value = (el.innerText || '').trim();
    else value = el.value != null ? String(el.value) : '';

    fields.push({ ...base, label: labelFor(el), value });
  });

  return {
    title: document.title,
    url: location.href,
    fields,
  };
}

/* ------------------------------------------------------------------ *
 * Popup logic
 * ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const els = {
  pageInfo: $('pageInfo'),
  selectAll: $('selectAll'),
  count: $('count'),
  filter: $('filter'),
  includeEmpty: $('includeEmpty'),
  includeHidden: $('includeHidden'),
  revealPasswords: $('revealPasswords'),
  list: $('fieldList'),
  status: $('status'),
  rescan: $('rescan'),
  download: $('download'),
  export: $('export'),
};

const state = {
  page: { title: '', url: '' },
  fields: [], // all scanned fields
  selected: new Set(), // field ids
};

function setStatus(msg, isError = false) {
  els.status.textContent = msg;
  els.status.classList.toggle('error', isError);
}

function displayValue(f) {
  if (f.isPassword && !els.revealPasswords.checked && f.value) return '•'.repeat(Math.min(f.value.length, 12));
  return f.value;
}

function visibleFields() {
  const q = els.filter.value.trim().toLowerCase();
  return state.fields.filter((f) => {
    if (f.hidden && !els.includeHidden.checked) return false;
    if (!f.value && !els.includeEmpty.checked) return false;
    if (!q) return true;
    return `${f.label} ${f.value} ${f.name} ${f.type}`.toLowerCase().includes(q);
  });
}

function render() {
  const fields = visibleFields();
  els.list.textContent = '';

  if (!state.fields.length) {
    const li = document.createElement('li');
    li.className = 'group-heading';
    li.textContent = 'No form fields found on this page.';
    els.list.appendChild(li);
  }

  let lastGroup = null;
  const multipleGroups = new Set(state.fields.map((f) => f.group)).size > 1;

  for (const f of fields) {
    if (multipleGroups && f.group !== lastGroup) {
      const h = document.createElement('li');
      h.className = 'group-heading';
      h.textContent = f.group;
      els.list.appendChild(h);
      lastGroup = f.group;
    }

    const li = document.createElement('li');
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state.selected.has(f.id);
    cb.addEventListener('change', () => {
      if (cb.checked) state.selected.add(f.id);
      else state.selected.delete(f.id);
      updateCounts();
    });

    const title = document.createElement('span');
    title.className = 'field-label';
    title.textContent = f.displayLabel;
    const typeTag = document.createElement('span');
    typeTag.className = 'field-type';
    typeTag.textContent = f.type;
    title.appendChild(typeTag);

    const val = document.createElement('span');
    const shown = displayValue(f);
    val.className = 'field-value' + (shown ? '' : ' empty');
    val.textContent = shown ? shown.replace(/\s*\n\s*/g, ' ⏎ ') : '(empty)';
    val.title = shown;

    label.append(cb, title, val);
    li.appendChild(label);
    els.list.appendChild(li);
  }

  updateCounts();
}

function updateCounts() {
  const fields = visibleFields();
  const selectedVisible = fields.filter((f) => state.selected.has(f.id)).length;
  els.selectAll.checked = fields.length > 0 && selectedVisible === fields.length;
  els.selectAll.indeterminate = selectedVisible > 0 && selectedVisible < fields.length;
  els.count.textContent = `${selectedVisible} of ${fields.length} selected`;
  const none = selectedVisible === 0;
  els.export.disabled = none;
  els.download.disabled = none;
}

function selectedFieldsInOrder() {
  // Only export what the user can see and has ticked.
  return visibleFields().filter((f) => state.selected.has(f.id));
}

/* ---------- Markdown ---------- */
function escapeMd(s) {
  return String(s).replace(/([\\`*_[\]<>|])/g, '\\$1');
}

function buildMarkdown(fields) {
  const now = new Date();
  const lines = [];
  lines.push(`# ${escapeMd(state.page.title || 'Form export')}`, '');
  lines.push(`- **Source:** <${state.page.url}>`);
  lines.push(`- **Exported:** ${now.toLocaleString()}`);
  lines.push(`- **Fields:** ${fields.length}`, '');

  const groups = new Map();
  for (const f of fields) {
    if (!groups.has(f.group)) groups.set(f.group, []);
    groups.get(f.group).push(f);
  }
  const showGroupHeadings = groups.size > 1;

  for (const [group, items] of groups) {
    if (showGroupHeadings) lines.push(`## ${escapeMd(group)}`, '');
    let lastSection = '';
    for (const f of items) {
      if (f.section && f.section !== lastSection) {
        lines.push('', `${showGroupHeadings ? '###' : '##'} ${escapeMd(f.section)}`, '');
        lastSection = f.section;
      }
      const value = f.isPassword && !els.revealPasswords.checked && f.value ? '********' : f.value;
      const label = `**${escapeMd(f.displayLabel)}:**`;
      if (!value) {
        lines.push(`- ${label} _(empty)_`);
      } else if (value.includes('\n')) {
        lines.push(`- ${label}`);
        value.split(/\r?\n/).forEach((l) => lines.push(`  > ${escapeMd(l)}`));
      } else {
        lines.push(`- ${label} ${escapeMd(value)}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

function suggestedFilename() {
  const base = (state.page.title || 'form-export')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'form-export';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  return `${base}-${stamp}.md`;
}

/* ---------- Scanning ---------- */
async function scan() {
  setStatus('Reading form fields…');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('No active tab.');

  let results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: scanFormFields,
    });
  } catch (e) {
    // Some frames may be off-limits; fall back to the top frame only.
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanFormFields,
    });
  }

  const top = results.find((r) => r.frameId === 0) || results[0];
  state.page = { title: top?.result?.title || tab.title || '', url: top?.result?.url || tab.url || '' };

  const fields = [];
  for (const r of results) {
    if (!r.result) continue;
    const inFrame = r.frameId !== 0;
    for (const f of r.result.fields) {
      fields.push({
        ...f,
        id: `${r.frameId}:${f.key}`,
        group: inFrame ? `Embedded frame — ${f.group}` : f.group,
      });
    }
  }

  // Make labels unique so the Markdown is unambiguous.
  const seen = new Map();
  for (const f of fields) {
    const base = f.label || `Unlabeled ${f.type} field`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    f.displayLabel = n > 1 ? `${base} (${n})` : base;
  }

  // Keep previous selection across rescans; drop ids that no longer exist.
  const ids = new Set(fields.map((f) => f.id));
  state.selected = new Set([...state.selected].filter((id) => ids.has(id)));
  state.fields = fields;

  els.pageInfo.textContent = state.page.title || state.page.url;
  els.pageInfo.title = state.page.url;
  setStatus(`Found ${fields.length} field${fields.length === 1 ? '' : 's'}.`);
  render();
}

async function safeScan() {
  try {
    await scan();
  } catch (e) {
    state.fields = [];
    render();
    setStatus(
      /cannot be scripted|chrome:\/\/|Cannot access/i.test(e.message)
        ? 'This page can’t be read by extensions (browser pages, Chrome Web Store, etc.).'
        : `Couldn’t read the page: ${e.message}`,
      true
    );
  }
}

/* ---------- Events ---------- */
els.selectAll.addEventListener('change', () => {
  const fields = visibleFields();
  for (const f of fields) {
    if (els.selectAll.checked) state.selected.add(f.id);
    else state.selected.delete(f.id);
  }
  render();
});

[els.filter].forEach((el) => el.addEventListener('input', render));
[els.includeEmpty, els.includeHidden, els.revealPasswords].forEach((el) => el.addEventListener('change', render));
els.rescan.addEventListener('click', safeScan);

els.export.addEventListener('click', async () => {
  const fields = selectedFieldsInOrder();
  if (!fields.length) return;
  const markdown = buildMarkdown(fields);
  const id = `export-${Date.now()}`;
  await chrome.storage.session.set({ [id]: { markdown, filename: suggestedFilename() } });
  await chrome.tabs.create({ url: chrome.runtime.getURL(`preview.html?id=${encodeURIComponent(id)}`) });
});

els.download.addEventListener('click', () => {
  const fields = selectedFieldsInOrder();
  if (!fields.length) return;
  const blob = new Blob([buildMarkdown(fields)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedFilename();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  setStatus(`Downloaded ${fields.length} field${fields.length === 1 ? '' : 's'}.`);
});

safeScan();
