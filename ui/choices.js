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
let freePending=false;
function freeButton(){
  if(freePending)return '<button data-act="cancelFree">Waiting for browser · Cancel</button>';
  if(saved(personal))return '<span>Linked in Keychain</span><button data-act="unlinkFree">Disconnect</button>';
  return '<button data-act="linkFree">Sign in with OpenRouter ↗</button>';
}
function providerLine(id) {
  if(id==='personal')return '<div class="providerline" data-host="personal"><label><input type="radio" name="provider" value="personal" '+(settings.base===personal?'checked':'')+'>Personal Free</label><div id="personalAccount">'+freeButton()+'</div></div>';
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
      '<small>Shared Free uses the pilot invite. Personal Free uses your own OpenRouter quota. Neither falls back to paid models. Keys stay in Keychain.</small></div>' +
      '<div class="form"><div class="pair"><label>Default model<select id="defaultModel"></select></label>' +
      '<label>Agent permissions<select id="defaultPermission">' +
      options({ ask: 'Ask first', read: 'Read only', edits: 'Auto edits' }, settings.permission) +
      '</select></label></div>' +
      '<label id="customName">Model ID<input id="custom" spellcheck="false" value="' +
      esc(Object.hasOwn(models, settings.model) ? '' : settings.model) +
      '" placeholder="Provider model ID"></label>' +
      '<label>Appearance<select id="theme">' +
      options({ system: 'System', light: 'Light', dark: 'Dark' }, theme) +
      '</select></label>' +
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
  if(host==='personal'||host==='pilot'){
    const choices=(catalog[providerBase(host)]||[]).map(m=>[m.alias||m.id,m.alias?models[m.alias]:m.name]);
    $('#defaultModel').innerHTML=options(Object.fromEntries(choices),current);
    $('#customName').hidden=true;
    return;
  }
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
  if (!base) return err('Check the endpoint URL.');
  if (base === vercel && choice === 'custom' && !/^[^/\s]+\/[^/\s]+/.test(model))
    return err('Enter a Vercel AI Gateway ID in provider/model format.');
  if (!model) return err('Enter the model ID.');
  const keyChanges = [];
  if(freePending)return err('Finish or cancel OpenRouter sign-in first.');
  if(base===personal&&!saved(personal))return err('Sign in with OpenRouter first.');
  for (const id of Object.keys(providers)) {
    if(id==='personal')continue;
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
            { pilot: 'Pilot', personal: 'Free', router: 'OpenRouter', vercel: 'Vercel', deep: 'DeepSeek', other: 'Custom' }[k],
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
  access.disabled = !!session?.busy || mode === 'plan';
  const label = mode === 'plan' ? 'Read only' : policies[permission][0];
  access.innerHTML = icon('shield-check', 15) + '<span>' + label + '</span>' + icon('chevron-down', 12);
  access.classList.toggle('negative', permission === 'full' && mode !== 'plan');
  access.title = 'Permissions · ' + label;
  access.setAttribute('aria-label', access.title);
}
