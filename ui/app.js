'use strict';
const pilot = 'https://sastakode-pilot.vercel.app/v1';
const personal = 'https://openrouter.ai/api/v1/free';
const endpoint = 'https://openrouter.ai/api/v1';
const vercel = 'https://ai-gateway.vercel.sh/coding-agent/v1';
const deepseek = 'https://api.deepseek.com';
const models = {
  flash: 'DeepSeek V4.1 Flash',
  qwen4: 'Qwen4 35B A3B',
  qwen38: 'Qwen3.8 27B',
  inkling: 'Inkling 2 Mini',
};
const modelName = (k) => (Object.hasOwn(models, k) ? models[k] : catalog[route]?.find(m=>m.id===k)?.name || k);
let settings = { base: endpoint, model: 'flash', hasKey: false };
let projects = [],
  activeId = null,
  session = null,
  mode = 'build',
  model = 'flash',
  draftKey = '',
  transfer = false;
let submitted = null;
let panel = '',
  branch = '',
  changed = 0,
  page = '',
  menu = '',
  ready = false,
  sending = false,
  autoScroll = true;
const drafts = new Map(),
  collapsed = new Set(),
  commands = new Map();
const promptEl = $('#prompt'),
  thread = $('#thread'),
  modal = $('#modal'),
  pop = $('#popover');
const post = (type, fields = {}) => window.webkit.messageHandlers.sasta.postMessage({ type, ...fields });
const scoped = (type, fields = {}) => session && post(type, { id: session.id, ...fields });
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 4700);
}
// `worktree` names the branch a new worktree starts from on the first send.
const newDraft = (text = '') => ({ text, files: [], uploads: [], worktree: '' });
function draft() {
  if (!drafts.has(draftKey)) drafts.set(draftKey, newDraft());
  return drafts.get(draftKey);
}
function fit() {
  promptEl.style.height = 'auto';
  promptEl.style.height = Math.min(166, promptEl.scrollHeight) + 'px';
  const busy = session?.busy;
  const send = $('#send');
  send.disabled = !busy && (!promptEl.value.trim() || sending || !ready);
  send.title = busy ? 'Stop  Esc' : 'Send  ↵';
  send.setAttribute('aria-label', send.title);
  send.innerHTML = icon(busy ? 'square' : 'arrow-up', 17);
  send.classList.toggle('stop', !!busy);
}
function isLocal(base) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname);
  } catch {
    return false;
  }
}
function connected() {
  return available(route);
}
const homeProject = () => ({ demo: session.demo, root: session.project });
function projectName(p) {
  return p?.demo ? 'Practice project' : basename(p?.root);
}
function sidebar() {
  const node = $('#projects'),
    scroll = node.scrollTop;
  const list = projects.filter((p) => !p.demo);
  const demos = projects.filter((p) => p.demo).flatMap((p) => p.sessions);
  if (demos.length) list.push({ demo: true, root: 'demos', sessions: demos });
  node.innerHTML =
    list
      .map((p) => {
        const shut = collapsed.has(p.root);
        return (
          '<section class="project"><div class="projecthead">' +
          row('fold', shut ? 'chevron-right' : 'chevron-down', projectName(p), p.root, '', 'fold') +
          (!p.demo
            ? btn('projectMenu', 'ellipsis', 'Project options', p.root) +
              btn('new', 'plus', 'New session', p.root)
            : btn('demo', 'plus', 'Run a new demo')) +
          '</div>' +
          (shut
            ? ''
            : p.sessions
                .map(
                  (s) =>
                    '<div class="session ' +
                    (activeId === s.id ? 'selected' : '') +
                    '">' +
                    row(
                      'open',
                      s.worktree ? 'split' : null,
                      s.title || 'New session',
                      s.id,
                      s.busy ? '<i class="pulse"></i>' : '<small>' + when(s.updated) + '</small>',
                    ) +
                    btn('sessionMenu', 'ellipsis', 'Session options', s.id) +
                    '</div>',
                )
                .join('')) +
          '</section>'
        );
      })
      .join('') + row('pick', 'folder-open', 'Open project', '', '', 'openProject');
  node.scrollTop = scroll;
  $('#nav [data-act=newSession]').classList.toggle('on', !!session && !listed());
  $('#connection').innerHTML =
    icon(connected() ? 'plug' : 'key-round') +
    '<span class="cut">' +
    (connected() ? (isLocal(route) ? 'Local endpoint' : hostName(route)) : 'Connect provider') +
    '</span><i class="status ' +
    (connected() ? 'on' : '') +
    '"></i>';
}
// A session joins the sidebar once its first message is sent.
const listed = () => projects.some((p) => p.sessions.some((s) => s.id === session.id));
function header() {
  const tool = (act, glyph, label, title, on) =>
    row(act, glyph, label, '', '', on ? 'on' : '').replace('>', ' title="' + title + '">');
  $('#crumb').innerHTML = session
    ? row('projectMenu', 'folder', projectName(homeProject()), session.project) +
      '<span>/</span><strong class="cut">' +
      esc(session.title || 'New session') +
      '</strong>' +
      (listed() ? btn('sessionMenu', 'ellipsis', 'Session options', session.id) : '')
    : logo + '<strong>Sastakode</strong>';
  $('#actions').innerHTML = session
    ? tool('terminal', 'square-terminal', 'Commands', 'Run commands  ⌃\u0060', !$('#terminal').hidden) +
      tool('changes', 'git-compare-arrows', 'Changes', 'Review changes', panel === 'changes') +
      tool('files', 'panel-right', 'Files', 'Browse files', panel === 'files')
    : tool('shortcuts', 'keyboard', 'Shortcuts', 'Keyboard shortcuts');
}
function controls() {
  const empty = !session?.items?.length;
  $('#conversation').classList.toggle('empty', empty);
  $('#welcome').hidden = !empty;
  const demo = !!session?.demo;
  const ap = session?.approval;
  $('#compose').hidden = demo || !!ap;
  $('#demodone').hidden = !demo || !!session?.busy || !!ap;
  if (!$('#demodone').hidden)
    $('#demodone').innerHTML =
      row('demo', 'refresh-cw', 'Run again') +
      row('pick', 'folder-open', 'Open a project', '', '', 'primary');
  $('#mode').innerHTML =
    icon(mode === 'plan' ? 'list-checks' : 'hammer', 15) +
    (mode === 'plan' ? 'Plan' : 'Build') +
    icon('chevron-down', 12);
  $('#mode').title = mode === 'plan' ? 'Inspect without edits or commands' : policies[permission][1];
  $('#model').innerHTML =
    icon('box', 15) +
    '<span class="cut">' +
    esc(
      infoFor(route, model)?.name && !Object.hasOwn(models, model)
        ? infoFor(route, model).name
        : modelName(model),
    ) +
    '</span>' +
    icon('chevron-down', 12);
  $('#model').title = hostName(route) + ' · ' + (infoFor(route, model)?.id || model);
  drawChoices();
  $('#mode').disabled = $('#model').disabled = !!session?.busy;
  $('#attached').innerHTML = attachments();
  $('#meta').hidden = !!ap || demo;
  $('#meta').innerHTML =
    (session
      ? row('projectMenu', 'folder-open', projectName(homeProject()), session.project, icon('chevron-down', 12)) +
        placeButton() +
        changesButton()
      : row('pick', 'folder-open', 'Choose project', '', '', 'choose')) +
    '<span class="grow"></span>' +
    (empty
      ? row('demo', 'circle-play', 'Try offline demo', '', '', 'try')
      : '');
  if (menu === 'place') popup.anchor = $('#place');
  promptEl.placeholder = session?.busy
    ? 'Write your next message…'
    : empty
      ? 'Ask Sastakode to build, fix, or explore…'
      : 'Ask a follow-up…';
  fit();
}
function renderApproval() {
  const el = $('#approval'),
    a = session?.approval;
  el.hidden = !a;
  if (!a) {
    el.innerHTML = '';
    return;
  }
  const shell = a.name === 'shell' || a.preview.startsWith('Run on this machine');
  el.innerHTML =
    '<div class="reviewhead">' +
    icon(shell ? 'terminal' : 'file-diff', 17) +
    '<strong>' +
    (shell ? 'Run command?' : 'Apply changes?') +
    '</strong><span class="grow"></span><small>Needs approval</small></div>' +
    (shell ? '<pre>' + esc(a.preview) + '</pre>' : diffView(a.preview)) +
    '<div class="reviewfoot"><span>' +
    (shell ? 'Runs on your Mac with your permissions.' : 'Review the patch before saving.') +
    '</span><span class="grow"></span>' +
    row('decline', null, 'Decline') +
    row('approve', 'check', shell ? 'Run once' : 'Apply once', '', '', 'primary') +
    '</div>';
}
function itemHTML(it, i) {
  const copy = btn('copy', 'copy', 'Copy message', i);
  if (it.kind === 'user')
    return sentFiles(it.files) + '<div class="user">' + copy + '<div>' + esc(it.text) + '</div></div>';
  if (it.kind === 'assistant')
    return (
      '<div class="assistant"><div class="avatar">' +
      logo +
      '</div><div class="prose">' +
      markdown(it.text) +
      '</div>' +
      copy +
      '</div>'
    );
  if (it.kind === 'tool') {
    const label =
      {
        read: 'Read',
        list: 'List',
        search: 'Search',
        shell: 'Command',
        edit: 'Edit',
        create: 'Create',
        batch_edit: 'Batch edit',
      }[it.name] || it.name;
    const status = it.status || 'ok';
    const summary = it.command || it.path || '';
    return (
      '<details class="tool ' +
      esc(status) +
      '"><summary>' +
      icon(
        it.name === 'shell'
          ? 'terminal'
          : it.name === 'read'
            ? 'file-text'
            : it.name === 'search'
              ? 'search'
              : it.name === 'list'
                ? 'folder'
                : 'file-diff',
        15,
      ) +
      '<b>' +
      esc(label) +
      '</b><span class="cut">' +
      esc(summary) +
      '</span>' +
      (status === 'running'
        ? '<i class="pulse"></i>'
        : status === 'ok'
          ? icon('check', 14)
          : '<small>' + esc(status) + '</small>') +
      icon('chevron-right', 13) +
      '</summary>' +
      (it.preview && it.name !== 'shell' ? diffView(it.preview) : '') +
      '<pre>' +
      esc(it.text) +
      '</pre></details>'
    );
  }
  return '<div class="failure">' + icon('circle-alert') + '<span>' + esc(it.text) + '</span></div>';
}
function refreshTool(i) {
  const el = $('#timeline article[data-i="' + i + '"]');
  if (!el) return timeline();
  const open = el.firstElementChild?.open;
  el.innerHTML = itemHTML(session.items[i], i);
  if (open) el.firstElementChild.open = true;
  if (autoScroll) scrollEnd();
}
function timeline(jump = false) {
  const el = $('#timeline'),
    items = session?.items || [];
  const leaving = autoScroll || jump;
  const opened = Array.from(el.querySelectorAll('details[open]')).map((x) => x.parentElement.dataset.i);
  el.innerHTML =
    items.map((it, i) => '<article data-i="' + i + '">' + itemHTML(it, i) + '</article>').join('') +
    (session?.busy && !session.approval
      ? '<div class="working"><i class="pulse"></i>Working…</div>'
      : '');
  if (!jump)
    for (const i of opened) {
      const d = el.querySelector('[data-i="' + i + '"] details');
      if (d) d.open = true;
    }
  if (leaving) scrollEnd();
}
function scrollEnd() {
  autoScroll = true;
  thread.scrollTop = thread.scrollHeight;
  $('#jump').hidden = true;
}
function showSession(s) {
  const arrived = draftKey !== (s?.id || '');
  if (arrived) {
    const carry = transfer && s && !s.demo;
    if (session && !session.demo && drafts.has(draftKey)) {
      draft().choices = {
        mode,
        route,
        model,
        effort,
        permission: permission === 'full' ? 'ask' : permission,
      };
    }
    if (carry) {
      drafts.set(s.id, draft());
      drafts.delete(draftKey);
    }
    transfer = false;
    draftKey = s?.id || '';
    promptEl.value = draft().text;
    branch = '';
    changed = 0;
    switching = false;
    page = '';
    panel = '';
    $('#panel').hidden = true;
    $('#terminal').hidden = true;
    if (!carry) {
      mode = s?.plan ? 'plan' : 'build';
      route =
        s?.base && [endpoint, personal, pilot, vercel, deepseek, settings.customBase].includes(s.base)
          ? s.base
          : settings.base;
      model = s?.base === route ? s.model : settings.model;
      effort = s?.base === route ? s.effort || 'auto' : 'auto';
      permission = s?.permission === 'full' ? 'ask' : s?.permission || settings.permission || 'ask';
      const pending = draft().choices;
      if (pending && [endpoint, personal, pilot, vercel, deepseek, settings.customBase].includes(pending.route)) {
        ({ mode, route, model, effort, permission } = pending);
      }
    }
  }
  const moved = arrived || session?.root !== s?.root;
  if (moved) branch = '';
  session = s;
  sending = false;
  if (submitted?.id === s?.id && s?.busy) submitted = null;
  sidebar();
  header();
  renderApproval();
  controls();
  timeline(arrived);
  if (session && (moved || !session.busy)) scoped('changes');
  if (!arrived && session && !session.busy && panel) loadPanel();
  if (arrived && !modal.open && !session?.demo) promptEl.focus();
}
function newSession() {
  if (session && !session.demo) post('new', { root: session.project });
  else post('pickFolder');
}
function submit() {
  if (session?.busy) return scoped('stop');
  const text = promptEl.value.trim();
  if (!text || sending || !ready) return;
  if (!session) return post('pickFolder');
  if (!connected()) return showSettings('providers');
  const refs = draft().files;
  const full = refs.length
    ? 'Review these project files first: ' +
      refs.map((x) => JSON.stringify(x)).join(', ') +
      '\n\n' +
      text
    : text;
  submitted = { id: session.id, draft: draft() };
  sending = true;
  autoScroll = true;
  scoped('send', {
    text: full,
    plan: mode === 'plan',
    model,
    base: route,
    effort,
    permission,
    attachments: draft().uploads.map(({ key, thumb }) => ({ key, thumb })),
    ...(startFrom() ? { worktree: startFrom() } : {}),
  });
  drafts.delete(draftKey);
  promptEl.value = '';
  controls();
}
function review(allow) {
  if (!session?.approval) return;
  scoped('approve', { token: session.approval.token, allow });
  session.approval = null;
  renderApproval();
  controls();
  timeline();
  scrollEnd();
}
let frame;
function stream(text) {
  const last = session.items.at(-1);
  if (last?.kind !== 'assistant') {
    session.items.push({ kind: 'assistant', text });
    timeline();
    return;
  }
  last.text += text;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (session?.items.at(-1) !== last) return;
    const node = $('#timeline article:last-of-type .prose');
    if (node) node.innerHTML = markdown(last.text);
    if (autoScroll) scrollEnd();
  });
}
window.receive = (msg) => {
  switch (msg.type) {
    case 'catalog':
      catalog = msg.lists;
      if (page === 'settings') {
        chooseDefault(pref.provider, chosenModel());
        if (prefTab === 'general') drawPrefs();
      }
      if (menu === 'model' && !pop.hidden) modelResults();
      controls();
      break;
    case 'state':
      projects = msg.projects;
      settings = msg.settings;
      activeId = msg.activeId;
      if (settings.theme && settings.theme !== theme) {
        theme = settings.theme;
        applyTheme();
      }
      if (!ready) {
        route = settings.base;
        model = settings.model;
        permission = settings.permission || 'ask';
      }
      ready = true;
      if (!activeId) showSession(null);
      else sidebar();
      break;
    case 'session':
      if (msg.id === activeId) showSession(msg);
      break;
    case 'prefill':
      drafts.set(msg.id, newDraft(msg.text));
      if (session?.id === msg.id) {
        promptEl.value = msg.text;
        controls();
        promptEl.focus();
        toast('Temporary project ready. Send to run the model.');
      }
      break;
    case 'folder':
      if (msg.root) {
        transfer = !session;
        collapsed.delete(msg.root);
        post('new', { root: msg.root });
      }
      break;
    case 'newSession':
    case 'settings':
    case 'toggleSidebar':
    case 'pickFiles':
      if (modal.open) break;
      hideMenu();
      action(msg.type);
      break;
    case 'branches':
      if (msg.id !== session?.id) break;
      repo = msg;
      if (wantBranches && !modal.open) placeMenu();
      wantBranches = false;
      break;
    case 'switched':
      if (msg.id !== session?.id) break;
      switching = false;
      branch = msg.name;
      controls();
      scoped('changes');
      if (panel) loadPanel(panel, '.');
      toast('Switched to ' + msg.name);
      break;
    case 'attached':
      void attached(msg);
      break;
    case 'freeLink':
      freePending=!!msg.pending;
      if(msg.settings){settings=msg.settings;sidebar();controls();}
      if(page==='settings'){
        if(msg.connected)chooseDefault('personal','');
        drawPrefs();
        prefError(msg.message||'');
      }
      if(msg.connected){sidebar();controls();toast('OpenRouter linked. Select Free or save as default.')}
      else if(msg.message)toast(msg.message);
      break;
    case 'pilotStatus':
      pilotInfo = msg.status;
      if (page === 'settings' && prefTab === 'pilot') drawPrefs();
      break;
    case 'pilotFeedback':
      rated = pref.rating;
      if (page === 'settings' && prefTab === 'pilot') drawPrefs();
      break;
    case 'settingsSaved':
      settings = msg.settings;
      if (
        priorDefaults?.base !== settings.base ||
        priorDefaults?.model !== settings.model ||
        (providerId(route) === 'other' && settings.customBase !== route)
      ) {
        route = settings.base;
        model = settings.model;
        effort = 'auto';
      }
      if (priorDefaults?.permission !== settings.permission) permission = settings.permission;
      hideModal();
      controls();
      sidebar();
      toast('Settings saved');
      break;
    case 'error':
      if (submitted && submitted.id === msg.id) {
        if (!drafts.get(msg.id)?.text) {
          drafts.set(msg.id, submitted.draft);
          if (msg.id === draftKey) {
            promptEl.value = submitted.draft.text;
          }
        }
        submitted = null;
      }
      if (msg.id === session?.id && panel && $('#viewer').textContent === 'Loading…') {
        $('#viewer').innerHTML = '<p>' + esc(msg.message) + '</p>';
      }
      sending = false;
      if (msg.id === session?.id) switching = wantBranches = false;
      controls();
      if (page === 'settings') {
        if (prefTab === 'pilot') {
          pilotInfo ??= false;
          drawPrefs();
        }
        prefError(msg.message);
      } else toast(msg.message);
      break;
    case 'commandOutput':
    case 'commandDone':
      commandEvent(msg);
      break;
    default:
      if (!session || msg.id !== session.id) return;
      if (msg.type === 'item') {
        session.items.push(msg.item);
        controls();
        timeline();
      }
      if (msg.type === 'tool') {
        const i = session.items.findIndex(
          (it) => it.kind === 'tool' && it.toolId === msg.item.toolId && it.status === 'running',
        );
        if (i >= 0) {
          session.items[i] = msg.item;
          refreshTool(i);
        } else {
          session.items.push(msg.item);
          timeline();
        }
      }
      if (msg.type === 'delta') stream(msg.text);
      if (msg.type === 'approval') {
        session.approval = msg;
        renderApproval();
        controls();
        timeline();
        scrollEnd();
      }
      if (['files', 'file', 'diff', 'changes'].includes(msg.type)) panelEvent(msg);
  }
};
