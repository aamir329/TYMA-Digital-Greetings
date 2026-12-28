// Public homepage: templates, PIN unlock, greeting composer, card actions, parent receipts.
(function () {
  const { api, esc, fillTemplate, offlineSave, syncOffline } = window.Tyma;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clean = v => String(v ?? '').trim();

  const state = {
    config: null,
    categories: [],
    templates: [],
    activeCategory: '',
    pendingTemplate: null,
    selectedTemplate: null,
    activePin: null,
    card: null,
    previewTimer: null
  };

  const edition = () => (state.config?.campEdition || 'Camp Edition').toUpperCase();
  const uidOf = s => String(s).replace(/[^a-z0-9]/gi, '').slice(0, 14) || 'x';
  const svgFor = (data, uid) => window.TymaCard.buildSvg(data, { uid });

  function toast(message, isError) {
    const t = $('#toast');
    t.textContent = message;
    t.classList.toggle('error', !!isError);
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  function openModal(id) {
    $('#' + id).classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeModal(id) {
    $('#' + id).classList.remove('open');
    if (!$$('.modal.open').length) document.body.style.overflow = '';
  }

  function sampleCard(t) {
    const values = { recipient: 'Ahmad', sender: 'Your friend' };
    return {
      title: t.name,
      arabic: t.arabic || '',
      recipient: values.recipient,
      sender: values.sender,
      message: fillTemplate(t.content, values),
      ref: 'TYMA-SAMPLE',
      edition: edition()
    };
  }

  // ---------- Initial load ----------
  async function loadConfig() {
    state.config = await api('/api/config');
    const c = state.config;
    $$('[data-edition]').forEach(el => (el.textContent = c.campEdition));
    $$('[data-text-price]').forEach(el => (el.textContent = c.textPrice));
    $$('[data-call-price]').forEach(el => (el.textContent = c.callPrice));
    $('#accountNo').textContent = c.account;
    $('#accountName').textContent = c.accountName;
    $('#support').innerHTML = `<a href="tel:${esc(c.support1)}">Call ${esc(c.support1)}</a><a href="tel:${esc(c.support2)}">Call ${esc(c.support2)}</a>`;
  }

  async function loadTemplates() {
    const [cats, temps] = await Promise.all([api('/api/categories'), api('/api/templates')]);
    state.categories = cats;
    state.templates = temps;
    renderChips();
    renderTemplates();
    populateComposerPickers();
  }

  function renderChips() {
    const populated = state.categories.filter(c => c.templateCount > 0);
    const total = state.templates.length;
    const chips = [`<button class="chip" type="button" data-category="" aria-pressed="${!state.activeCategory}">All occasions<small>${total}</small></button>`]
      .concat(populated.map(c => `<button class="chip" type="button" data-category="${esc(c.name)}" aria-pressed="${state.activeCategory === c.name}">${esc(c.name)}<small>${c.templateCount}</small></button>`));
    $('#categoryChips').innerHTML = chips.join('');
  }

  function renderTemplates() {
    const list = state.templates.filter(t => !state.activeCategory || t.category === state.activeCategory);
    const grid = $('#templateGrid');
    if (!list.length) {
      grid.innerHTML = '<p class="empty">No templates are available in this occasion yet. You can still write your own message after buying a PIN.</p>';
      return;
    }
    grid.innerHTML = list.map(t => `
      <article class="tpl">
        <div class="tpl-preview" id="tpl-${uidOf(t.id)}" aria-hidden="true"></div>
        <div class="tpl-body">
          <span class="tag">${esc(t.category)}</span>
          <h3>${esc(t.name)}</h3>
          <p>${esc(t.description || '')}</p>
          <button class="btn btn-green" type="button" data-use="${esc(t.id)}">Use this template</button>
        </div>
      </article>`).join('');
    for (const t of list) $('#tpl-' + uidOf(t.id)).innerHTML = svgFor(sampleCard(t), 't' + uidOf(t.id));
  }

  function populateComposerPickers() {
    const cats = state.categories.filter(c => c.templateCount > 0);
    $('#categoryPicker').innerHTML = '<option value="">All occasions</option>' + cats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
    refreshTemplatePicker();
  }

  function refreshTemplatePicker() {
    const cat = $('#categoryPicker').value;
    const list = state.templates.filter(t => !cat || t.category === cat);
    $('#templatePicker').innerHTML = '<option value="">Write my own message</option>' +
      list.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  }

  // ---------- Composer ----------
  function currentValues() {
    const f = new FormData($('#greetingForm'));
    return { sender: clean(f.get('sender')), recipient: clean(f.get('recipient')), message: clean(f.get('message')) };
  }

  function composerCard() {
    const v = currentValues();
    const t = state.selectedTemplate;
    return {
      title: t ? t.name : 'A Special Message',
      arabic: t ? (t.arabic || '') : '',
      recipient: v.recipient || 'Friend',
      sender: v.sender || 'Your friend',
      message: fillTemplate(v.message || 'Your message will appear here.', { recipient: v.recipient, sender: v.sender }),
      ref: 'TYMA-PREVIEW',
      edition: edition()
    };
  }

  function refreshComposerPreview() {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(() => {
      $('#composerPreview').innerHTML = svgFor(composerCard(), 'composer');
      const len = $('#greetingForm [name=message]').value.length;
      $('#charCount').textContent = len;
    }, 120);
  }

  function applyTemplate(id) {
    const t = state.templates.find(x => x.id === id) || null;
    state.selectedTemplate = t;
    if (t) {
      const v = currentValues();
      $('#greetingForm [name=message]').value = fillTemplate(t.content, { recipient: v.recipient, sender: v.sender }).slice(0, 600);
    }
    $('#templatePicker').value = t ? t.id : '';
    refreshComposerPreview();
  }

  function openComposer(prefillSender) {
    if (prefillSender) $('#greetingForm [name=sender]').value = prefillSender;
    refreshTemplatePicker();
    if (state.pendingTemplate) {
      $('#categoryPicker').value = state.pendingTemplate.category;
      refreshTemplatePicker();
      applyTemplate(state.pendingTemplate.id);
      state.pendingTemplate = null;
    } else {
      state.selectedTemplate = null;
      refreshComposerPreview();
    }
    $('#greetingStatus').textContent = '';
    openModal('composer');
  }

  async function createCard(e) {
    e.preventDefault();
    const status = $('#greetingStatus');
    const v = currentValues();
    if (!v.sender || !v.recipient || !v.message) { status.className = 'status error'; status.textContent = 'Please complete your name, the recipient’s name and the message.'; return; }
    if (!state.activePin) { status.className = 'status error'; status.textContent = 'Please enter your PIN first.'; openModal('access'); return; }
    const t = state.selectedTemplate;
    const message = fillTemplate(v.message, { recipient: v.recipient, sender: v.sender }).slice(0, 600);
    const btn = $('#makeCardBtn');
    btn.disabled = true;
    status.className = 'status';
    status.textContent = 'Creating your card…';
    try {
      const r = await api('/api/greetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: state.activePin, sender: v.sender, recipient: v.recipient, message, templateId: t ? t.id : '', occasion: t ? t.name : '', category: t ? t.category : '', arabic: t ? (t.arabic || '') : '' })
      });
      state.card = {
        title: t ? t.name : 'A Special Message',
        arabic: t ? (t.arabic || '') : '',
        recipient: v.recipient,
        sender: v.sender,
        message,
        ref: r.ref,
        edition: edition()
      };
      closeModal('composer');
      showCard();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.status === 403 ? 'This PIN is not active. Please enter your PIN again.' : err.message;
      if (err.status === 403) { state.activePin = null; }
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Finished card ----------
  function showCard() {
    $('#cardHost').innerHTML = svgFor(state.card, 'final');
    $('#cardStatus').textContent = '';
    openModal('cardModal');
  }

  async function saveImage(type) {
    const status = $('#cardStatus');
    status.className = 'status';
    status.textContent = 'Preparing your card…';
    try {
      const blob = await window.TymaCard.renderImageBlob(state.card, type);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TYMA-greeting-${state.card.ref}.${type}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      status.textContent = `Your ${type.toUpperCase()} card is ready.`;
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  async function shareCard() {
    const status = $('#cardStatus');
    const text = `A greeting from TYMA Camp for ${state.card.recipient}`;
    try {
      const blob = await window.TymaCard.renderImageBlob(state.card, 'png');
      const file = new File([blob], `TYMA-greeting-${state.card.ref}.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'TYMA greeting card', text });
        status.textContent = 'Shared.';
      } else if (navigator.share) {
        await navigator.share({ title: 'TYMA greeting card', text, url: location.origin });
        status.textContent = 'Shared.';
      } else {
        await saveImage('png');
        status.textContent = 'Sharing is not available on this device. The card was downloaded instead.';
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      status.className = 'status error';
      status.textContent = 'The card could not be shared. Try downloading it instead.';
    }
  }

  function fullScreen() {
    const el = $('#cardStage');
    if (el.requestFullscreen) el.requestFullscreen().catch(() => toast('Full screen is not available here. Use Download or Print.', true));
    else toast('Full screen is not available on this device. Use Download or Print.', true);
  }

  // ---------- PIN unlock ----------
  async function unlockPin(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const status = $('#pinStatus');
    status.className = 'status';
    status.textContent = 'Checking your PIN…';
    try {
      const r = await api('/api/pins/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: clean(f.get('pin')), name: clean(f.get('name')) })
      });
      state.activePin = clean(f.get('pin'));
      status.textContent = '';
      e.target.reset();
      closeModal('access');
      openComposer(r.camperName);
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  // ---------- Parent receipts ----------
  async function submitReceipt(e) {
    e.preventDefault();
    const status = $('#receiptStatus');
    const form = e.target;
    const data = new FormData(form);
    status.className = 'status';
    status.textContent = 'Submitting…';
    try {
      if (!navigator.onLine) {
        await offlineSave('receipt', {
          camperName: data.get('camperName'), parentName: data.get('parentName'), phone: data.get('phone'),
          serviceType: data.get('serviceType'), note: data.get('note'), receipt: data.get('receipt')
        });
        status.textContent = 'Saved on this device. It will be sent when the internet returns. Keep this device and browser until then.';
        form.reset();
        return;
      }
      const r = await fetch('/api/receipts', { method: 'POST', body: data });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The receipt could not be submitted.');
      status.textContent = j.message;
      form.reset();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  async function loadAnnouncements() {
    const box = $('#publicAnnouncements');
    try {
      const rows = await api('/api/announcements');
      box.innerHTML = rows.length
        ? rows.map(r => `<article class="announce"><b>${esc(r.title)}</b><p>${esc(r.body)}</p><small>${esc(r.priority)}</small></article>`).join('')
        : '<p class="empty">No announcements right now. Check back soon.</p>';
    } catch {
      box.innerHTML = '<p class="empty">Announcements will appear when you are connected.</p>';
    }
  }

  // ---------- Events ----------
  function bind() {
    document.addEventListener('click', e => {
      const open = e.target.closest('[data-open]');
      if (open) { openModal(open.dataset.open); return; }
      const close = e.target.closest('[data-close]');
      if (close) { closeModal(close.dataset.close); return; }
      const chip = e.target.closest('[data-category]');
      if (chip && chip.classList.contains('chip')) {
        state.activeCategory = chip.dataset.category;
        renderChips();
        renderTemplates();
        return;
      }
      const use = e.target.closest('[data-use]');
      if (use) {
        const t = state.templates.find(x => x.id === use.dataset.use);
        if (!t) return;
        state.pendingTemplate = t;
        if (state.activePin) openComposer(); else openModal('access');
        return;
      }
      const action = e.target.closest('[data-card-action]');
      if (action && state.card) {
        const a = action.dataset.cardAction;
        if (a === 'png' || a === 'jpg') saveImage(a);
        if (a === 'print') window.print();
        if (a === 'share') shareCard();
        if (a === 'fullscreen') fullScreen();
        if (a === 'another') { closeModal('cardModal'); state.activePin = null; toast('Enter your PIN again to create another card.'); openModal('access'); }
        return;
      }
      if (e.target.id === 'copyAccountBtn') {
        const number = $('#accountNo').textContent;
        const done = () => toast('Account number copied.');
        if (navigator.clipboard) navigator.clipboard.writeText(number).then(done, () => toast('Please copy the number manually.', true));
        else toast('Please copy the number manually.', true);
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') $$('.modal.open').forEach(m => { if (m.id !== 'cardModal') closeModal(m.id); });
    });
    $('#pinForm').addEventListener('submit', unlockPin);
    $('#greetingForm').addEventListener('submit', createCard);
    $('#receiptForm').addEventListener('submit', submitReceipt);
    $('#categoryPicker').addEventListener('change', () => { refreshTemplatePicker(); });
    $('#templatePicker').addEventListener('change', e => applyTemplate(e.target.value));
    $('#greetingForm').addEventListener('input', refreshComposerPreview);
    window.addEventListener('online', () => syncOffline().catch(() => {}));
    window.addEventListener('beforeprint', () => { /* only the open card prints; see styles.css */ });
  }

  function renderHero() {
    $('#heroCard').innerHTML = svgFor({
      title: 'Eid Mubarak',
      arabic: 'عِيدٌ مُبَارَكٌ',
      recipient: 'Ahmad',
      sender: 'Your Brother',
      message: 'May your stay at camp be filled with beneficial knowledge, righteous friendships and beautiful memories. Jazakallah Khair!',
      ref: 'TYMA-SAMPLE',
      edition: 'CAMP EDITION'
    }, 'hero');
  }

  async function init() {
    try {
      await Promise.all([
        document.fonts.load('40px Amiri', 'بسم'),
        document.fonts.load('700 40px Amiri'),
        document.fonts.load("40px 'Noto Serif'")
      ]);
    } catch { /* system fonts are used if loading is slow */ }
    bind();
    renderHero();
    try { await loadConfig(); } catch (e) { console.warn(e); }
    try { await loadTemplates(); } catch (e) { $('#templateGrid').innerHTML = '<p class="empty">Templates could not be loaded. Check your connection and refresh.</p>'; console.warn(e); }
    loadAnnouncements();
    syncOffline().catch(() => {});
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  init();
})();
