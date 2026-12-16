let locationPath = '.',
  view = '',
  returnPath = '.',
  theme = 'system';
function applyTheme() {
  document.documentElement.dataset.theme =
    theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  landscape();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
function hideMenu() {
  pop.hidden = true;
  menu = '';
}
function popup(name, anchor, body) {
  if (menu === name && !pop.hidden && popup.anchor === anchor) return hideMenu();
  popup.anchor = anchor;
  menu = name;
  pop.dataset.menu = name;
  pop.innerHTML = body;
  pop.hidden = false;
  const box = anchor.getBoundingClientRect(),
    width = pop.offsetWidth,
    height = pop.offsetHeight;
  pop.style.left = Math.min(innerWidth - width - 12, Math.max(10, box.left)) + 'px';
  pop.style.top =
    Math.max(8, box.bottom + height + 8 > innerHeight ? box.top - height - 6 : box.bottom + 5) + 'px';
}
function hideModal() {
  modal.close();
  modal.innerHTML = '';
  page = '';
}
function dialog(title, body, kind = '') {
  hideMenu();
  page = kind;
  modal.innerHTML =
    '<div class="dialoghead"><h2>' + esc(title) + '</h2>' + btn('close', 'x', 'Close') + '</div>' + body;
  if (!modal.open) modal.showModal();
  modal.querySelector('input:not([type=hidden])')?.focus();
}
function confirmAction(label, info, ok, action, value) {
  dialog(
    label,
    '<p>' +
      esc(info) +
      '</p><div class="dialogfoot">' +
      row('close', null, 'Cancel') +
      row(action, null, ok, value, 'danger') +
      '</div>',
  );
}
function shortcuts() {
  dialog(
    'Keyboard shortcuts',
    '<div class="shortcuts">' +
      Object.entries({
        'New session': '⌘ N',
        'Open project': '⌘ O',
        'Search sessions': '⌘ K',
        'Toggle sidebar': '⌘ B',
        Settings: '⌘ ,',
        'Toggle commands': '⌃ \u0060',
        'Send message': 'Return',
        'Insert line break': '⇧ Return',
        'Stop task': 'Esc',
      })
        .map(([k, v]) => '<div>' + k + '<kbd>' + v + '</kbd></div>')
        .join('') +
      '</div>',
  );
}
function results() {
  const q = $('#query').value.trim().toLowerCase();
  $('#results').innerHTML =
    projects
      .flatMap((p) =>
        p.sessions
          .filter((s) => (s.title + ' ' + p.root).toLowerCase().includes(q))
          .map((s) =>
            row('open', 'message-square', s.title, s.id, '<small>' + esc(projectName(p)) + '</small>'),
          ),
      )
      .join('') || '<p>No matching sessions</p>';
}
function usage() {
  const u = session.usage;
  const stat = (name, v) =>
    '<div><span>' + name + '</span><strong>' + v.toLocaleString() + '</strong></div>';
  dialog(
    'Session usage',
    '<div class="shortcuts">' +
      stat('Model calls', u.calls) +
      stat('Input tokens', u.input) +
      stat('Cached input', u.cached) +
      stat('Output tokens', u.output) +
      stat('Reported cost', session.demo ? 'Offline' : money(u.cost)) +
      (u.unknown ? stat('Unpriced calls', u.unknown) : '') +
      stat('Session limit', settings.budget ? money(settings.budget) : 'None') +
      '</div><div class="dialogfoot">' +
      row('settings', 'settings', 'Change settings') +
      '</div>',
  );
}
function togglePanel(next) {
  panel = next === panel ? '' : next;
  $('#panel').hidden = !panel;
  if (panel) {
    if (innerWidth < 1070) $('#shell').classList.add('collapsed');
    view = panel;
    locationPath = '.';
    loadPanel();
  }
  header();
  fit();
}
function loadPanel(next = view, path = locationPath) {
  if (!panel) return;
  view = next;
  locationPath = path;
  $('#tabs').innerHTML =
    row('files', null, 'Files', '', '', panel === 'files' ? 'on' : '') +
    row('changes', null, 'Changes', '', '', panel === 'changes' ? 'on' : '') +
    '<span class="grow"></span>' +
    btn('reload', 'refresh-cw', 'Refresh') +
    btn('closePanel', 'x', 'Close panel');
  $('#viewer').innerHTML = '<p>Loading…</p>';
  scoped(view, { path });
}
function panelEvent(m) {
  if (m.type === 'changes') {
    branch = m.branch;
    controls();
  }
  if (!panel || view !== m.type || m.path !== locationPath) return;
  const back = (target, val, title, extra = '') =>
    '<div class="subbar">' +
    btn(target, 'arrow-left', 'Back', val) +
    '<span title="' +
    esc(title) +
    '" class="cut">' +
    esc(title) +
    '</span><span class="grow"></span>' +
    extra +
    '</div>';
  let content = '';
  if (view === 'files') {
    const parent = m.path.split('/').slice(0, -1).join('/') || '.';
    content =
      (m.path === '.'
        ? '<div class="subbar cut">' + esc(projectName(session)) + '</div>'
        : back('directory', parent, m.path)) +
      '<div class="tree">' +
      (m.entries
        .map((e) =>
          row(
            e.dir ? 'directory' : 'file',
            e.dir ? 'folder' : 'file-text',
            e.name,
            e.path,
            e.dir ? icon('chevron-right', 13) : '',
          ),
        )
        .join('') || '<p>Empty folder</p>') +
      '</div>';
  } else if (view === 'changes') {
    content =
      '<div class="subbar">' +
      icon(m.git ? 'git-branch' : 'file-diff', 14) +
      esc(m.git ? m.branch : 'Session edits') +
      '<span class="grow"></span>' +
      m.entries.length +
      ' files</div><div class="tree">' +
      (m.entries
        .map((e) =>
          row(
            'diff',
            'file-diff',
            e.path,
            e.path,
            '<small class="positive">+' +
              e.added +
              '</small><small class="negative">−' +
              e.removed +
              '</small>',
          ),
        )
        .join('') || '<p>No changes to review</p>') +
      '</div>';
  } else {
    content =
      back(
        view === 'file' ? 'directory' : 'backChanges',
        returnPath,
        m.path,
        (view === 'file' && !session.demo
          ? btn('context', 'paperclip', 'Add path to message', m.path)
          : '') + btn('copyFile', 'copy', 'Copy text'),
      ) +
      (view === 'diff'
        ? diffView(m.text || 'No changes')
        : '<pre id="source">' + esc(m.text) + '</pre>');
  }
  $('#viewer').innerHTML = content;
  $('#viewer').scrollTop = 0;
  $('#viewer').raw = m.text;
}
function cmdState() {
  if (!commands.has(session.id)) commands.set(session.id, { history: '', live: '', running: false });
  return commands.get(session.id);
}
function drawCommand() {
  const cmd = cmdState();
  $('#output').textContent = cmd.history + cmd.live;
  $('#output').scrollTop = $('#output').scrollHeight;
  $('#runcommand').innerHTML = icon(cmd.running ? 'square' : 'arrow-up', 15);
  $('#runcommand').title = cmd.running ? 'Stop command' : 'Run command';
  $('#command').disabled = cmd.running;
}
function runCommand() {
  const cmd = cmdState(),
    input = $('#command');
  if (cmd.running) return scoped('stopCommand');
  if (!input.value.trim()) return;
  cmd.history += '❯ ' + input.value + '\n';
  cmd.running = true;
  scoped('command', { command: input.value });
  input.value = '';
  drawCommand();
}
function commandEvent(m) {
  const cmd = commands.get(m.id);
  if (!cmd) return;
  if (m.type === 'commandOutput') cmd.live = (cmd.live + m.text).slice(-16000);
  else {
    cmd.history = (cmd.history + m.text + '\n').slice(-60000);
    cmd.running = false;
    cmd.live = '';
    if (m.id === session?.id && panel) loadPanel();
  }
  if (m.id === session?.id) {
    drawCommand();
    if (!cmd.running && !$('#terminal').hidden) $('#command').focus();
  }
}

function showPilot(u) {
  const price = n => '$' + (n / 1000000).toFixed(4);
  const free = Math.max(0, u.limit - u.spent - u.held);
  dialog('Pilot allowance',
    '<div class="form"><small>Account ' + esc(u.id.slice(0, 10)) + ' · ' +
    (u.paused ? 'Paused' : 'Ends ' + esc(new Date(u.end).toLocaleDateString())) +
    '</small><h2>' + price(free) + ' available of ' + price(u.limit) + '</h2>' +
    '<progress max="' + (u.limit || 1) + '" value="' + (u.spent + u.held) + '"></progress>' +
    '<small>' + price(u.spent) + ' used · ' + price(u.held) + ' reserved</small>' +
    '<p>Each call reserves an estimate until its receipt arrives. The shared pilot budget also applies.</p>' +
    '<strong>How did your last task go?</strong><small>Optional. Only your rating is sent.</small>' +
    '<div class="dialogfoot">' + ['Helpful','Partial','Missed'].map(r => row('pilotFeedback', null, r, r.toLowerCase())).join('') +
    '</div></div><div class="dialogfoot">' + row('pilotDownload', 'folder-open', 'Download updates') +
    '<span class="grow"></span>' + row('pilotUsage', 'refresh-cw', 'Refresh') + '</div>', 'pilot');
}
