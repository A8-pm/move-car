(async () => {
  'use strict';
  const validContact = (item) => item && typeof item.name === 'string' &&
    item.name.trim().length > 0 && typeof item.phone === 'string' && /^1[3-9]\d{9}$/.test(item.phone);
  const mask = (phone) => phone.slice(0, 3) + '****' + phone.slice(-4);
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const configured = window.MOVE_CAR_CONFIG?.contacts;
  const data = demo ? [
    { name: '联系人 A', phone: '13800000001' },
    { name: '联系人 B', phone: '13900000002' },
  ] : (Array.isArray(configured) ? configured : []);
  let contacts = data.filter(validContact);
  const list = document.getElementById('contacts');
  const toast = document.getElementById('toast');
  let toastTimer;
  document.getElementById('demo-note').hidden = !demo;

  const requestedVehicle = new URLSearchParams(location.search).get('vehicle');
  if (!demo && requestedVehicle !== null && !window.MoveApi?.configured) {
    list.textContent = '车辆服务尚未连接，请联系管理员。';
    return;
  }

  if (!demo && (window.MoveApi?.configured || window.MoveApi?.configError)) {
    list.textContent = '正在加载联系人…';
    list.setAttribute('aria-busy', 'true');
    try {
      const [vehicle, settings] = await Promise.all([MoveApi.getVehicle(requestedVehicle), MoveApi.getSettings()]);
      if (!vehicle) {
        list.textContent = '';
        const unavailable = document.createElement('p'); unavailable.className = 'empty';
        unavailable.textContent = '车辆不存在或已停用，请核对二维码或联系车主。';
        list.append(unavailable);
        return;
      }
      const records = await MoveApi.allContacts(false, vehicle.id);
      contacts = records.filter(validContact);
      const vehicleLabel = document.createElement('p');
      vehicleLabel.className = 'vehicle-label';
      vehicleLabel.textContent = vehicle.plate ? `${vehicle.name} · ${vehicle.plate}` : vehicle.name;
      document.querySelector('.intro').append(vehicleLabel);
      document.title = settings.title;
      document.querySelector('.header').textContent = settings.title;
      document.getElementById('page-title').textContent = settings.headline;
      document.getElementById('description').textContent = settings.description;
      document.getElementById('footer-note').textContent = settings.footer_note;
      document.getElementById('thanks').textContent = settings.thanks;
      list.textContent = '';
    } catch {
      list.textContent = '';
      const message = document.createElement('p');
      message.className = 'empty';
      message.textContent = '联系人暂时加载失败，请检查网络后重试。';
      const retry = document.createElement('button');
      retry.type = 'button'; retry.className = 'action'; retry.textContent = '重新加载';
      retry.addEventListener('click', () => location.reload());
      list.append(message, retry);
      return;
    } finally { list.setAttribute('aria-busy', 'false'); }
  }

  function notify(message, duration = 2000) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, duration);
  }
  function icon(name, className = '') {
    const img = document.createElement('img');
    img.src = `assets/${name}.svg`;
    img.alt = '';
    img.className = className;
    return img;
  }
  async function copy(phone) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(phone);
      notify('号码已复制');
    } catch {
      notify('复制失败，请查看完整号码后手动复制', 5000);
    }
  }
  if (!contacts.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = '暂无可用联系人';
    list.append(empty);
  }
  contacts.forEach(({ name, phone, note }, index) => {
    const card = document.createElement('article');
    card.className = 'contact';
    const top = document.createElement('div');
    top.className = 'contact-top';
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.append(icon('user', 'muted-icon'));
    const info = document.createElement('div');
    const heading = document.createElement('h2');
    heading.className = 'name';
    heading.id = `name-${index}`;
    heading.textContent = name.trim();
    card.setAttribute('aria-labelledby', heading.id);
    const number = document.createElement('p');
    number.className = 'number';
    number.id = `phone-${index}`;
    number.textContent = mask(phone);
    info.append(heading, number);
    const reveal = document.createElement('button');
    reveal.type = 'button';
    reveal.className = 'reveal';
    reveal.setAttribute('aria-controls', number.id);
    reveal.setAttribute('aria-expanded', 'false');
    reveal.setAttribute('aria-label', `查看${name.trim()}的完整号码`);
    const eye = icon('eye', 'muted-icon');
    const revealText = document.createElement('span');
    revealText.textContent = '查看';
    reveal.append(eye, revealText);
    let expanded = false;
    reveal.addEventListener('click', () => {
      expanded = !expanded;
      number.textContent = expanded ? phone : mask(phone);
      revealText.textContent = expanded ? '隐藏' : '查看';
      eye.src = `assets/${expanded ? 'eye-off' : 'eye'}.svg`;
      reveal.setAttribute('aria-expanded', String(expanded));
      reveal.setAttribute('aria-label', `${expanded ? '隐藏' : '查看'}${name.trim()}的完整号码`);
    });
    top.append(avatar, info, reveal);
    const actions = document.createElement('div');
    actions.className = 'actions';
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'action';
    copyButton.setAttribute('aria-label', `复制${name.trim()}的号码`);
    copyButton.append(icon('copy'), document.createTextNode('复制号码'));
    copyButton.addEventListener('click', () => copy(phone));
    const call = document.createElement(demo ? 'button' : 'a');
    call.className = 'action call';
    call.setAttribute('aria-label', `拨打${name.trim()}的电话`);
    call.append(icon('phone'), document.createTextNode('拨打电话'));
    if (demo) {
      call.type = 'button';
      call.addEventListener('click', () => notify('演示号码不可拨打，请先配置真实联系人', 4000));
    } else {
      call.href = `tel:${phone}`;
    }
    actions.append(copyButton, call);
    card.append(top);
    if (note) {
      const description = document.createElement('p');
      description.className = 'contact-note';
      description.textContent = note;
      card.append(description);
    }
    card.append(actions);
    list.append(card);
  });
})();
