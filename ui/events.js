function copyText(text) {
  if (!text) return;
  const el = document.createElement('textarea');
  el.value = text;
  el.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.append(el);
  el.select();
  const copied = document.execCommand('copy');
  el.remove();
  toast(copied ? 'Copied' : 'Unable to copy');
}
function action(act, value = '', target = null) {
  switch (act) {
    case 'pick':
      post('pickFolder');
      break;
    case 'toggleSidebar':
      $('#shell').classList.toggle('collapsed');
      fit();
      break;
    case 'newSession':
      newSession();
      break;
    case 'new':
      collapsed.delete(value);
      post('new', { root: value });
      break;
    case 'open':
      hideModal();
      post('open', { id: value });
      break;
    case 'practice':
      hideModal();
      post('practice');
      break;
    case 'demo':
      collapsed.delete('demos');
      post('demo');
      break;
    case 'fold':
      collapsed.has(value) ? collapsed.delete(value) : collapsed.add(value);
      sidebar();
      break;
    case 'close':
      hideModal();
      break;
    case 'search':
      dialog(
        'Search sessions',
        '<input id="query" placeholder="Find a session or project…" spellcheck="false"><div id="results"></div>',
      );
      results();
      break;
    case 'linkFree':
    case 'cancelFree':
    case 'unlinkFree':
      post(act);
      break;
    case 'pilotDownload':
      post(act);
      break;
    case 'pilotFeedback':
      pref.rating = value;
      $$('.rate button').forEach((el) => (el.disabled = true));
      post(act, { rating: value });
      break;
    case 'settings':
      showSettings();
      break;
    case 'provider':
      showSettings('providers');
      break;
    case 'shortcuts':
      showSettings('shortcuts');
      break;
    case 'save':
      saveSettings();
      break;
    case 'prefTab':
    case 'openProvider':
    case 'removeKey':
      prefAction(act, value);
      break;
    case 'projectMenu': {
      // From a worktree session, show the copy that holds its files.
      const folder = session?.worktree && target.closest('#crumb, #meta') ? session.root : value;
      popup(
        act,
        target,
        '<small class="path">' +
          esc(folder) +
          '</small>' +
          (!projects.find((p) => p.root === value)?.demo
            ? row('new', 'square-pen', 'New session', value)
            : '') +
          row('reveal', 'folder-open', 'Show in Finder', folder) +
          row('pick', 'folder-plus', 'Open another project') +
          '<hr>' +
          row('forget', 'trash-2', 'Remove project', value, '', 'negative'),
      );
      break;
    }
    case 'reveal':
      post('reveal', { root: value });
      break;
    case 'sessionMenu':
      popup(
        act,
        target,
        row('rename', 'pencil', 'Rename session', value) +
          row('delete', 'trash-2', 'Delete session', value, '', 'negative'),
      );
      break;
    case 'rename': {
      const s = projects.flatMap((p) => p.sessions).find((s) => s.id === value);
      dialog(
        'Rename session',
        '<input id="rename" maxlength="120" value="' +
          esc(s.title) +
          '"><div class="dialogfoot">' +
          row('close', null, 'Cancel') +
          row('renamed', null, 'Save', value, '', 'primary') +
          '</div>',
      );
      $('#rename').select();
      break;
    }
    case 'renamed':
      if ($('#rename').value.trim()) {
        post('rename', { id: value, title: $('#rename').value.trim() });
        hideModal();
      }
      break;
    case 'delete':
      confirmAction(
        'Delete this session?',
        projects.flatMap((p) => p.sessions).find((s) => s.id === value)?.worktree
          ? 'This removes the local conversation. Its worktree folder and branch stay on your Mac.'
          : 'This removes the local conversation. Your files will stay as they are.',
        'Delete',
        'deleted',
        value,
      );
      break;
    case 'forget':
      confirmAction(
        'Remove ' + basename(value) + '?',
        'All local conversations for this project will be deleted. Your project files will stay as they are.',
        'Remove project',
        'forgotten',
        value,
      );
      break;
    case 'deleted':
      post('delete', { id: value });
      drafts.delete(value);
      commands.delete(value);
      hideModal();
      break;
    case 'forgotten':
      post('forget', { root: value });
      hideModal();
      break;
    case 'mode':
      popup(
        act,
        target,
        row('setMode', 'hammer', 'Build', 'build', mode === 'build' ? icon('check') : '') +
          '<small>Use the selected permissions</small><hr>' +
          row('setMode', 'list-checks', 'Plan', 'plan', mode === 'plan' ? icon('check') : '') +
          '<small>Inspect files without changes</small>',
      );
      break;
    case 'setMode':
      mode = value;
      controls();
      promptEl.focus();
      break;
    case 'model':
      chooseModel(target);
      break;
    case 'browse':
      browsing = providerBase(value);
      modelResults();
      $('#filterModel').focus();
      break;
    case 'setModel':
      if (model !== value || route !== browsing) {
        if (session?.items.length) toast('The new model will start with fresh context.');
        route = browsing;
        model = value;
        effort = 'auto';
      }
      controls();
      sidebar();
      promptEl.focus();
      break;
    case 'effort':
      effortMenu(target);
      break;
    case 'think':
      effort = value;
      controls();
      promptEl.focus();
      break;
    case 'permissions':
      popup(act, target, policyRows(), true);
      break;
    case 'policy':
      if (value === 'full')
        confirmAction(
          'Allow full access?',
          'The agent can edit files and run commands as your Mac user without asking. Commands can affect files outside the project. Access ends when you leave this session.',
          'Allow full access',
          'grantFull',
          session.id,
        );
      else setPermission(value);
      break;
    case 'grantFull':
      hideModal();
      if (value === session?.id) setPermission('full');
      break;
    case 'send':
      submit();
      break;
    case 'jump':
      scrollEnd();
      break;
    case 'approve':
      review(true);
      break;
    case 'decline':
      review(false);
      break;
    case 'copy':
      copyText(session.items[value].text);
      break;
    case 'copyCode':
      copyText(target.closest('.snippet').querySelector('pre').textContent);
      break;
    case 'copyFile':
      copyText($('#viewer').raw);
      break;
    case 'files':
    case 'changes':
      if (target.closest('#tabs') && panel === act) return;
      togglePanel(act);
      break;
    case 'closePanel':
      togglePanel(panel);
      break;
    case 'reload':
      loadPanel();
      break;
    case 'directory':
      loadPanel('files', value);
      break;
    case 'backChanges':
      loadPanel('changes', '.');
      break;
    case 'file':
    case 'diff':
      returnPath = locationPath;
      loadPanel(act, value);
      break;
    case 'attach':
      plusMenu(target);
      break;
    case 'pickFiles':
      pickUploads(false);
      break;
    case 'pickDir':
      pickUploads(true);
      break;
    case 'dropUpload':
      draft().uploads = draft().uploads.filter((f) => f.key !== value);
      post('detach', { key: value });
      controls();
      promptEl.focus();
      break;
    case 'slash':
      if (!promptEl.value) promptEl.value = draft().text = '/';
      fit();
      promptEl.focus();
      slashAt = 0;
      slashMenu();
      break;
    case 'runSlash':
      runSlash(value);
      break;
    case 'place':
      openPlace();
      break;
    case 'pickBranch':
      pickBranch(value);
      break;
    case 'switchNow':
      moveTo('switchBranch', value);
      break;
    case 'createBranch':
      moveTo(act, value);
      break;
    case 'useWorktree':
      hideModal();
      worktreeFrom(value);
      promptEl.focus();
      break;
    case 'worktreeSession':
      nextWorktree = true;
      post('new', { root: value });
      break;
    case 'context':
      if (!draft().files.includes(value)) draft().files.push(value);
      controls();
      promptEl.focus();
      break;
    case 'detach':
      draft().files = draft().files.filter((f) => f !== value);
      controls();
      break;
    case 'terminal':
      if (!session) return;
      $('#terminal').hidden = !$('#terminal').hidden;
      $('#command').value = '';
      header();
      drawCommand();
      if (!$('#terminal').hidden) $('#command').focus();
      else promptEl.focus();
      if (autoScroll) scrollEnd();
      break;
    case 'clearCommand':
      cmdState().history = '';
      drawCommand();
      break;
    case 'command':
      runCommand();
      break;
  }
}
document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-act]');
  if (!button) {
    if (!pop.contains(event.target) && !flyout.contains(event.target)) hideMenu();
    return;
  }
  if (button.dataset.act !== 'browse' && (button !== popup.anchor || pop.contains(button))) hideMenu();
  action(button.dataset.act, button.dataset.value, button);
});
document.addEventListener('mousedown', (e) => {
  if (e.button === 0 && e.target.closest('[data-drag]') && !e.target.closest('button')) post('drag');
});
modal.addEventListener('click', (e) => {
  const b = modal.getBoundingClientRect();
  if (
    e.target === modal &&
    (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
  )
    hideModal();
});
modal.addEventListener('cancel', (e) => {
  e.preventDefault();
  hideModal();
});
modal.addEventListener('input', (e) => {
  if (e.target.id === 'query') results();
});
pop.addEventListener('input', (e) => {
  if (e.target.id === 'filterModel') modelResults();
});
pop.addEventListener('keydown', (e) => {
  if (
    menu !== 'model' ||
    e.isComposing ||
    !(e.target.id === 'filterModel' || e.target.closest('#modelList'))
  )
    return;
  const rows = $$('#modelList button'),
    index = rows.indexOf(e.target);
  if (e.key === 'Enter' && index === -1) {
    e.preventDefault();
    rows[0]?.click();
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const next = index + (e.key === 'ArrowDown' ? 1 : -1);
    (next < 0 ? $('#filterModel') : rows[next])?.focus();
  }
});
promptEl.addEventListener('input', () => {
  draft().text = promptEl.value;
  fit();
});
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (modal.open) {
    if (e.key === 'Enter' && e.target.id === 'query') $('#results button')?.click();
    if (e.key === 'Enter' && e.target.id === 'rename') $('[data-act=renamed]').click();
    return;
  }
  if (e.metaKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    action('search');
  }
  if (e.ctrlKey && e.code === 'Backquote') {
    e.preventDefault();
    action('terminal');
  }
  if (e.key === 'Escape') {
    if (!pop.hidden) hideMenu();
    else if (session?.busy) scoped('stop');
    else if (panel) togglePanel(panel);
  }
  if (e.key === 'Enter' && !e.shiftKey && e.target === promptEl) {
    e.preventDefault();
    if (!session?.busy) submit();
  }
  if (e.key === 'Enter' && e.target.id === 'command') {
    e.preventDefault();
    runCommand();
  }
});
thread.onscroll = () => {
  autoScroll = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 44;
  $('#jump').hidden = autoScroll;
};
$('#handle').onpointerdown = (e) => {
  e.target.setPointerCapture(e.pointerId);
  e.target.onpointermove = (ev) => {
    $('#panel').style.width = innerWidth - ev.clientX + 'px';
    fit();
  };
  e.target.onlostpointercapture = () => {
    e.target.onpointermove = null;
  };
};
window.onresize = () => {
  hideMenu();
  fit();
};
// Branches and files can change in another app.
window.addEventListener('focus', () => scoped('changes'));
applyTheme();
showSession(null);
post('init');
post('catalog');
