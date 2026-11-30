(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = window.MoveApi;
  let rows = [], settings = null, editing = null, busy = false;
  function notice(message, error = false) {
    $('notice').hidden = !message;
    $('notice').textContent = message;
    $('notice').classList.toggle('error', error);
    $('notice').setAttribute('role', error ? 'alert' : 'status');
  }
  function loggedOut() {
    api.clearSession(); rows = []; settings = null; editing = null;
    $('dashboard').hidden = true;
    $('login-panel').hidden = false;
    $('contact-list').replaceChildren();
    $('contact-form').reset(); $('settings-form').reset(); $('password').value = '';
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    const buttons = [...document.querySelectorAll('.admin-main button')];
    const previous = buttons.map(button => button.disabled);
    buttons.forEach(button => { button.disabled = true; });
    try { await action(); }
    catch (error) {
      if (error.status === 401 || error.status === 403) loggedOut();
      notice(error.message || '操作失败，请稍后重试。', true);
    } finally {
      busy = false;
      buttons.forEach((button, index) => { button.disabled = previous[index]; });
    }
  }
  function resetEditor() {
    editing = null;
    $('contact-form').reset();
    $('editor-title').textContent = '新增联系人';
    $('save-contact').textContent = '新增联系人';
    $('cancel-edit').hidden = true;
  }
  function render() {
    const term = $('search').value.trim().toLowerCase();
    const status = $('status').value;
    const filtered = rows.filter(row => [row.name, row.phone, row.note].join(' ').toLowerCase().includes(term) &&
      (status === 'all' || (status === 'enabled' ? row.enabled : !row.enabled)));
    $('count').textContent = `共 ${rows.length} 位联系人，当前显示 ${filtered.length} 位`;
    const list = $('contact-list'); list.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('p'); empty.className = 'hint';
      empty.textContent = rows.length ? '没有匹配的联系人，请调整搜索或筛选条件。' : '暂无联系人，请在下方新增。';
      list.append(empty); return;
    }
    for (const row of filtered) {
      const article = document.createElement('article'); article.className = 'admin-contact';
      const info = document.createElement('div'); info.className = 'contact-info';
      const title = document.createElement('h3'); title.textContent = row.name;
      const badge = document.createElement('span'); badge.className = 'badge' + (row.enabled ? '' : ' off');
      badge.textContent = row.enabled ? '已启用' : '已停用'; title.append(badge);
      const detail = document.createElement('p'); detail.textContent = `${row.phone} · 顺序 ${row.sort_order}`;
      info.append(title, detail);
      if (row.note) { const note = document.createElement('p'); note.textContent = row.note; info.append(note); }
      const actions = document.createElement('div'); actions.className = 'row-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.textContent = '编辑';
      edit.setAttribute('aria-label', `编辑${row.name}`);
      edit.addEventListener('click', () => {
        if (busy) return;
        editing = row;
        $('contact-name').value = row.name; $('contact-phone').value = row.phone;
        $('contact-note').value = row.note; $('contact-order').value = row.sort_order;
        $('contact-enabled').checked = row.enabled;
        $('editor-title').textContent = '编辑联系人'; $('save-contact').textContent = '保存修改';
        $('cancel-edit').hidden = false;
        $('editor-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
        $('contact-name').focus({ preventScroll: true });
      });
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '删除'; remove.className = 'danger';
      remove.setAttribute('aria-label', `删除${row.name}`);
      remove.addEventListener('click', () => {
        if (busy || !confirm(`确定删除“${row.name}”吗？删除后访客将无法再联系此人。此操作无法在后台撤销。`)) return;
        run(async () => {
          await api.deleteContact(row);
          rows = rows.filter(value => value.id !== row.id); render();
          if (editing?.id === row.id) resetEditor();
          notice('联系人已删除。');
        });
      });
      actions.append(edit, remove); article.append(info, actions); list.append(article);
    }
  }
  function fillSettings() {
    for (const [id, field] of Object.entries({ 'site-title': 'title', 'site-headline': 'headline', 'site-description': 'description', 'site-footer': 'footer_note', 'site-thanks': 'thanks' })) $(id).value = settings[field];
  }
  async function load() {
    // Stage all results so a partial failure cannot leave mixed data in the editor.
    const [newRows, newSettings] = await Promise.all([api.allContacts(true), api.getSettings(true)]);
    rows = newRows; settings = newSettings;
    render(); fillSettings(); resetEditor();
  }
  async function enter(user) {
    await load();
    $('account').textContent = user.email || '管理员';
    $('password').value = '';
    $('login-panel').hidden = true; $('dashboard').hidden = false;
  }
  $('login-form').addEventListener('submit', event => {
    event.preventDefault(); notice('正在登录…');
    run(async () => {
      const user = await api.login($('email').value.trim(), $('password').value);
      await enter(user); notice('登录成功。');
    });
  });
  $('logout').addEventListener('click', () => run(async () => {
    try { await api.logout(); } finally { loggedOut(); }
    notice('已退出登录。');
  }));
  $('search').addEventListener('input', render);
  $('status').addEventListener('change', render);
  $('refresh').addEventListener('click', () => run(async () => {
    await api.checkAdmin(); await load(); notice('列表和页面信息已刷新。');
  }));
  $('cancel-edit').addEventListener('click', resetEditor);
  $('contact-form').addEventListener('submit', event => {
    event.preventDefault();
    const wasEditing = Boolean(editing);
    run(async () => {
      const saved = await api.saveContact({ name: $('contact-name').value, phone: $('contact-phone').value,
        note: $('contact-note').value, sort_order: $('contact-order').value, enabled: $('contact-enabled').checked }, editing);
      rows = rows.filter(row => row.id !== saved.id).concat(saved).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      render(); resetEditor(); notice(wasEditing ? '联系人已更新，访客刷新页面后生效。' : '联系人已新增，访客刷新页面后生效。');
    });
  });
  $('settings-form').addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      settings = await api.saveSettings({ title: $('site-title').value, headline: $('site-headline').value,
        description: $('site-description').value, footer_note: $('site-footer').value, thanks: $('site-thanks').value }, settings);
      fillSettings(); notice('页面信息已保存，访客刷新页面后生效。');
    });
  });
  const tabs = ['contacts', 'settings'];
  function selectTab(selected, focus = false) {
    for (const tab of tabs) {
      const active = selected === tab;
      $(tab + '-tab').setAttribute('aria-selected', String(active));
      $(tab + '-tab').tabIndex = active ? 0 : -1;
      $(tab + '-panel').hidden = !active;
    }
    if (focus) $(selected + '-tab').focus();
  }
  for (const tab of tabs) {
    $(tab + '-tab').addEventListener('click', () => selectTab(tab));
    $(tab + '-tab').addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      selectTab(event.key === 'Home' ? 'contacts' : event.key === 'End' ? 'settings' : tab === 'contacts' ? 'settings' : 'contacts', true);
    });
  }
  if (!api.configured || api.configError) {
    $('setup').hidden = false;
    if (api.configError) notice(api.configError, true);
    return;
  }
  $('login-panel').hidden = false;
  if (api.token()) run(async () => { await enter(await api.checkAdmin()); });
})();
