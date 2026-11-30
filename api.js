(() => {
  'use strict';
  const config = window.MOVE_CAR_BACKEND || {};
  let url = String(config.url || '').replace(/\/+$/, '');
  const key = String(config.publishableKey || '').trim();
  const configured = Boolean(url && key);
  let configError = '';
  if (Boolean(url) !== Boolean(key)) configError = '后端配置不完整，请检查 config.js。';
  if (configured) {
    try {
      const parsed = new URL(url);
      const local = ['localhost', '127.0.0.1'].includes(parsed.hostname);
      if ((parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') throw Error();
      if (!key.startsWith('sb_publishable_')) {
        const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload.role !== 'anon') throw Error();
      }
    } catch { configError = '请使用正确的 HTTPS 项目地址和公开 publishable key（或旧版 anon key）。'; }
  }
  class ApiError extends Error {
    constructor(message, status = 0) { super(message); this.status = status; }
  }
  const sessionKey = 'move-car-admin:' + url;
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem(sessionKey) || 'null'); } catch {}
  function clearSession() {
    session = null;
    try { sessionStorage.removeItem(sessionKey); } catch {}
  }
  function token() {
    if (!session || session.expiresAt <= Date.now()) { clearSession(); return null; }
    return session.accessToken;
  }
  async function request(path, { method = 'GET', body, admin = false, prefer } = {}) {
    if (configError) throw new ApiError(configError);
    if (!configured) throw new ApiError('管理员后台尚未连接数据库，请先按部署说明配置 Supabase。');
    const accessToken = admin ? token() : null;
    if (admin && !accessToken) throw new ApiError('登录已过期，请重新登录。', 401);
    const headers = { apikey: key, Accept: 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    else if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal, cache: 'no-store', credentials: 'omit' });
      const data = response.status === 204 ? null : await response.json().catch(() => null);
      if (!response.ok) {
        if (admin && response.status === 401) clearSession();
        const msg = response.status === 401 ? '登录已过期或凭据无效，请重新登录。'
          : response.status === 403 ? '没有管理员权限，操作未被允许。'
          : ['23503', '23001'].includes(data?.code) ? '该车辆仍有关联联系人，请先处理联系人后再删除。'
          : response.status === 409 ? '数据冲突或仍有关联联系人，请刷新并检查后重试。'
          : response.status === 429 ? '操作太频繁，请稍后再试。'
          : method === 'POST' && path.startsWith('/auth/') ? '登录失败，请检查邮箱、密码和账号状态。'
          : '请求失败，请检查数据格式、数据库配置或稍后重试。';
        throw new ApiError(msg, response.status);
      }
      return data;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(error.name === 'AbortError' ? '请求超时，请检查网络后重试。' : '无法连接服务，请检查网络后重试。');
    } finally { clearTimeout(timer); }
  }
  const validId = id => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  async function allContacts(admin = false, vehicleId) {
    if (vehicleId !== undefined && !validId(vehicleId)) throw new ApiError('车辆标识无效。');
    if (!admin && !vehicleId) throw new ApiError('请指定车辆。');
    const rows = [];
    for (let offset = 0; offset < 10000; offset += 500) {
      const page = await request(`/rest/v1/move_contacts?select=*&order=sort_order.asc,created_at.asc,id.asc&limit=500&offset=${offset}${admin ? '' : '&enabled=eq.true'}${vehicleId ? '&vehicle_id=eq.' + encodeURIComponent(vehicleId) : ''}`, { admin });
      if (!Array.isArray(page)) throw new ApiError('联系人数据格式异常。');
      rows.push(...page);
      if (page.length < 500) return rows;
    }
    throw new ApiError('联系人过多，请在数据库管理端处理后重试。');
  }
  async function checkAdmin() {
    const user = await request('/auth/v1/user', { admin: true });
    if (!user?.id) throw new ApiError('登录状态无效，请重新登录。', 401);
    const rows = await request(`/rest/v1/move_admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`, { admin: true });
    if (!Array.isArray(rows) || !rows.some(row => row.user_id === user.id)) {
      clearSession();
      throw new ApiError('此账号没有管理员权限，请联系网站维护人员。', 403);
    }
    return user;
  }
  async function login(email, password) {
    clearSession();
    const result = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    if (!result?.access_token) throw new ApiError('登录未完成，请检查账号配置。');
    session = { accessToken: result.access_token, expiresAt: Date.now() + Number(result.expires_in || 3600) * 1000 };
    try {
      const user = await checkAdmin();
      try { sessionStorage.setItem(sessionKey, JSON.stringify(session)); } catch {}
      return user;
    } catch (error) { clearSession(); throw error; }
  }
  async function logout() {
    try { if (token()) await request('/auth/v1/logout', { method: 'POST', admin: true }); }
    finally { clearSession(); }
  }
  function contactPayload(value) {
    const name = String(value.name || '').trim();
    const phone = String(value.phone || '').trim();
    const note = String(value.note || '').trim();
    const sort_order = Number(value.sort_order);
    if (!name || name.length > 40) throw new ApiError('称呼须为 1～40 个字符。');
    if (!/^1[3-9]\d{9}$/.test(phone)) throw new ApiError('请输入有效格式的国内 11 位手机号码。');
    if (note.length > 200) throw new ApiError('联系说明不能超过 200 个字符。');
    if (!Number.isInteger(sort_order) || sort_order < 0 || sort_order > 999999) throw new ApiError('显示顺序须为 0～999999 的整数。');
    return { name, phone, note, sort_order, enabled: Boolean(value.enabled) };
  }
  async function saveContact(value, existing) {
    const body = contactPayload(value);
    if (!validId(value.vehicle_id)) throw new ApiError('请先选择有效车辆。');
    body.vehicle_id = value.vehicle_id;
    const filter = existing ? `?id=eq.${encodeURIComponent(existing.id)}&updated_at=eq.${encodeURIComponent(existing.updated_at)}&vehicle_id=eq.${encodeURIComponent(existing.vehicle_id)}` : '';
    const result = await request('/rest/v1/move_contacts' + filter, { method: existing ? 'PATCH' : 'POST', body, admin: true, prefer: 'return=representation' });
    if (!Array.isArray(result) || !result.length) throw new ApiError('数据已变更或权限已撤销，请刷新列表后重试。', 409);
    return result[0];
  }
  async function deleteContact(existing) {
    const result = await request(`/rest/v1/move_contacts?id=eq.${encodeURIComponent(existing.id)}&updated_at=eq.${encodeURIComponent(existing.updated_at)}`, { method: 'DELETE', admin: true, prefer: 'return=representation' });
    if (!Array.isArray(result) || !result.length) throw new ApiError('数据已变更或权限已撤销，请刷新列表后重试。', 409);
  }
  async function getSettings(admin = false) {
    const rows = await request('/rest/v1/move_settings?select=*&id=eq.1', { admin });
    if (!Array.isArray(rows) || !rows.length) throw new ApiError('页面信息未初始化，请联系维护人员。');
    return rows[0];
  }
  async function saveSettings(value, existing) {
    const body = {};
    for (const [field, max] of Object.entries({ title: 30, headline: 40, description: 150, footer_note: 150, thanks: 100 })) {
      body[field] = String(value[field] || '').trim();
      if (!body[field] || body[field].length > max) throw new ApiError(`页面文案不能为空，且不得超过对应字数上限。`);
    }
    const rows = await request(`/rest/v1/move_settings?id=eq.1&updated_at=eq.${encodeURIComponent(existing.updated_at)}`, { method: 'PATCH', body, admin: true, prefer: 'return=representation' });
    if (!Array.isArray(rows) || !rows.length) throw new ApiError('页面信息已变更或权限已撤销，请刷新后重试。', 409);
    return rows[0];
  }
  async function allVehicles(admin = false) {
    const result = [];
    for (let offset = 0; offset < 10000; offset += 500) {
      const page = await request(`/rest/v1/move_vehicles?select=*&order=is_default.desc,created_at.asc,id.asc&limit=500&offset=${offset}`, { admin });
      if (!Array.isArray(page)) throw new ApiError('车辆数据格式异常，请确认已执行多车升级 SQL。');
      result.push(...page);
      if (page.length < 500) return result;
    }
    throw new ApiError('车辆过多，请联系维护人员。');
  }
  async function getVehicle(id) {
    if (id !== null && !validId(id)) return null;
    const filter = id === null ? 'is_default=eq.true' : 'id=eq.' + encodeURIComponent(id);
    const result = await request(`/rest/v1/move_vehicles?select=*&enabled=eq.true&${filter}`);
    if (!Array.isArray(result)) throw new ApiError('车辆数据格式异常。');
    return result[0] || null;
  }
  async function saveVehicle(value, existing) {
    const body = { name: String(value.name || '').trim(), plate: String(value.plate || '').trim(), enabled: Boolean(value.enabled) };
    if (!body.name || body.name.length > 40) throw new ApiError('车辆称呼须为 1～40 个字符。');
    if (body.plate.length > 20) throw new ApiError('车牌号不能超过 20 个字符。');
    const filter = existing ? `?id=eq.${encodeURIComponent(existing.id)}&updated_at=eq.${encodeURIComponent(existing.updated_at)}` : '';
    const result = await request('/rest/v1/move_vehicles' + filter, { method: existing ? 'PATCH' : 'POST', body, admin: true, prefer: 'return=representation' });
    if (!Array.isArray(result) || !result.length) throw new ApiError('车辆已变更或权限已撤销，请刷新后重试。', 409);
    return result[0];
  }
  async function deleteVehicle(existing) {
    if (existing.is_default) throw new ApiError('默认车辆关联原二维码，不能删除，可以停用。');
    const result = await request(`/rest/v1/move_vehicles?id=eq.${encodeURIComponent(existing.id)}&updated_at=eq.${encodeURIComponent(existing.updated_at)}`, { method: 'DELETE', admin: true, prefer: 'return=representation' });
    if (!Array.isArray(result) || !result.length) throw new ApiError('车辆已变更或权限已撤销，请刷新后重试。', 409);
  }
  window.MoveApi = { configured, configError, request, token, clearSession, login, logout, checkAdmin, allContacts, saveContact, deleteContact, getSettings, saveSettings, allVehicles, getVehicle, saveVehicle, deleteVehicle, validId };
})();
