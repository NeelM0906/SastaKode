'use strict';
let catalog = [],
  effort = 'auto',
  permission = 'ask';
const levels = {
  auto: 'Auto',
  none: 'Off',
  on: 'On',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};
const policies = {
  ask: ['Ask first', 'Review each file change and shell command.'],
  read: ['Read only', 'Inspect the project. Block agent edits and commands.'],
  edits: ['Auto edits', 'Apply file edits automatically. Ask before commands.'],
  full: ['Full access', 'Allow edits and shell commands without prompts.'],
};
function options(items, v) {
  return Object.entries(items)
    .map(
      ([k, t]) =>
        '<option value="' + esc(k) + '" ' + (v === k ? 'selected' : '') + '>' + esc(t) + '</option>',
    )
    .join('');
}
function infoFor(id) {
  return catalog.find((m) => m.id === id);
}
// Fall back when the account cannot use the saved model.
function usable(id) {
  const open = catalog.filter((m) => m.available).map((m) => m.id);
  if (!open.length || open.includes(id)) return id;
  return open.includes(settings.model) ? settings.model : open[0];
}
function availableEfforts() {
  return infoFor(model)?.efforts ?? [];
}
function capacity(n) {
  return !n ? '' : n >= 1000000 ? Math.round(n / 10000) / 100 + 'M' : Math.round(n / 1000) + 'k';
}
let priorDefaults;
function chooseModel(anchor) {
  popup(
    'model',
    anchor,
    '<div class="finder"><div class="filter">' +
      icon('search') +
      '<input id="filterModel" aria-label="Search models" spellcheck="false" placeholder="Search models…"></div>' +
      '<div id="modelList"></div>' +
      '</div>',
  );
  if (pop.hidden) return;
  modelResults();
  $('#filterModel').focus();
}
function modelResults() {
  const query = $('#filterModel').value.trim().toLowerCase();
  const entries = catalog.filter(
    (m) => m.available && query.split(/\s+/).every((term) => m.name.toLowerCase().includes(term)),
  );
  const list = $('#modelList');
  list.innerHTML =
    (settings.connected ? '' : '<small class="hint">Activate your invitation in Settings.</small>') +
    (entries
      .map((m) => {
        const selected = model === m.id;
        return (
          '<button data-act="setModel" data-value="' +
          esc(m.id) +
          '" class="' +
          (selected ? 'picked' : '') +
          '">' +
          '<span class="slot">' +
          (selected ? icon('check', 15) : '') +
          '</span><span class="cut"><span class="modelLabel">' +
          esc(m.name) +
          '</span></span><small>' +
          capacity(m.limit) +
          '</small></button>'
        );
      })
      .join('') || '<p>No matching models</p>');
  list.scrollTop = 0;
}
function effortMenu(anchor) {
  popup(
    'effort',
    anchor,
    '<small>Thinking effort</small>' +
      ['auto', ...availableEfforts()]
        .map((k) => row('think', null, levels[k], k, k === effort ? icon('check') : ''))
        .join('') +
      '<hr><small>Auto uses the model’s default.</small>',
  );
}
const policyLabel = () => (mode === 'plan' ? 'Read only' : policies[permission][0]);
function policyRows() {
  const plan = mode === 'plan',
    current = plan ? 'read' : permission;
  return (
    Object.entries(policies)
      .filter(([k]) => k !== 'full' || session)
      .map(
        ([k, [label, text]]) =>
          '<button data-act="policy" data-value="' +
          k +
          '"' +
          (plan ? ' disabled' : '') +
          '><span>' +
          label +
          '<small>' +
          text +
          '</small></span>' +
          (k === current ? icon('check') : '') +
          '</button>',
      )
      .join('') + (plan ? '<small>Plan mode always stays read only.</small>' : '')
  );
}
function setPermission(value) {
  permission = value;
  controls();
  promptEl.focus();
}
function drawChoices() {
  // A restored session can arrive before the model metadata on startup.
  if (catalog.length && effort !== 'auto' && !availableEfforts().includes(effort)) effort = 'auto';
  const think = $('#effort'),
    access = $('#permissions');
  think.disabled = !!session?.busy || !availableEfforts().length;
  think.title = availableEfforts().length
    ? 'Thinking effort · ' + levels[effort]
    : 'This model has no adjustable thinking level';
  think.setAttribute('aria-label', think.title);
  think.innerHTML =
    icon('brain-circuit', 15) + '<span>' + levels[effort] + '</span>' + icon('chevron-down', 12);
  // Permissions live in the + menu. Full access stays visible as a warning.
  access.hidden = permission !== 'full' || mode === 'plan';
  access.disabled = !!session?.busy;
  access.innerHTML = icon('shield-check', 15) + '<span>Full access</span>' + icon('chevron-down', 12);
  access.title = 'Permissions · Full access';
  access.setAttribute('aria-label', access.title);
}
