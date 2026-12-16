'use strict';
// Everything around the prompt: branches, attachments, the + menu and slash commands.
let repo = null,
  wantBranches = false,
  switching = false,
  nextWorktree = false,
  slashAt = 0;
const flyout = $('#flyout');
const started = () => !!session?.items.length;
const here = () => branch || session?.worktree?.branch || '';
const startFrom = () => (!started() && !session?.worktree && draft().worktree) || '';

function placeButton() {
  if (!here()) return '';
  const from = startFrom();
  const title = from
    ? 'New worktree from ' + from
    : session.worktree
      ? 'Worktree from ' + session.worktree.from
      : 'Branch';
  return (
    '<button data-act="place" id="place" aria-haspopup="true" title="' +
    esc(title) +
    '"' +
    (switching ? ' disabled' : '') +
    '>' +
    icon(from || session.worktree ? 'split' : 'git-branch') +
    '<span class="cut">' +
    (from ? 'New worktree <em>from ' + esc(from) + '</em>' : esc(here())) +
    '</span>' +
    icon('chevron-down', 12) +
    '</button>'
  );
}
function changesButton() {
  if (!changed) return '';
  const label = (changed >= 1000 ? '1000+' : changed) + ' changed file' + (changed === 1 ? '' : 's');
  return row('changes', 'file-diff', label);
}
function openPlace() {
  if (menu === 'place') return hideMenu();
  wantBranches = true;
  scoped('branches');
  scoped('changes');
}
function placeMenu() {
  const anchor = $('#place');
  if (!anchor) return;
  const toggle = started()
    ? row('worktreeSession', 'split', 'New session in a worktree', session.project)
    : '<label class="switchrow">' +
      icon('split') +
      '<span>New worktree<small>Work in a separate copy of the project</small></span><input type="checkbox" role="switch" id="worktree" ' +
      (startFrom() ? 'checked' : '') +
      '></label>';
  popup(
    'place',
    anchor,
    '<div class="filter">' +
      icon('search') +
      '<input id="filterBranch" aria-label="Find a branch" spellcheck="false"></div>' +
      '<small id="branchHead"></small><div id="branchList"></div>' +
      // A worktree needs a commit to start from.
      (repo.commits ? '<hr>' + toggle : ''),
  );
  branchResults();
  // Open below the control whenever a useful list fits there, otherwise above.
  const box = anchor.getBoundingClientRect(),
    list = $('#branchList'),
    room = innerHeight - box.bottom - 14 - (pop.offsetHeight - list.offsetHeight);
  if (room >= 124) list.style.maxHeight = Math.min(232, room) + 'px';
  placePopup(anchor, room < 124);
  $('#filterBranch').focus();
}
function branchResults() {
  const query = $('#filterBranch').value.trim(),
    from = startFrom(),
    picked = from || repo.current;
  $('#filterBranch').placeholder = from ? 'Find a branch…' : 'Find or create a branch…';
  $('#branchHead').textContent = from ? 'Start from' : 'Switch branch';
  const rows = repo.list
    .filter((b) => b.name.toLowerCase().includes(query.toLowerCase()))
    .map((b) => {
      const blocked = !from && b.open;
      const note = blocked
        ? b.open === 'project'
          ? 'Open in project'
          : 'Open in a worktree'
        : b.remote
          ? 'Remote'
          : when(b.updated);
      return (
        '<button data-act="pickBranch" data-value="' +
        esc(b.name) +
        '"' +
        (blocked ? ' disabled title="Git allows a branch to be open in one place at a time"' : '') +
        (b.name === picked ? ' aria-current="true"' : '') +
        '>' +
        icon('git-branch') +
        '<span class="cut">' +
        esc(b.name) +
        '</span>' +
        (b.name === picked ? icon('check') : '<small>' + note + '</small>') +
        '</button>'
      );
    });
  if (query && !from && !repo.list.some((b) => b.name === query))
    rows.push(row('createBranch', 'plus', 'Create “' + query + '” from ' + repo.current, query));
  $('#branchList').innerHTML = rows.join('') || '<p>No matching branches</p>';
}
function moveTo(type, name) {
  hideModal();
  switching = true;
  scoped(type, { name });
  controls();
  promptEl.focus();
}
function pickBranch(name) {
  if (startFrom()) {
    draft().worktree = name;
    controls();
    return promptEl.focus();
  }
  if (name === repo.current) return promptEl.focus();
  if (!changed) return moveTo('switchBranch', name);
  dialog(
    'Switch to ' + name + '?',
    '<p>You have ' +
      changed +
      ' uncommitted file' +
      (changed === 1 ? '' : 's') +
      ' on ' +
      esc(repo.current) +
      '. ' +
      (changed === 1 ? 'It' : 'They') +
      ' will come with you. If there is a conflict, nothing is switched and your files stay as they are.</p><div class="dialogfoot">' +
      row('close', null, 'Cancel') +
      (started() || session.worktree || !repo.commits
        ? ''
        : row('useWorktree', null, 'Use a worktree', name, '', 'outline')) +
      row('switchNow', null, 'Switch branch', name, '', 'primary') +
      '</div>',
  );
}
function worktreeFrom(name) {
  draft().worktree = name;
  controls();
}

// ---- Attachments ----------------------------------------------------------
const maxUploads = 10,
  held = [];
function pickUploads(folder) {
  if (session) return scoped('pickAttachments', { folder });
  toast('Open a project first.');
  post('pickFolder');
}
function skippedToast(list) {
  if (!list.length) return;
  const names = list.map((s) => s.name),
    reasons = new Set(list.map((s) => s.reason));
  toast(
    'Skipped ' +
      names.slice(0, 3).join(', ') +
      (names.length > 3 ? ' and ' + (names.length - 3) + ' more' : '') +
      '. ' +
      (reasons.size === 1 ? list[0].reason : 'Attach photos up to 5 MB, text files up to 512 KB, or folders.'),
  );
}
const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: reader.result.split(',')[1] ?? '' });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
async function dropFiles(transfer) {
  if (!session) return;
  const { id } = session;
  // Entries are only readable while the drop event is handled.
  const entries = [...transfer.items]
    .filter((item) => item.kind === 'file')
    .map((item) => ({ folder: item.webkitGetAsEntry()?.isDirectory, file: item.getAsFile() }));
  const files = [];
  for (const { folder, file } of entries) {
    if (!file) continue;
    if (folder) held.push({ name: file.name, reason: 'Use Add folder in the + menu for folders.' });
    else if (file.size > 5 * 1024 * 1024)
      held.push({ name: file.name, reason: 'Attach photos up to 5 MB, text files up to 512 KB, or folders.' });
    else
      await readFile(file).then(
        (data) => files.push(data),
        () => held.push({ name: file.name, reason: 'The file could not be read.' }),
      );
  }
  if (files.length) post('attachData', { id, files });
  else skippedToast(held.splice(0));
}
// A small copy for the conversation. The full photo is stored by the engine.
async function thumbnail(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement('canvas'),
    side = Math.min(image.naturalWidth, image.naturalHeight);
  canvas.width = canvas.height = 48;
  canvas
    .getContext('2d')
    .drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      48,
      48,
    );
  return canvas.toDataURL('image/png');
}
async function attached({ id, items, skipped }) {
  if (!drafts.has(id)) drafts.set(id, newDraft());
  const { uploads } = drafts.get(id);
  const skip = [...held.splice(0), ...skipped];
  for (const { src, ...item } of items) {
    if (uploads.length >= maxUploads) {
      post('detach', { key: item.key });
      skip.push({ name: item.name, reason: 'Attach up to ' + maxUploads + ' files to a message.' });
      continue;
    }
    uploads.push(item);
    if (src)
      thumbnail(src)
        .then((thumb) => {
          item.thumb = thumb;
          if (session?.id === id) controls();
        })
        .catch(() => {});
  }
  skippedToast(skip);
  if (session?.id !== id) return;
  controls();
  if (!modal.open) promptEl.focus();
}
const fileIcon = (f, size) =>
  f.thumb
    ? '<img alt="" src="' + esc(f.thumb) + '">'
    : icon({ photo: 'image', folder: 'folder' }[f.kind] || 'file-text', size);
function attachments() {
  const { files, uploads } = draft();
  return (
    files.map((f) => row('detach', 'file-text', basename(f), f, icon('x', 12))).join('') +
    uploads
      .map(
        (f) =>
          '<button data-act="dropUpload" data-value="' +
          esc(f.key) +
          '" title="Remove ' +
          esc(f.name) +
          '">' +
          fileIcon(f, 16) +
          '<span class="cut">' +
          esc(f.name) +
          '</span><small>' +
          esc(f.note) +
          '</small>' +
          icon('x', 12) +
          '</button>',
      )
      .join('')
  );
}
const sentFiles = (files) =>
  files?.length
    ? '<div class="sent">' +
      files.map((f) => '<span>' + fileIcon(f, 13) + esc(f.name) + '</span>').join('') +
      '</div>'
    : '';
const compose = $('#compose');
compose.addEventListener('dragover', (e) => {
  e.preventDefault();
  compose.classList.add('drop');
});
compose.addEventListener('dragleave', (e) => {
  if (!compose.contains(e.relatedTarget)) compose.classList.remove('drop');
});
compose.addEventListener('drop', (e) => {
  compose.classList.remove('drop');
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  void dropFiles(e.dataTransfer);
});

// ---- The + menu -----------------------------------------------------------
function plusMenu(anchor) {
  popup(
    'plus',
    anchor,
    row('pickFiles', 'paperclip', 'Add files or photos', '', '<kbd>⌘ U</kbd>') +
      row('pickDir', 'folder', 'Add folder') +
      row('slash', 'square-slash', 'Slash commands') +
      '<button id="flyRow" aria-haspopup="true" aria-expanded="false"' +
      (session?.busy ? ' disabled' : '') +
      '>' +
      icon('shield-check') +
      '<span class="cut">Permission mode</span><small>' +
      policyLabel() +
      '</small>' +
      icon('chevron-right', 14) +
      '</button>',
    true,
  );
  if (!pop.hidden) pop.querySelector('button').focus({ focusVisible: false });
}
function openFlyout(focus) {
  const anchor = $('#flyRow');
  if (!anchor || anchor.disabled) return;
  flyout.innerHTML = policyRows();
  flyout.hidden = false;
  anchor.classList.add('on');
  anchor.setAttribute('aria-expanded', 'true');
  const side = pop.getBoundingClientRect(),
    width = flyout.offsetWidth,
    height = flyout.offsetHeight;
  flyout.style.left =
    (side.right + width + 12 > innerWidth ? Math.max(8, side.left - width - 4) : side.right + 4) + 'px';
  flyout.style.top =
    Math.max(8, Math.min(anchor.getBoundingClientRect().bottom + 5, innerHeight - 8) - height) + 'px';
  if (focus) flyout.querySelector('button:not(:disabled)')?.focus();
}
function closeFlyout() {
  flyout.hidden = true;
  $('#flyRow')?.classList.remove('on');
  $('#flyRow')?.setAttribute('aria-expanded', 'false');
}
pop.addEventListener('click', (e) => {
  // Keyboard activation reports no click count. Move focus only then.
  if (e.target.closest('#flyRow')) openFlyout(e.detail === 0);
});
pop.addEventListener('mouseover', (e) => {
  if (menu !== 'plus') return;
  const button = e.target.closest('button');
  if (button?.id !== 'flyRow') return button && closeFlyout();
  if (flyout.hidden) openFlyout();
});
pop.addEventListener('input', (e) => {
  if (e.target.id === 'filterBranch') branchResults();
});
pop.addEventListener('change', (e) => {
  if (e.target.id !== 'worktree') return;
  worktreeFrom(e.target.checked ? repo.current : '');
  branchResults();
});
function step(list, e, wrap) {
  const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!move) return;
  e.preventDefault();
  const next = list.indexOf(document.activeElement) + move;
  list[wrap ? (next + list.length) % list.length : Math.max(0, next)]?.focus();
}
for (const el of [pop, flyout])
  el.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (menu === 'place') {
      const rows = $$('#branchList button:not(:disabled)');
      if (e.key === 'Enter' && e.target.id === 'filterBranch') {
        e.preventDefault();
        rows[0]?.click();
      }
      step([$('#filterBranch'), ...rows], e);
    }
    if (menu !== 'plus') return;
    step([...el.querySelectorAll('button:not(:disabled)')], e, true);
    if (e.key === 'ArrowRight' && document.activeElement.id === 'flyRow') {
      e.preventDefault();
      openFlyout(true);
    }
    if (e.key === 'ArrowLeft' && el === flyout) {
      e.preventDefault();
      closeFlyout();
      $('#flyRow').focus();
    }
  });

// ---- Slash commands -------------------------------------------------------
const slashes = {
  plan: ['list-checks', 'Inspect without changing files'],
  build: ['hammer', 'Make changes with your permission mode'],
  model: ['box', 'Choose a model'],
  clear: ['square-pen', 'Start a new session in this project'],
};
const typingSlash = () => /^\/\S*$/.test(promptEl.value);
const slashRows = () =>
  Object.keys(slashes).filter(
    (k) =>
      (!session?.busy || k === 'clear') &&
      (!typingSlash() || k.startsWith(promptEl.value.slice(1).toLowerCase())),
  );
function slashMenu() {
  const body =
    slashRows()
      .map(
        (k, i) =>
          '<button data-act="runSlash" data-value="' +
          k +
          '" class="' +
          (i === slashAt ? 'on' : '') +
          '">' +
          icon(slashes[k][0]) +
          '<b>/' +
          k +
          '</b><small class="cut">' +
          slashes[k][1] +
          '</small></button>',
      )
      .join('') || '<small>No matching commands</small>';
  if (menu === 'slash') hideMenu();
  popup('slash', compose, body, true);
}
function runSlash(name) {
  if (typingSlash()) promptEl.value = draft().text = '';
  fit();
  if (name === 'plan' || name === 'build') return action('setMode', name);
  if (name === 'model') return chooseModel($('#model'));
  newSession();
}
promptEl.addEventListener('input', () => {
  slashAt = 0;
  if (typingSlash()) slashMenu();
  else if (menu === 'slash') hideMenu();
});
promptEl.addEventListener('keydown', (e) => {
  if (menu !== 'slash' || e.isComposing) return;
  const list = slashRows();
  if (e.key === 'Escape') hideMenu();
  else if (!list.length) return;
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    slashAt = (slashAt + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    slashMenu();
  } else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
    hideMenu();
    runSlash(list[slashAt]);
  } else return;
  e.preventDefault();
  e.stopPropagation();
});
