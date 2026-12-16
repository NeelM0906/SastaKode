'use strict';
let catalog = {},
  bounds = { chars: 360000, turns: 12 },
  route = endpoint,
  effort = 'auto',
  permission = 'ask';
const providers = {
  pilot: ['Sastakode Pilot', pilot],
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
  return id === 'other'
    ? ($('#base')?.value.trim().replace(/\/+$/, '') ?? settings.customBase)
    : providers[id][1];
}
function options(items, v) {
  return Object.entries(items)
    .map(
      ([k, t]) =>
        '<option value="' + esc(k) + '" ' + (v === k ? 'selected' : '') + '>' + esc(t) + '</option>',
    )
    .join('');
}
function providerLine(id) {
  const [label, base] = providers[id],
    other = id === 'other',
    stored = saved(other ? settings.customBase : base);
  return (
    '<div class="providerline" data-host="' +
    id +
    '">' +
    '<label><input type="radio" name="provider" value="' +
    id +
    '" ' +
    (providerId(settings.base) === id ? 'checked' : '') +
    '>' +
    label +
    '</label>' +
    (other
      ? '<input id="base" aria-label="Custom base URL" placeholder="https://…/v1" spellcheck="false" value="' +
        esc(settings.customBase) +
        '">'
      : '') +
    '<input type="password" spellcheck="false" autocomplete="off" class="keyField" id="key-' +
    id +
    '" aria-label="' +
    label +
    (id === 'pilot' ? ' invite code' : ' API key') + '" placeholder="' +
    (id === 'pilot' ? (stored ? 'Activated · replace invite' : 'Paste invitation code') : stored ? 'Saved in Keychain · replace' : other ? 'Optional for localhost' : 'Enter API key') +
    '">' +
    (stored
      ? btn('removeKey', 'trash-2', 'Remove saved ' + label + ' key', id)
      : '<span class="keyBlank"></span>') +
    '</div>'
  );
}
function showSettings() {
  dialog(
    'Settings',
    '<div id="accounts"><div class="prefhead"><strong>Providers</strong><small>Choose the default with the radio button</small></div>' +
      Object.keys(providers).map(providerLine).join('') +
      '<small>Keys stay in macOS Keychain. Leave saved fields blank to keep them.</small></div>' +
      '<div class="form"><div class="pair"><label>Default model<select id="defaultModel"></select></label>' +
      '<label>Agent permissions<select id="defaultPermission">' +
      options({ ask: 'Ask first', read: 'Read only', edits: 'Auto edits' }, settings.permission) +
      '</select></label></div>' +
      '<label id="customName">Model ID<input id="custom" spellcheck="false" value="' +
      esc(Object.hasOwn(models, settings.model) ? '' : settings.model) +
      '" placeholder="Provider model ID"></label>' +
      '<div class="pair"><label>Session limit (USD)<input type="number" id="budget" min="0" step="0.01" placeholder="No limit" value="' +
      (settings.budget || '') +
      '"></label>' +
      '<label>Appearance<select id="theme">' +
      options({ system: 'System', light: 'Light', dark: 'Dark' }, theme) +
      '</select></label></div>' +
      '<small>Budgets use reported cost between calls. A single request can exceed the limit.</small>' +
      '<p class="warning">The selected provider receives project instructions, prompts, file reads and tool results. Switching providers or models starts fresh model context.</p></div>' +
      '<p id="formError"></p><div class="dialogfoot">' +
      row('shortcuts', 'keyboard', 'Shortcuts') +
      '<span class="grow"></span>' +
      row('close', null, 'Cancel') +
      '<button class="primary" id="saveSettings" data-act="save">Save settings</button></div>',
    'settings',
  );
  defaultChoices(settings.model);
}
function defaultChoices(current) {
  const host = $('input[name=provider]:checked').value;
  const presets = host === 'deep' ? { flash: models.flash } : models;
  const entries = (catalog[providerBase(host)] || [])
    .filter((m) => !m.alias)
    .sort((a, b) => a.name.localeCompare(b.name));
  const choices = Object.fromEntries(entries.map((m) => [m.id, m.name]));
  const key = Object.hasOwn(presets, current) || Object.hasOwn(choices, current) ? current : 'custom';
  $('#defaultModel').innerHTML =
    options(host === 'pilot' ? presets : { ...presets, custom: 'Custom model ID' }, key) +
    (entries.length ? '<optgroup label="More models">' + options(choices, key) + '</optgroup>' : '');
  $('#customName').hidden = host === 'pilot' || key !== 'custom';
}
function removeKey(id) {
  const input = $('#key-' + id);
  input.disabled = !input.disabled;
  input.value = '';
  input.placeholder = input.disabled ? 'Remove on save' : 'Saved in Keychain · replace';
  const b = input.nextElementSibling;
  b.innerHTML = icon(input.disabled ? 'undo-2' : 'trash-2');
  b.title = input.disabled ? 'Undo removal' : 'Remove saved key';
  b.setAttribute('aria-label', b.title);
  b.classList.toggle('negative', input.disabled);
}
function saveSettings() {
  const customBase = providerBase('other'),
    base = providerBase($('input[name=provider]:checked').value);
  const choice = $('#defaultModel').value,
    model = choice === 'custom' ? $('#custom').value.trim() : choice;
  const err = (message) => ($('#formError').textContent = message);
  if (!base || $('#budget').validity.badInput || Number($('#budget').value) < 0)
    return err('Check the endpoint URL and session limit.');
  if (base === vercel && choice === 'custom' && !/^[^/\s]+\/[^/\s]+/.test(model))
    return err('Enter a Vercel AI Gateway ID in provider/model format.');
  if (!model) return err('Enter the model ID.');
  const keyChanges = [];
  for (const id of Object.keys(providers)) {
    const input = $('#key-' + id);
    if (!input.disabled && !input.value.trim()) continue;
    const target = providerBase(id);
    if (!target) return err('Enter a URL for the custom key.');
    keyChanges.push({ base: target, key: input.disabled ? '' : input.value.trim() });
  }
  $('#saveSettings').disabled = true;
  priorDefaults = settings;
  post('settings', {
    base,
    model,
    customBase,
    keyChanges,
    permission: $('#defaultPermission').value,
    theme: $('#theme').value,
    budget: Number($('#budget').value),
  });
}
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
let browsing, priorDefaults, practiceChoice;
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
            { pilot: 'Pilot', router: 'OpenRouter', vercel: 'Vercel', deep: 'DeepSeek', other: 'Custom' }[k],
            k,
          ),
        )
        .join('') +
      '</div>' +
      '<div id="modelList"></div>' +
      row('settings', 'settings', 'Manage providers') +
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
    if (id && !entries.some((m) => m.id === id || m.alias === id)) entries.unshift({ id, name: id });
  }
  const rank = (m) => (m.alias ? Object.keys(models).indexOf(m.alias) : 10);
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
    (!available(browsing) ? (browsing === pilot ? '<small class="hint">Activate your invitation in Settings.</small>' : '<small class="hint">Add a key in Settings before sending.</small>') : '') +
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
function permissionsMenu(anchor) {
  popup(
    'permissions',
    anchor,
    '<small>Agent permissions</small>' +
      Object.entries(policies)
        .filter(([k]) => k !== 'full' || session)
        .map(
          ([k, [label, text]]) =>
            row('policy', null, label, k, permission === k ? icon('check') : '') +
            '<small>' +
            text +
            '</small>',
        )
        .join('') +
      '<hr><small>Plan mode always stays read only.</small>',
  );
}
function setPermission(value) {
  permission = value;
  controls();
  promptEl.focus();
}
function contextDetails() {
  const usage = session?.usage,
    ctx = usage?.context;
  const limit = infoFor(route, model)?.limit;
  const changed = session && (session.base !== route || session.model !== model);
  const tokens = changed || !usage?.calls ? 0 : ctx?.tokens;
  const fraction = limit && tokens != null ? Math.min(1, tokens / limit) : null;
  const label =
    tokens == null
      ? 'No token count reported'
      : tokens.toLocaleString() + ' tokens' + (limit ? ' of ' + limit.toLocaleString() : '');
  return {
    label,
    used: tokens,
    limit,
    fraction,
    chars: changed ? 0 : ctx?.chars,
    turns: changed ? 0 : ctx?.turns,
    changed,
  };
}
function drawChoices() {
  // A restored session can arrive before the model metadata on startup.
  if (catalog[endpoint] && effort !== 'auto' && !availableEfforts().includes(effort)) effort = 'auto';
  const think = $('#effort'),
    access = $('#permissions'),
    ring = $('#context');
  think.disabled = !!session?.busy || !availableEfforts().length;
  think.title = availableEfforts().length
    ? 'Thinking effort · ' + levels[effort]
    : 'No adjustable thinking level published for this model';
  think.setAttribute('aria-label', think.title);
  think.innerHTML =
    icon('brain-circuit', 15) + '<span>' + levels[effort] + '</span>' + icon('chevron-down', 12);
  access.disabled = !!session?.busy || mode === 'plan';
  const label = mode === 'plan' ? 'Read only' : policies[permission][0];
  access.innerHTML = icon('shield-check', 15) + '<span>' + label + '</span>' + icon('chevron-down', 12);
  access.classList.toggle('negative', permission === 'full' && mode !== 'plan');
  access.title = 'Permissions · ' + label;
  access.setAttribute('aria-label', access.title);
  const { label: desc, fraction } = contextDetails();
  ring.title = 'Context · ' + desc;
  ring.setAttribute('aria-label', ring.title);
  const fill = fraction === null ? 0 : fraction ? Math.max(3, fraction * 100) : 0;
  ring.innerHTML =
    '<svg width="17" height="17" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5" stroke="currentColor" opacity=".27" stroke-width="2.6" fill="none"/><circle cx="10" cy="10" r="7.5" pathLength="100" stroke-dasharray="' +
    fill +
    ' 100" stroke="currentColor" stroke-width="2.6" fill="none" transform="rotate(-90 10 10)"/></svg>';
  ring.classList.toggle('negative', fraction >= 0.85);
}
function showContext(anchor) {
  const { label, limit, fraction, chars, turns, changed } = contextDetails();
  const percent =
    fraction == null ? '' : fraction > 0 && fraction < 0.01 ? '<1%' : Math.round(fraction * 100) + '%';
  popup(
    'context',
    anchor,
    '<div class="ctx"><strong>Session context</strong><b>' +
      esc(percent) +
      '</b><p>' +
      esc(label) +
      '</p><small>' +
      (changed
        ? 'New context on your next message.'
        : !session?.usage?.calls
          ? 'Your first request starts a new context.'
          : 'Latest request and reply. Cached tokens count once.') +
      (!limit ? ' Model window unknown.' : '') +
      '</small><hr><strong>Agent history</strong><p>' +
      (chars || 0).toLocaleString() +
      ' / ' +
      (session?.usage?.context?.charLimit ?? bounds.chars).toLocaleString() +
      ' characters</p><small>' +
      (turns ? Math.max(0, turns - 1) + ' prior turns used. ' : '') +
      'Keeps up to ' +
      bounds.turns +
      ' prior turns. Long history is shortened to fit.</small></div>',
  );
}
