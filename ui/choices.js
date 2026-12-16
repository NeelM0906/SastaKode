'use strict';
let catalog = {},
  route = endpoint,
  effort = 'auto',
  permission = 'ask';
const providers = {
  pilot: ['Sastakode Pilot', pilot],
  personal: ['Personal Free', personal],
  router: ['OpenRouter', endpoint],
  vercel: ['Vercel AI Gateway', vercel],
  deep: ['DeepSeek API', deepseek],
  other: ['Custom endpoint', ''],
};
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
const providerId = (base) => Object.keys(providers).find((k) => providers[k][1] === base) || 'other';
const hostName = (base) => providers[providerId(base)][0];
const saved = (base) => settings.saved?.includes(base) || (base === settings.base && settings.hasKey);
const available = (base) => !!base && (saved(base) || isLocal(base));
function providerBase(id) {
  return id === 'other' ? settings.customBase : providers[id][1];
}
function options(items, v) {
  return Object.entries(items)
    .map(
      ([k, t]) =>
        '<option value="' + esc(k) + '" ' + (v === k ? 'selected' : '') + '>' + esc(t) + '</option>',
    )
    .join('');
}
let freePending=false;
function infoFor(base, key) {
  return catalog[base]?.find((m) => m.alias === key || m.id === key);
}
function availableEfforts() {
  return infoFor(route, model)?.efforts ?? ['none', 'low', 'medium', 'high'];
}
function capacity(n) {
  return !n ? '' : n >= 1000000 ? Math.round(n / 10000) / 100 + 'M' : Math.round(n / 1000) + 'k';
}
function detailLabel(m) {
  return m.alias ? modelName(m.alias) : m.name;
}
let browsing, priorDefaults;
function chooseModel(anchor) {
  browsing = route;
  popup(
    'model',
    anchor,
    '<div class="finder"><div class="filter">' +
      icon('search') +
      '<input id="filterModel" aria-label="Search models" spellcheck="false" placeholder="Search models or IDs…"></div>' +
      '<div class="routes">' +
      Object.keys(providers)
        .filter((k) => providerBase(k))
        .map((k) =>
          row(
            'browse',
            null,
            { pilot: 'Pilot', personal: 'Free', router: 'OpenRouter', vercel: 'Vercel', deep: 'DeepSeek', other: 'Custom' }[k],
            k,
          ),
        )
        .join('') +
      '</div>' +
      '<div id="modelList"></div>' +
      row('provider', 'settings', 'Manage providers') +
      '</div>',
  );
  if (pop.hidden) return;
  modelResults();
  $('#filterModel').focus();
}
function modelResults() {
  const query = $('#filterModel').value.trim().toLowerCase();
  const host = providerId(browsing);
  $$('.routes button').forEach((el) => {
    el.classList.toggle('on', el.dataset.value === host);
    el.setAttribute('aria-pressed', el.dataset.value === host);
  });
  let entries = [
    ...(catalog[browsing] ||
      Object.entries(models).map(([alias, name]) => ({ name, id: alias, alias }))),
  ];
  for (const id of [
    settings.base === browsing ? settings.model : null,
    route === browsing ? model : null,
  ]) {
    if (browsing!==pilot && browsing!==personal && id && !entries.some((m) => m.id === id || m.alias === id)) entries.unshift({ id, name: id });
  }
  const rank = (m) => (browsing===pilot&&m.id.endsWith(':free')?-1:m.alias ? Object.keys(models).indexOf(m.alias) : 10);
  entries = entries
    .filter((m) =>
      query
        .split(/\s+/)
        .every((term) =>
          (m.id + ' ' + detailLabel(m) + ' ' + (m.alias || '')).toLowerCase().includes(term),
        ),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(b.id === model) - Number(a.id === model) ||
        a.name.localeCompare(b.name),
    );
  const list = $('#modelList');
  list.innerHTML =
    (browsing===personal ? '<small class="hint">'+(saved(personal)?'Personal OpenRouter quota · Free only':'Sign in with OpenRouter in Settings.')+'</small>' : browsing===pilot&&saved(pilot)?'<small class="hint">Free models use the shared pool. Only enabled models are shown.</small>' : !available(browsing) ? (browsing === pilot ? '<small class="hint">Activate your invitation in Settings.</small>' : '<small class="hint">Add a key in Settings before sending.</small>') : '') +
    (entries
      .map((m) => {
        const selected = browsing === route && (model === m.id || model === m.alias);
        return (
          '<button data-act="setModel" data-value="' +
          esc(m.alias || m.id) +
          '" title="' +
          esc(m.id) +
          '" class="' +
          (selected ? 'picked' : '') +
          '">' +
          '<span class="slot">' +
          (selected ? icon('check', 15) : '') +
          '</span><span class="cut"><span class="modelLabel">' +
          esc(detailLabel(m)) +
          '</span><small class="cut">' +
          esc(m.id) +
          '</small></span><small>' +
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
      '<hr><small>Auto uses the provider default.</small>',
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
  if (catalog[endpoint] && effort !== 'auto' && !availableEfforts().includes(effort)) effort = 'auto';
  const think = $('#effort'),
    access = $('#permissions');
  think.disabled = !!session?.busy || !availableEfforts().length;
  think.title = availableEfforts().length
    ? 'Thinking effort · ' + levels[effort]
    : 'No adjustable thinking level published for this model';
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
