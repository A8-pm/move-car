(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = window.MoveApi;
  let rows = [], vehicles = [], activeVehicle = '', settings = null, editing = null, editingVehicle = null, busy = false;
  function notice(message, error = false) {
    $('notice').hidden = !message;
    $('notice').textContent = message;
    $('notice').classList.toggle('error', error);
    $('notice').setAttribute('role', error ? 'alert' : 'status');
  }
  function loggedOut() {
    api.clearSession(); rows = []; vehicles = []; activeVehicle = ''; settings = null; editing = null; editingVehicle = null;
    $('dashboard').hidden = true;
    $('login-panel').hidden = false;
    $('contact-list').replaceChildren();
    $('vehicle-list').replaceChildren(); $('active-vehicle').replaceChildren(); $('vehicle-form').reset();
    if ($('qr-dialog').open) $('qr-dialog').close();
    $('contact-form').reset(); $('settings-form').reset(); $('password').value = '';
  }
  async function run(action) {
    if (busy) return;
    busy = true;
    const buttons = [...document.querySelectorAll('.admin-main button, .admin-main select')];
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
    const scoped = rows.filter(row => row.vehicle_id === activeVehicle);
    const filtered = scoped.filter(row => [row.name, row.phone, row.note].join(' ').toLowerCase().includes(term) &&
      (status === 'all' || (status === 'enabled' ? row.enabled : !row.enabled)));
    $('count').textContent = `本车共 ${scoped.length} 位联系人，当前显示 ${filtered.length} 位`;
    const list = $('contact-list'); list.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('p'); empty.className = 'hint';
      empty.textContent = scoped.length ? '没有匹配的联系人，请调整搜索或筛选条件。' : '本车暂无联系人，请在下方新增。';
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
          rows = rows.filter(value => value.id !== row.id); render(); renderVehicles();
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
    const [newRows, newSettings, newVehicles] = await Promise.all([api.allContacts(true), api.getSettings(true), api.allVehicles(true)]);
    rows = newRows; settings = newSettings; vehicles = newVehicles;
    syncVehicles(); render(); renderVehicles(); fillSettings(); resetEditor(); resetVehicleEditor();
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
        note: $('contact-note').value, sort_order: $('contact-order').value, enabled: $('contact-enabled').checked, vehicle_id: activeVehicle }, editing);
      rows = rows.filter(row => row.id !== saved.id).concat(saved).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      render(); renderVehicles(); resetEditor(); notice(wasEditing ? '本车联系人已更新，访客刷新页面后生效。' : '本车联系人已新增，访客刷新页面后生效。');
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
  const tabs = ['vehicles', 'contacts', 'settings'];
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
      const index = tabs.indexOf(tab);
      selectTab(event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
    });
  }
  function vehicleTitle(vehicle) { return vehicle.name + (vehicle.plate ? ' · ' + vehicle.plate : ''); }
  function syncVehicles() {
    if (!vehicles.some(vehicle => vehicle.id === activeVehicle)) activeVehicle = vehicles.find(vehicle => vehicle.is_default)?.id || vehicles[0]?.id || '';
    $('active-vehicle').replaceChildren();
    for (const vehicle of vehicles) {
      const option = document.createElement('option'); option.value = vehicle.id;
      option.textContent = vehicleTitle(vehicle) + (vehicle.enabled ? '' : '（已停用）');
      $('active-vehicle').append(option);
    }
    $('active-vehicle').value = activeVehicle;
    const current = vehicles.find(vehicle => vehicle.id === activeVehicle);
    $('active-vehicle-hint').textContent = current?.enabled ? '下方仅管理当前车辆的联系人。' : '当前车辆已停用，联系人不会向访客展示。';
  }
  function resetVehicleEditor() {
    editingVehicle = null; $('vehicle-form').reset();
    $('vehicle-editor-title').textContent = '新增车辆'; $('save-vehicle').textContent = '新增车辆'; $('cancel-vehicle').hidden = true;
  }
  function publicUrl(vehicle) {
    const url = new URL('./', location.href);
    url.searchParams.set('vehicle', vehicle.id);
    return url.href;
  }
  async function showQr(vehicle) {
    $('qr-title').textContent = vehicleTitle(vehicle);
    const link = publicUrl(vehicle);
    $('qr-link').value = link; $('qr-open').href = link;
    $('qr-download').hidden = true; $('qr-download').removeAttribute('href'); $('qr-canvas').hidden = true;
    $('qr-status').textContent = '正在生成二维码…';
    if (!$('qr-dialog').open) $('qr-dialog').showModal();
    try {
      if (!window.VehicleQR?.toCanvas) throw Error('二维码资源未加载，请确认已上传 vendor 文件夹。');
      await window.VehicleQR.toCanvas($('qr-canvas'), link, { errorCorrectionLevel: 'M', margin: 4, width: 960 });
      // Keep the downloaded PNG high-resolution while displaying a compact preview.
      $('qr-canvas').style.width = 'min(100%, 300px)';
      $('qr-canvas').style.height = 'auto';
      $('qr-canvas').hidden = false;
      $('qr-download').href = $('qr-canvas').toDataURL('image/png');
      $('qr-download').download = `挪车二维码-${(vehicle.plate || vehicle.name).replace(/[\\/:*?"<>|]/g, '_')}.png`;
      $('qr-download').hidden = false;
      $('qr-status').textContent = vehicle.enabled ? '此二维码只打开当前车辆的联系人页面。' : '此车辆已停用，扫码后将显示停用提示。';
    } catch (error) { $('qr-status').textContent = error.message || '二维码生成失败，可复制上方链接。'; }
  }
  function renderVehicles() {
    const list = $('vehicle-list'); list.replaceChildren();
    const term = $('vehicle-search').value.trim().toLowerCase();
    const filtered = vehicles.filter(vehicle => vehicleTitle(vehicle).toLowerCase().includes(term));
    if (!filtered.length) { const empty = document.createElement('p'); empty.className = 'hint'; empty.textContent = '没有匹配的车辆。'; list.append(empty); }
    for (const vehicle of filtered) {
      const article = document.createElement('article'); article.className = 'admin-contact';
      const info = document.createElement('div'); info.className = 'contact-info';
      const title = document.createElement('h3'); title.textContent = vehicleTitle(vehicle);
      const badge = document.createElement('span'); badge.className = 'badge' + (vehicle.enabled ? '' : ' off'); badge.textContent = vehicle.enabled ? '已启用' : '已停用'; title.append(badge);
      const count = document.createElement('p'); count.textContent = `${rows.filter(row => row.vehicle_id === vehicle.id).length} 位联系人` + (vehicle.is_default ? ' · 默认车辆，兼容原二维码' : '');
      info.append(title, count);
      const actions = document.createElement('div'); actions.className = 'row-actions vehicle-actions';
      const button = (text, action, cls = '') => { const el = document.createElement('button'); el.type = 'button'; el.textContent = text; el.className = cls; el.setAttribute('aria-label', `${text}${vehicle.name}`); el.addEventListener('click', () => { if (!busy) action(); }); actions.append(el); return el; };
      button('联系人', () => { activeVehicle = vehicle.id; syncVehicles(); resetEditor(); render(); selectTab('contacts'); });
      button('二维码', () => showQr(vehicle));
      button('编辑', () => {
        editingVehicle = vehicle; $('vehicle-name').value = vehicle.name; $('vehicle-plate').value = vehicle.plate; $('vehicle-enabled').checked = vehicle.enabled;
        $('vehicle-editor-title').textContent = '编辑车辆'; $('save-vehicle').textContent = '保存车辆'; $('cancel-vehicle').hidden = false;
        $('vehicle-name').focus();
      });
      const remove = button('删除', () => {
        if (vehicle.is_default) return notice('默认车辆关联原二维码，不能删除，可以停用。', true);
        if (rows.some(row => row.vehicle_id === vehicle.id)) return notice('请先删除此车的联系人，再删除车辆；也可以直接停用车辆。', true);
        if (!confirm(`确定删除“${vehicle.name}”吗？该车二维码将失效，此操作无法撤销。`)) return;
        run(async () => {
          await api.deleteVehicle(vehicle); vehicles = vehicles.filter(item => item.id !== vehicle.id);
          syncVehicles(); resetEditor(); resetVehicleEditor(); render(); renderVehicles(); notice('车辆已删除，该车二维码已失效。');
        });
      }, 'danger');
      if (vehicle.is_default) { remove.disabled = true; remove.title = '默认车辆用于原二维码，不能删除'; }
      article.append(info, actions); list.append(article);
    }
  }
  $('active-vehicle').addEventListener('change', () => {
    if (busy) { $('active-vehicle').value = activeVehicle; return; }
    if (editing && !confirm('切换车辆会放弃当前未保存的联系人修改，继续吗？')) { $('active-vehicle').value = activeVehicle; return; }
    activeVehicle = $('active-vehicle').value; syncVehicles(); resetEditor(); render();
  });
  $('vehicle-search').addEventListener('input', renderVehicles);
  $('refresh-vehicles').addEventListener('click', () => run(async () => { await api.checkAdmin(); await load(); notice('车辆和联系人已刷新。'); }));
  $('cancel-vehicle').addEventListener('click', resetVehicleEditor);
  $('close-qr').addEventListener('click', () => $('qr-dialog').close());
  $('vehicle-form').addEventListener('submit', event => {
    event.preventDefault();
    if (editingVehicle?.enabled && !$('vehicle-enabled').checked && !confirm('停用后该车辆二维码仍可扫描，但不会显示联系人。确定停用吗？')) return;
    run(async () => {
      const wasNew = !editingVehicle;
      const saved = await api.saveVehicle({ name: $('vehicle-name').value, plate: $('vehicle-plate').value, enabled: $('vehicle-enabled').checked }, editingVehicle);
      vehicles = vehicles.filter(vehicle => vehicle.id !== saved.id).concat(saved).sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      if (wasNew) { activeVehicle = saved.id; resetEditor(); }
      syncVehicles(); render(); renderVehicles(); resetVehicleEditor();
      notice(wasNew ? '车辆已新增，可管理该车联系人并下载独立二维码。' : '车辆已更新，该车二维码地址保持不变。');
    });
  });
  if (!api.configured || api.configError) {
    $('setup').hidden = false;
    if (api.configError) notice(api.configError, true);
    return;
  }
  $('login-panel').hidden = false;
  if (api.token()) run(async () => { await enter(await api.checkAdmin()); });
})();
