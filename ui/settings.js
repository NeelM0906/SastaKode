'use strict';
// Edits stay in `pref` until Save. Switching tabs never loses them.
let pref, prefTab, openProvider, pilotInfo, rated;
const about = {
  pilot: 'Uses your invitation code. Shared free models never fall back to paid.',
  personal: 'Your own OpenRouter free quota. Never falls back to paid models.',
  router: 'Your API key, with access to the full model list.',
  vercel: 'Your AI Gateway API key.',
  deep: 'Connects to DeepSeek directly with your API key.',
  other: 'Your own endpoint URL, including localhost.',
};
const keys = {
  'New session': '⌘ N',
  'Open project': '⌘ O',
  'Search sessions': '⌘ K',
  'Toggle sidebar': '⌘ B',
  Settings: '⌘ ,',
  'Toggle commands': '⌃ `',
  'Add files or photos': '⌘ U',
  'Send message': 'Return',
  'Insert line break': '⇧ Return',
  'Stop task': 'Esc',
};
const freeOnly = (id) => id === 'pilot' || id === 'personal';
const prefBase = (id) => (id === 'other' ? pref.customBase.replace(/\/+$/, '') : providers[id][1]);
const linked = (id) => !pref.removed[id] && (!!pref.keys[id] || available(prefBase(id)));

function showSettings(tab = 'general') {
  pref = {
    customBase: settings.customBase || '',
    custom: '',
    permission: settings.permission || 'ask',
    theme,
    keys: {},
    removed: {},
  };
  chooseDefault(providerId(settings.base), settings.model);
  pref.start = JSON.stringify(changesToSave());
  prefTab = tab;
  openProvider = rated = '';
  pilotInfo = null;
  dialog(
    'Settings',
    '<div class="prefs"><nav aria-label="Settings sections"></nav><section><div class="scroll"></div>' +
      '<div class="dialogfoot"><span id="formError" role="alert"></span><small id="unsaved">Unsaved changes</small><span class="grow"></span>' +
      row('close', null, 'Cancel') +
      '<button class="primary" id="saveSettings" data-act="save">Save</button></div></section></div>',
    'settings',
  );
  drawPrefs();
  if (tab === 'pilot') post('pilotStatus');
}
function modelGroups(id) {
  const list = catalog[prefBase(id)] || [];
  if (freeOnly(id))
    return {
      Recommended: Object.fromEntries(
        list.map((m) => [m.alias || m.id, m.alias ? models[m.alias] : m.name]),
      ),
    };
  return {
    Recommended: id === 'deep' ? { flash: models.flash } : models,
    'More models': Object.fromEntries(
      list
        .filter((m) => !m.alias)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((m) => [m.id, m.name]),
    ),
    Other: { custom: 'Custom model ID' },
  };
}
function chooseDefault(id, model) {
  pref.provider = id;
  const known = Object.assign({}, ...Object.values(modelGroups(id)));
  if (Object.hasOwn(known, model)) pref.model = model;
  else if (freeOnly(id)) pref.model = Object.keys(known)[0] ?? model;
  else {
    pref.model = 'custom';
    pref.custom = model;
  }
}
const chosenModel = () => (pref.model === 'custom' ? pref.custom : pref.model);
function changesToSave() {
  return {
    base: prefBase(pref.provider),
    model: chosenModel(),
    customBase: prefBase('other'),
    permission: pref.permission,
    theme: pref.theme,
    keyChanges: Object.keys(providers)
      .filter((id) => pref.removed[id] || pref.keys[id])
      .map((id) => ({ base: prefBase(id), key: pref.removed[id] ? '' : pref.keys[id] })),
  };
}
const line = (title, note, control) =>
  '<div class="setting"><div><strong>' +
  title +
  '</strong><small>' +
  note +
  '</small></div>' +
  control +
  '</div>';
const segment = (name, label, items, value) =>
  '<div class="segment" role="radiogroup" aria-label="' +
  label +
  '">' +
  Object.entries(items)
    .map(
      ([k, t]) =>
        '<label><input type="radio" name="' +
        name +
        '" value="' +
        k +
        '" ' +
        (k === value ? 'checked' : '') +
        '><span>' +
        t +
        '</span></label>',
    )
    .join('') +
  '</div>';
const group = (title, body) => '<h3>' + title + '</h3><div class="group">' + body + '</div>';

function generalPrefs() {
  const { provider, model, custom, permission: access } = pref;
  return (
    group(
      'New sessions',
      line(
        'Provider',
        linked(provider)
          ? 'Used when you start a session'
          : '<span class="negative">Not connected.</span> Add it under Providers.',
        '<select data-field="provider" aria-label="Provider">' +
          options(Object.fromEntries(Object.entries(providers).map(([k, v]) => [k, v[0]])), provider) +
          '</select>',
      ) +
        line(
          'Model',
          'Changing provider or model starts fresh context',
          '<select data-field="model" aria-label="Model">' +
            Object.entries(modelGroups(provider))
              .filter(([, items]) => Object.keys(items).length)
              .map(([label, items]) => '<optgroup label="' + label + '">' + options(items, model) + '</optgroup>')
              .join('') +
            '</select>',
        ) +
        (model === 'custom'
          ? line(
              'Model ID',
              'As your provider lists it',
              '<input data-field="custom" aria-label="Model ID" spellcheck="false" placeholder="provider/model" value="' +
                esc(custom) +
                '">',
            )
          : '') +
        line(
          'Test model',
          '<span id="testNote"></span>',
          '<button class="outline" id="testModel" data-act="practice">Run test</button>',
        ) +
        line(
          'Permissions',
          policies[access][1],
          segment('permission', 'Permissions', { read: 'Read only', ask: 'Ask first', edits: 'Auto edits' }, access),
        ),
    ) +
    group(
      'Appearance',
      line(
        'Theme',
        'System follows your Mac',
        segment('theme', 'Theme', { system: 'System', light: 'Light', dark: 'Dark' }, pref.theme),
      ),
    )
  );
}
function personalDetail() {
  if (freePending) return row('cancelFree', null, 'Waiting for browser · Cancel', '', '', 'outline');
  if (saved(personal)) return row('unlinkFree', null, 'Disconnect', '', '', 'outline negative');
  return row('linkFree', null, 'Sign in with OpenRouter ↗', '', '', 'outline');
}
function providerDetail(id) {
  if (id === 'personal') return personalDetail();
  const stored = saved(prefBase(id)),
    removed = !!pref.removed[id];
  const hint = removed
    ? 'Will be removed when you save'
    : stored
      ? id === 'pilot'
        ? 'Activated. Paste a new invite to replace.'
        : 'Saved in Keychain. Paste to replace.'
      : { pilot: 'Paste invitation code', other: 'Optional for localhost' }[id] || 'Paste API key';
  return (
    (id === 'other'
      ? '<label>Base URL<input data-field="customBase" placeholder="https://…/v1" spellcheck="false" value="' +
        esc(pref.customBase) +
        '"></label>'
      : '') +
    '<label>' +
    (id === 'pilot' ? 'Invitation code' : 'API key') +
    '<input type="password" autocomplete="off" spellcheck="false" data-key="' +
    id +
    '" value="' +
    esc(pref.keys[id]) +
    '" placeholder="' +
    hint +
    '"' +
    (removed ? ' disabled' : '') +
    '></label>' +
    (stored
      ? row('removeKey', removed ? 'undo-2' : 'trash-2', removed ? 'Keep key' : 'Remove key', id, '', removed ? 'outline' : 'outline negative')
      : '')
  );
}
function providerRow(id) {
  const open = openProvider === id;
  const note = pref.removed[id]
    ? 'This key will be removed when you save.'
    : pref.keys[id]
      ? 'Save to connect with the new key.'
      : about[id];
  return (
    '<div class="provider" data-host="' +
    id +
    '">' +
    line(
      providers[id][0] + (pref.provider === id ? ' <em>Default</em>' : ''),
      note,
      '<button class="outline" data-act="openProvider" data-value="' +
        id +
        '" aria-expanded="' +
        open +
        '">' +
        (open ? 'Done' : available(prefBase(id)) ? 'Manage' : 'Connect') +
        '</button>',
    ) +
    (open ? '<div class="detail">' + providerDetail(id) + '</div>' : '') +
    '</div>'
  );
}
function providerPrefs() {
  const ids = Object.keys(providers),
    on = ids.filter((id) => available(prefBase(id))),
    off = ids.filter((id) => !on.includes(id));
  return (
    (on.length ? group('Connected', on.map(providerRow).join('')) : '') +
    (off.length ? group('Available', off.map(providerRow).join('')) : '') +
    '<p class="footnote">Keys stay in Keychain. The provider you use receives project instructions, prompts, attachments, file reads and tool results.</p>'
  );
}
function pilotPrefs() {
  const u = pilotInfo;
  const status = u
    ? u.paused
      ? 'Paused'
      : 'Active until ' + esc(new Date(u.end).toLocaleDateString())
    : u === null
      ? 'Checking…'
      : 'Unavailable';
  return (
    group(
      'Account',
      line('Status', u ? 'Account ' + esc(u.id.slice(0, 10)) : 'Pilot account', '<span>' + status + '</span>') +
        line(
          'App updates',
          'Get the latest pilot build',
          '<button class="outline" data-act="pilotDownload">Download</button>',
        ),
    ) +
    group(
      'Feedback',
      line(
        'How did your last task go?',
        rated ? 'Thanks, your rating was sent.' : 'Optional. Only your rating is sent.',
        '<div class="rate">' +
          ['Helpful', 'Partial', 'Missed']
            .map((r) => {
              const value = r.toLowerCase();
              return (
                '<button class="outline' +
                (rated === value ? ' on' : '') +
                '" data-act="pilotFeedback" data-value="' +
                value +
                '"' +
                (rated ? ' disabled' : '') +
                '>' +
                r +
                '</button>'
              );
            })
            .join('') +
          '</div>',
      ),
    )
  );
}
const shortcutPrefs = () =>
  '<div class="group shortcuts">' +
  Object.entries(keys)
    .map(([k, v]) => '<div>' + k + '<kbd>' + v + '</kbd></div>')
    .join('') +
  '</div>';

function drawPrefs() {
  const tabs = {
    general: ['settings', 'General', generalPrefs],
    providers: ['plug', 'Providers', providerPrefs],
    ...(saved(pilot) ? { pilot: ['message-square', 'Pilot', pilotPrefs] } : {}),
    shortcuts: ['keyboard', 'Shortcuts', shortcutPrefs],
  };
  if (!tabs[prefTab]) prefTab = 'general';
  $('.prefs nav').innerHTML = Object.entries(tabs)
    .map(([k, [glyph, label]]) => row('prefTab', glyph, label, k, '', k === prefTab ? 'on' : ''))
    .join('');
  const body = $('.prefs .scroll'),
    top = body.scrollTop;
  body.innerHTML = tabs[prefTab][2]();
  body.scrollTop = top;
  updateSave();
}
function updateSave() {
  const changed = JSON.stringify(changesToSave()) !== pref.start;
  $('#saveSettings').disabled = !changed;
  $('#unsaved').hidden = !changed;
  if (!$('#testModel')) return;
  const ready = available(settings.base);
  $('#testModel').disabled = changed || !ready;
  $('#testNote').textContent = changed
    ? 'Save your changes to test them'
    : ready
      ? 'Try a small sample task with this model'
      : 'Connect the provider first';
}
function prefError(message) {
  $('#formError').textContent = message;
  updateSave();
}
function saveSettings() {
  const change = changesToSave();
  if (!change.base) return prefError('Add the endpoint URL under Providers.');
  if (change.base === vercel && pref.model === 'custom' && !/^[^/\s]+\/[^/\s]+/.test(change.model))
    return prefError('Enter a Vercel AI Gateway ID in provider/model format.');
  if (!change.model) return prefError('Enter the model ID.');
  if (freePending) return prefError('Finish or cancel OpenRouter sign-in first.');
  if (change.base === personal && !saved(personal)) return prefError('Sign in with OpenRouter first.');
  if (change.keyChanges.some((c) => !c.base)) return prefError('Enter a URL for the custom key.');
  $('#saveSettings').disabled = true;
  priorDefaults = settings;
  post('settings', change);
}
function prefAction(act, value) {
  $('#formError').textContent = '';
  if (act === 'prefTab') {
    prefTab = value;
    if (value === 'pilot') post('pilotStatus');
  }
  if (act === 'openProvider') openProvider = openProvider === value ? '' : value;
  if (act === 'removeKey') {
    pref.removed[value] = !pref.removed[value];
    pref.keys[value] = '';
  }
  drawPrefs();
  if (act === 'openProvider')
    (openProvider
      ? $('.detail input:not(:disabled), .detail button')
      : $('[data-host="' + value + '"] button')
    )?.focus();
  else $(act === 'prefTab' ? '.prefs nav .on' : '.detail [data-act=removeKey]')?.focus();
}
modal.addEventListener('input', (e) => {
  if (page !== 'settings') return;
  const { field, key } = e.target.dataset,
    value = e.target.value.trim();
  if (key) pref.keys[key] = value;
  else if (field === 'custom') pref.custom = value;
  else if (field === 'customBase') {
    // A key belongs to one endpoint. Never carry it to another address.
    pref.customBase = value;
    pref.keys.other = '';
    pref.removed.other = false;
    const input = $('[data-key=other]'),
      stored = saved(prefBase('other'));
    input.value = '';
    input.disabled = false;
    input.placeholder = stored ? 'Saved in Keychain. Paste to replace.' : 'Optional for localhost';
    const remove = $('[data-host=other] [data-act=removeKey]');
    if (remove) remove.hidden = !stored;
  } else return;
  $('#formError').textContent = '';
  updateSave();
});
modal.addEventListener('change', (e) => {
  if (page !== 'settings') return;
  const { name, value } = e.target,
    { field } = e.target.dataset;
  if (field === 'provider') chooseDefault(value, prefBase(value) === settings.base ? settings.model : 'flash');
  else if (field === 'model') pref.model = value;
  else if (name === 'theme' || name === 'permission') pref[name] = value;
  else return;
  $('#formError').textContent = '';
  drawPrefs();
  $(field ? '[data-field=' + field + ']' : '[name=' + name + ']:checked').focus();
});
