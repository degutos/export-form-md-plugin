'use strict';

const md = document.getElementById('md');
const filename = document.getElementById('filename');
const toast = document.getElementById('toast');

function flash(msg) {
  toast.textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (toast.textContent = ''), 2000);
}

(async () => {
  const id = new URLSearchParams(location.search).get('id');
  const data = id ? (await chrome.storage.session.get(id))[id] : null;
  if (!data) {
    md.value = '<!-- This temporary export is no longer available (it is cleared when Chrome closes). Run the export again. -->';
    filename.value = 'form-export.md';
    return;
  }
  md.value = data.markdown;
  filename.value = data.filename;
  document.title = `${data.filename} (temp)`;
})();

document.getElementById('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(md.value);
  flash('Copied to clipboard');
});

document.getElementById('download').addEventListener('click', () => {
  let name = filename.value.trim() || 'form-export.md';
  if (!/\.md$/i.test(name)) name += '.md';
  const url = URL.createObjectURL(new Blob([md.value], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  flash(`Saved ${name}`);
});
