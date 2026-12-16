'use strict';
// Edits stay in `pref` until Save. Switching tabs never loses them.
let pref, prefTab, pilotInfo, rated;
const keys = {
  'New session': '⌘ N',
  'Open project': '⌘ O',
  'Search sessions': '⌘ K',
  'Toggle sidebar': '⌘ B',
  Settings: '⌘ ,',
  'Toggle commands': '⌃ `',
  'Add files': '⌘ U',
  'Send message': 'Return',
  'Insert line break': '⇧ Return',
  'Stop task': 'Esc',
};

function showSettings(tab = 'general') {
  pref = {
    model: usable(settings.model),
    permission: settings.permission || 'ask',
    theme,
    invite: '',
    signOut: false,
  };
  pref.start = JSON.stringify(changesToSave());
  prefTab = tab;
  rated = '';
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
  checkAccount();
}
function checkAccount() {
  if (prefTab === 'account' && settings.connected) post('pilotStatus');
}
function changesToSave() {
  const { model, permission, theme, invite, signOut } = pref;
  return { model, permission, theme, invite, signOut };
}
// The account may offer fewer models than the public list.
function refreshPrefs() {
  const untouched = JSON.stringify(changesToSave()) === pref.start;
  pref.model = usable(pref.model);
  if (untouched) pref.start = JSON.stringify(changesToSave());
  if (prefTab === 'general') drawPrefs();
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
  const { model, permission: access } = pref;
  return (
    group(
      'New sessions',
      line(
        'Model',
        'Changing models starts fresh context',
        '<select data-field="model" aria-label="Model">' +
          options(
            Object.fromEntries(catalog.filter((m) => m.available).map((m) => [m.id, m.name])),
            model,
          ) +
          '</select>',
      ) +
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
function accountPrefs() {
  const privacy =
    '<p class="footnote">Sastakode processes your prompts, project instructions, attachments, file reads and tool results. ' +
    '<button class="textlink" data-act="privacy">Privacy</button></p>';
  if (!settings.connected)
    return (
      group(
        'Activate Sastakode',
        '<div>' +
          line('Invitation', 'Activates this Mac once. Access is saved in Keychain.', '') +
          '<div class="detail"><label>Invitation code<input type="password" autocomplete="off" spellcheck="false" ' +
          'data-field="invite" placeholder="Paste your invitation code" value="' +
          esc(pref.invite) +
          '"></label></div></div>',
      ) + privacy
    );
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
      line('Status', u ? 'Account ' + esc(u.id.slice(0, 10)) : 'Sastakode account', '<span>' + status + '</span>') +
        line(
          'This Mac',
          pref.signOut
            ? 'Signs out when you save. You will need a new invitation to use Sastakode again.'
            : 'Activated. Access is saved in Keychain.',
          '<button class="outline' +
            (pref.signOut ? '' : ' negative') +
            '" data-act="signOut">' +
            (pref.signOut ? 'Stay signed in' : 'Sign out') +
            '</button>',
        ) +
        line(
          'App updates',
          'Get the latest build',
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
    ) +
    privacy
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
    account: ['key-round', 'Account', accountPrefs],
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
  const ready = settings.connected;
  $('#testModel').disabled = changed || !ready;
  $('#testNote').textContent = changed
    ? 'Save your changes to test them'
    : ready
      ? 'Try a small sample task with this model'
      : 'Activate Sastakode first';
}
function prefError(message) {
  $('#formError').textContent = message;
  updateSave();
}
function saveSettings() {
  $('#saveSettings').disabled = true;
  priorDefaults = settings;
  post('settings', changesToSave());
}
function prefAction(act, value) {
  $('#formError').textContent = '';
  if (act === 'prefTab') {
    prefTab = value;
    checkAccount();
  }
  if (act === 'signOut') pref.signOut = !pref.signOut;
  drawPrefs();
  $(act === 'prefTab' ? '.prefs nav .on' : '[data-act=signOut]')?.focus();
}
modal.addEventListener('input', (e) => {
  if (page !== 'settings' || e.target.dataset.field !== 'invite') return;
  pref.invite = e.target.value.trim();
  $('#formError').textContent = '';
  updateSave();
});
modal.addEventListener('change', (e) => {
  if (page !== 'settings') return;
  const { name, value } = e.target,
    { field } = e.target.dataset;
  if (field === 'model') pref.model = value;
  else if (name === 'theme' || name === 'permission') pref[name] = value;
  else return;
  $('#formError').textContent = '';
  drawPrefs();
  $(field ? '[data-field=' + field + ']' : '[name=' + name + ']:checked').focus();
});
