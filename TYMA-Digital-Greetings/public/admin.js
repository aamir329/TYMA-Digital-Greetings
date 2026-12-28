// Administrator portal (/admin.html). Sections shown depend on the signed-in role.
// The server enforces every permission; this file only hides what a role cannot use.
(function () {
  const { api, esc, fillTemplate, offlineSave, syncOffline, tokenKey } = window.Tyma;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const MANAGERS = ['SUPER_ADMIN', 'ADMIN'];

  const SECTIONS = [
    { id: 'overview', label: 'Dashboard overview', icon: '◆', roles: ['SUPER_ADMIN', 'ADMIN', 'OFFICER'] },
    { id: 'registrations', label: 'Parent registrations', icon: '✎', roles: MANAGERS },
    { id: 'verification', label: 'Payment verification', icon: '✔', roles: MANAGERS },
    { id: 'pins', label: 'Greeting PINs', icon: '#', roles: ['SUPER_ADMIN', 'ADMIN', 'OFFICER'] },
    { id: 'cash', label: 'Cash PIN issuance', icon: '＋', roles: ['SUPER_ADMIN', 'ADMIN', 'OFFICER'] },
    { id: 'templates', label: 'Greeting templates', icon: '❖', roles: ['SUPER_ADMIN', 'ADMIN', 'OFFICER'] },
    { id: 'announcements', label: 'Announcements', icon: '✉', roles: ['SUPER_ADMIN', 'ADMIN', 'OFFICER'] },
    { id: 'greetings', label: 'Greeting cards', icon: '▣', roles: MANAGERS },
    { id: 'stats', label: 'Camp statistics', icon: '▥', roles: MANAGERS },
    { id: 'accounts', label: 'Administrator accounts', icon: '⚙', roles: ['SUPER_ADMIN'] },
    { id: 'logs', label: 'Security and activity', icon: '⌁', roles: ['SUPER_ADMIN'] }
  ];

  const state = {
    admin: null,
    section: 'overview',
    receipts: [],
    pins: [],
    templates: [],
    categories: [],
    announcements: [],
    issued: [],
    editTemplateId: null,
    editAnnouncementId: null,
    logTab: 'security',
    dialogCancel: null,
    previewTimer: null
  };

  const canManage = () => MANAGERS.includes(state.admin.role);
  const isSuper = () => state.admin.role === 'SUPER_ADMIN';
  const allowed = s => s.roles.includes(state.admin.role);
  const fmt = v => (v ? new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
  const pill = (text, cls) => `<span class="pill ${esc(cls || String(text).toLowerCase())}">${esc(text)}</span>`;
  const edition = () => (state.config?.campEdition || 'Camp Edition').toUpperCase();

  // ---------- Toast and dialog ----------
  function toast(message, isError) {
    const t = $('#toast');
    t.textContent = message;
    t.classList.toggle('error', !!isError);
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 3600);
  }
  function openDialog(title, html, wide) {
    $('#dialogTitle').textContent = title;
    $('#dialogBody').innerHTML = html;
    $('#dialogBox').classList.toggle('wide', !!wide);
    $('#dialog').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeDialog() {
    if (state.dialogCancel) { const cancel = state.dialogCancel; state.dialogCancel = null; cancel(); }
    $('#dialog').classList.remove('open');
    $('#dialogBody').innerHTML = '';
    document.body.style.overflow = '';
  }
  function confirmBox(message, okLabel, danger) {
    return new Promise(resolve => {
      state.dialogCancel = () => resolve(false);
      openDialog('Please confirm', `<p>${esc(message)}</p>
        <div class="adm-row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn btn-outline-dark" type="button" data-dialog-no>Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-green'}" type="button" data-dialog-yes>${esc(okLabel)}</button>
        </div>`);
      $('[data-dialog-no]').onclick = closeDialog;
      $('[data-dialog-yes]').onclick = () => { state.dialogCancel = null; closeDialog(); resolve(true); };
    });
  }

  // ---------- Sign-in and session ----------
  // Switch between the sign-in page and the portal. The inline display style is set as well as
  // the hidden attribute, so no stylesheet rule can keep the wrong view on screen.
  function setView(id, visible) {
    const el = $('#' + id);
    el.hidden = !visible;
    el.style.display = visible ? '' : 'none';
  }

  function showLogin(message) {
    localStorage.removeItem(tokenKey);
    state.admin = null;
    setView('appView', false);
    setView('loginView', true);
    $('#loginStatus').className = message ? 'status error' : 'status';
    $('#loginStatus').textContent = message || '';
  }

  async function signIn(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const status = $('#loginStatus');
    status.className = 'status';
    status.textContent = 'Signing in…';
    try {
      const r = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(f.get('email') || '').trim(), password: f.get('password') })
      });
      localStorage.setItem(tokenKey, r.token);
      e.target.reset();
      state.admin = r.admin;
      await startPortal();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  async function signOut() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* session may already be gone */ }
    showLogin('');
  }

  async function startPortal() {
    setView('loginView', false);
    setView('appView', true);
    try { state.config = await api('/api/config'); } catch { state.config = {}; }
    renderNav();
    $('#sideWho').innerHTML = `Signed in as<br><b>${esc(state.admin.name)}</b><br><span style="color:#9fc7b8">${esc(roleLabel(state.admin.role))}</span>`;
    const fromHash = location.hash.replace('#', '');
    const first = SECTIONS.find(s => s.id === fromHash && allowed(s)) ? fromHash : 'overview';
    go(first);
    syncOffline().catch(() => {});
  }

  const roleLabel = r => ({ SUPER_ADMIN: 'Super Administrator', ADMIN: 'Administrator', OFFICER: 'Registration Officer' }[r] || r);

  function renderNav() {
    $('#sideNav').innerHTML = SECTIONS.filter(allowed).map(s =>
      `<button type="button" data-section="${s.id}"><span class="ico" aria-hidden="true">${s.icon}</span>${esc(s.label)}</button>`).join('');
  }

  function go(section) {
    if (!SECTIONS.find(s => s.id === section && allowed(s))) return;
    state.section = section;
    history.replaceState(null, '', '#' + section);
    $$('#sideNav button').forEach(b => b.setAttribute('aria-current', b.dataset.section === section ? 'page' : 'false'));
    const meta = SECTIONS.find(s => s.id === section);
    $('#pageTitle').textContent = meta.label;
    $('#pageSub').textContent = canManage() ? '' : 'Read-only view for your role';
    $('#sidebar').classList.remove('open');
    $('#menuBtn').setAttribute('aria-expanded', 'false');
    $('#content').innerHTML = '<p class="adm-empty">Loading…</p>';
    const renderers = {
      overview: renderOverview, registrations: renderRegistrations, verification: renderVerification,
      pins: renderPins, cash: renderCash, templates: renderTemplates, announcements: renderAnnouncements,
      stats: renderStats, accounts: renderAccounts, logs: renderLogs, greetings: renderGreetings
    };
    renderers[section]().catch(handleError);
  }

  function handleError(err) {
    if (err.status === 401) { showLogin('Your session has ended. Please sign in again.'); return; }
    if (err.status === 403) { toast('Your role does not allow this action.', true); return; }
    $('#content').innerHTML = `<div class="adm-warn">${esc(err.message)}</div>`;
    toast(err.message, true);
  }

  // ---------- Overview ----------
  function stat(label, value) {
    return `<div class="adm-stat"><b>${esc(value)}</b><small>${esc(label)}</small></div>`;
  }

  async function renderOverview() {
    const s = await api('/api/admin/overview');
    const actions = SECTIONS.filter(x => x.id !== 'overview' && allowed(x)).map(x =>
      `<button type="button" data-action="go" data-section="${x.id}">${esc(x.label)}<small>Open</small></button>`).join('');
    let activity = '';
    if (isSuper()) {
      const rows = (await api('/api/admin/activity')).slice(0, 8);
      activity = `<div class="adm-card"><h2>Recent administrator activity</h2><p class="lead">The latest eight actions. The full log is under Security and activity.</p>
        <div class="adm-table-wrap"><table class="adm-table"><tr><th>When</th><th>Action</th><th>Details</th></tr>
        ${rows.map(r => `<tr><td>${esc(fmt(r.createdAt))}</td><td>${esc(r.action)}</td><td>${esc(JSON.stringify(r.details || {}))}</td></tr>`).join('') || '<tr><td colspan="3">No activity yet.</td></tr>'}
        </table></div></div>`;
    }
    $('#content').innerHTML = `
      <div class="adm-stats">
        ${stat('PINs issued', s.pinsTotal)}${stat('Unused PINs', s.pinsUnused)}${stat('Used PINs', s.pinsUsed)}
        ${stat('Pending receipts', s.receiptsPending)}${stat('Greetings created', s.greetings)}
        ${stat('Active templates', s.templatesActive)}${stat('Published announcements', s.announcementsPublished)}
      </div>
      <div class="adm-card"><h2>Quick actions</h2><p class="lead">Choose the task you need today.</p><div class="adm-actions">${actions}</div></div>
      ${activity}`;
  }

  // ---------- Parent registrations ----------
  async function renderRegistrations() {
    state.receipts = await api('/api/admin/receipts');
    $('#content').innerHTML = `
      <div class="adm-card">
        <h2>All parent registrations</h2>
        <p class="lead">Every submission, newest first. Check each transfer in OPay before approving it.</p>
        <div class="adm-toolbar">
          <input type="search" id="regSearch" placeholder="Search camper, parent or phone" aria-label="Search registrations">
          <select id="regStatus" aria-label="Filter by status"><option value="">All statuses</option><option>PENDING</option><option>APPROVED</option><option>REJECTED</option></select>
          <select id="regPackage" aria-label="Filter by package"><option value="">All packages</option><option value="TEXT">Text greeting</option><option value="CALL">Call greeting</option></select>
          <button class="btn btn-outline-dark btn-small" type="button" data-action="export-csv">Download CSV</button>
        </div>
        <div class="adm-table-wrap" id="regTable"></div>
      </div>`;
    drawRegistrations();
  }

  function drawRegistrations() {
    const q = ($('#regSearch')?.value || '').trim().toLowerCase();
    const status = $('#regStatus')?.value || '';
    const pkg = $('#regPackage')?.value || '';
    const rows = state.receipts.filter(r =>
      (!status || r.status === status) && (!pkg || r.serviceType === pkg) &&
      (!q || [r.camperName, r.parentName, r.phone].some(v => String(v || '').toLowerCase().includes(q))));
    $('#regTable').innerHTML = `<table class="adm-table">
      <tr><th>Camper</th><th>Parent or guardian</th><th>Phone</th><th>Package</th><th>Amount</th><th>Status</th><th>Submitted</th><th>Actions</th></tr>
      ${rows.map(r => `<tr>
        <td>${esc(r.camperName)}</td><td>${esc(r.parentName)}</td>
        <td><a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></td>
        <td>${esc(r.serviceType === 'CALL' ? 'Call' : 'Text')}</td><td>${naira(r.expectedAmount)}</td>
        <td>${pill(r.status)}</td><td>${esc(fmt(r.createdAt))}</td>
        <td><div class="adm-row"><button class="btn btn-outline-dark btn-small" type="button" data-action="view-receipt" data-id="${esc(r.id)}">View receipt</button></div></td>
      </tr>`).join('') || '<tr><td colspan="8" class="adm-empty">No registrations match these filters.</td></tr>'}
    </table>`;
  }

  // ---------- Payment verification ----------
  async function renderVerification() {
    const rows = await api('/api/admin/receipts');
    state.receipts = rows;
    const pending = rows.filter(r => r.status === 'PENDING');
    const reviewed = rows.filter(r => r.status !== 'PENDING').slice(0, 12);
    $('#content').innerHTML = `
      <div class="adm-card">
        <h2>Awaiting verification (${pending.length})</h2>
        <p class="lead">Open the receipt, confirm the transfer in OPay, then approve. Approval creates a one-time PIN. Rejecting creates no PIN.</p>
        ${pending.length ? `<div class="adm-grid-2">${pending.map(r => `
          <article class="adm-card" style="margin:0;box-shadow:none">
            <b style="font-size:17px">${esc(r.camperName)}</b>
            <p class="lead" style="margin:4px 0 10px">Parent: ${esc(r.parentName)} · <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></p>
            <p style="margin:0 0 12px">${esc(r.serviceType === 'CALL' ? 'Call greeting' : 'Text greeting')} · <b>${naira(r.expectedAmount)}</b> · submitted ${esc(fmt(r.createdAt))}</p>
            <div class="adm-row">
              <button class="btn btn-outline-dark btn-small" type="button" data-action="view-receipt" data-id="${esc(r.id)}">View receipt</button>
              ${canManage() ? `<button class="btn btn-green btn-small" type="button" data-action="approve" data-id="${esc(r.id)}">Approve and issue PIN</button>
              <button class="btn btn-danger btn-small" type="button" data-action="reject" data-id="${esc(r.id)}">Reject</button>` : ''}
            </div>
          </article>`).join('')}</div>` : '<p class="adm-empty">No receipts are waiting for verification.</p>'}
      </div>
      <div class="adm-card">
        <h2>Recently reviewed</h2>
        <div class="adm-table-wrap"><table class="adm-table">
          <tr><th>Camper</th><th>Parent</th><th>Status</th><th>Reviewed</th></tr>
          ${reviewed.map(r => `<tr><td>${esc(r.camperName)}</td><td>${esc(r.parentName)}</td><td>${pill(r.status)}</td><td>${esc(fmt(r.approvedAt || r.rejectedAt || r.createdAt))}</td></tr>`).join('') || '<tr><td colspan="4" class="adm-empty">Nothing reviewed yet.</td></tr>'}
        </table></div>
      </div>`;
  }

  async function viewReceipt(id) {
    try {
      const r = await api(`/api/admin/receipts/${id}`);
      const res = await fetch(r.previewUrl, { headers: { Authorization: 'Bearer ' + localStorage.getItem(tokenKey) } });
      if (!res.ok) throw new Error('The uploaded receipt could not be opened.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const isPdf = blob.type === 'application/pdf';
      const body = `<p class="lead">${esc(r.camperName)} · ${esc(r.parentName)} · ${naira(r.expectedAmount)} · ${esc(r.status)}</p>
        ${isPdf ? `<p><a class="btn btn-green" href="${url}" target="_blank" rel="noopener">Open PDF receipt</a></p>`
          : `<img src="${url}" alt="Uploaded receipt" style="width:100%;border-radius:12px;border:1px solid #dbe7e0">`}
        <p class="hint" style="margin-top:12px">Compare the amount, account name and date with the OPay transaction before approving.</p>`;
      openDialog('Payment receipt', body, true);
      $('#dialogClose').onclick = () => { URL.revokeObjectURL(url); closeDialog(); };
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function approveReceipt(id) {
    const r = state.receipts.find(x => x.id === id);
    const ok = await confirmBox(`Approve the payment for ${r ? r.camperName : 'this camper'}? Only confirm this after checking the transfer in OPay. A one-time PIN will be created.`, 'Approve and issue PIN');
    if (!ok) return;
    try {
      const res = await api(`/api/admin/receipts/${id}/approve`, { method: 'POST' });
      openDialog('PIN issued', `
        <p>Give this PIN to the parent or guardian directly. It can be used once.</p>
        <p><b>${esc(res.camperName)}</b> · ${esc(res.serviceType === 'CALL' ? 'Call greeting' : 'Text greeting')}</p>
        <div class="pin-display" aria-label="One-time PIN">${esc(res.pin)}</div>
        <div class="adm-row" style="justify-content:center">
          <button class="btn btn-green" type="button" data-copy="${esc(res.pin)}">Copy PIN</button>
          ${res.serviceType === 'CALL' ? `<a class="btn btn-outline-dark" href="tel:${esc(res.phone)}">Call parent on ${esc(res.phone)}</a>` : ''}
        </div>
        <p class="hint" style="text-align:center;margin-top:14px">This PIN is shown once. If it is lost, it cannot be displayed again.</p>`);
      renderVerification();
    } catch (err) {
      handleError(err);
    }
  }

  async function rejectReceipt(id) {
    const ok = await confirmBox('Reject this receipt? No PIN will be created for it.', 'Reject receipt', true);
    if (!ok) return;
    try {
      await api(`/api/admin/receipts/${id}/reject`, { method: 'POST' });
      toast('Receipt rejected.');
      renderVerification();
    } catch (err) { handleError(err); }
  }

  // ---------- Greeting PIN register ----------
  async function renderPins() {
    state.pins = await api('/api/admin/pins');
    $('#content').innerHTML = `
      <div class="adm-card">
        <h2>Greeting PIN register</h2>
        <p class="lead">PINs are stored as secure hashes, so six-digit values cannot be shown again after issue. Use this register to track use.</p>
        <div class="adm-toolbar">
          <input type="search" id="pinSearch" placeholder="Search camper" aria-label="Search PINs">
          <select id="pinStatusFilter" aria-label="Filter by status"><option value="">All statuses</option><option value="UNUSED">Unused</option><option value="USED">Used</option></select>
          <select id="pinSourceFilter" aria-label="Filter by source"><option value="">All sources</option><option value="CASH">Cash</option><option value="TRANSFER">Transfer</option></select>
          ${canManage() ? '<button class="btn btn-outline-dark btn-small" type="button" data-action="export-csv">Download CSV</button>' : ''}
        </div>
        <div class="adm-table-wrap" id="pinTable"></div>
      </div>`;
    drawPins();
  }
  function drawPins() {
    const q = ($('#pinSearch')?.value || '').trim().toLowerCase();
    const st = $('#pinStatusFilter')?.value || '';
    const src = $('#pinSourceFilter')?.value || '';
    const rows = state.pins.filter(p => (!st || p.status === st) && (!src || p.source === src) && (!q || String(p.camperName).toLowerCase().includes(q)));
    $('#pinTable').innerHTML = `<table class="adm-table">
      <tr><th>Camper</th><th>Package</th><th>Source</th><th>Status</th><th>Issued</th><th>Used</th></tr>
      ${rows.map(p => `<tr><td>${esc(p.camperName)}</td><td>${esc(p.serviceType === 'CALL' ? 'Call' : 'Text')}</td><td>${esc(p.source)}</td><td>${pill(p.status)}</td><td>${esc(fmt(p.createdAt))}</td><td>${esc(fmt(p.usedAt))}</td></tr>`).join('')
        || '<tr><td colspan="6" class="adm-empty">No PINs match these filters.</td></tr>'}
    </table>`;
  }

  // ---------- Cash PIN issuance ----------
  async function renderCash() {
    const officer = state.admin.role === 'OFFICER';
    $('#content').innerHTML = `
      <div class="adm-split">
        <div class="adm-card">
          <h2>Issue a cash PIN</h2>
          <p class="lead">For payments received at the registration desk. Each PIN works once.</p>
          <form class="adm-form" id="cashForm" novalidate>
            <label>Camper's full name<input name="camperName" required maxlength="80" autocomplete="off"></label>
            <div class="two">
              <label>Greeting package
                <select name="serviceType"><option value="TEXT">Text greeting — ₦${state.config?.textPrice ?? 50}</option><option value="CALL">Call greeting — ₦${state.config?.callPrice ?? 100}</option></select>
              </label>
              <label>Payment source
                ${officer ? '<input value="Cash at venue" disabled>' : '<select name="source"><option value="CASH">Cash at venue</option><option value="TRANSFER">Verified transfer</option></select>'}
              </label>
            </div>
            <div class="btn-row"><button class="btn btn-green" type="submit">Generate PIN</button></div>
            <p class="status" id="cashStatus" role="status" aria-live="polite"></p>
          </form>
        </div>
        <div class="adm-card">
          <h2>Issued in this session</h2>
          <p class="lead">Hand each PIN to the camper directly. Only the most recent five are listed here.</p>
          <div id="issuedList">${state.issued.length ? state.issued.map(i => `<div class="cat-row" style="grid-template-columns:1fr auto"><span><b>${esc(i.camperName)}</b><br><small>${esc(i.serviceType === 'CALL' ? 'Call' : 'Text')} · ${esc(i.source)}</small></span><span class="pin-display" style="font-size:24px;letter-spacing:4px;margin:0;padding:6px 10px">${esc(i.pin)}</span></div>`).join('') : '<p class="adm-empty">No PINs issued yet in this session.</p>'}</div>
        </div>
      </div>`;
  }

  // ---------- Greeting templates and categories ----------
  async function renderTemplates() {
    const [templates, categories] = await Promise.all([api('/api/admin/templates'), api('/api/admin/categories')]);
    state.templates = templates;
    state.categories = categories;
    const editing = state.editTemplateId ? templates.find(t => t.id === state.editTemplateId) : null;
    const manage = canManage();
    $('#content').innerHTML = `
      ${manage ? `
      <div class="adm-split">
        <div class="adm-card">
          <h2>${editing ? 'Edit template' : 'Create a template'}</h2>
          <p class="lead">Preview on the right before you publish. Use {recipient} or {sender} to insert names automatically.</p>
          <form class="adm-form" id="templateForm" novalidate>
            <input type="hidden" name="id" value="${esc(editing ? editing.id : '')}">
            <label>Template title<input name="name" maxlength="80" required value="${esc(editing ? editing.name : '')}"></label>
            <div class="two">
              <label>Occasion (category)
                <select name="category">${categories.map(c => `<option value="${esc(c.name)}" ${editing && editing.category === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
              </label>
              <label>Status
                <span class="adm-row" style="gap:8px;font-weight:600"><input type="checkbox" name="active" style="width:auto" ${!editing || editing.active ? 'checked' : ''}> Published to parents</span>
              </label>
            </div>
            <label>Short description<input name="description" maxlength="240" value="${esc(editing ? editing.description || '' : '')}" placeholder="One line that tells parents when to use it"></label>
            <label>Arabic line <span class="hint">(optional, shown under the title)</span><input name="arabic" maxlength="160" dir="rtl" value="${esc(editing ? editing.arabic || '' : '')}"></label>
            <label>Greeting message<textarea name="content" rows="5" maxlength="600" required>${esc(editing ? editing.content : '')}</textarea>
              <span class="hint">Up to 600 characters.</span></label>
            <div class="two">
              <label>Preview recipient<input name="pvRecipient" value="Ahmad" maxlength="80"></label>
              <label>Preview sender<input name="pvSender" value="Your friend" maxlength="80"></label>
            </div>
            <div class="btn-row">
              <button class="btn btn-green" type="submit">${editing ? 'Save changes' : 'Create template'}</button>
              <button class="btn btn-outline-dark" type="button" data-action="clear-template">Clear form</button>
            </div>
            <p class="status" id="templateStatus" role="status" aria-live="polite"></p>
          </form>
        </div>
        <div class="adm-card">
          <h2>Card preview</h2>
          <p class="lead">This is how parents will see the card.</p>
          <div class="thumb-live" id="templatePreview"></div>
        </div>
      </div>` : '<div class="adm-note" style="margin-bottom:20px">You can review templates here. Only Super Administrators and Administrators can change them.</div>'}

      <div class="adm-card">
        <h2>Occasions (categories)</h2>
        <p class="lead">Parents choose an occasion first. A category with templates in it cannot be deleted until those templates are moved.</p>
        <div class="cat-list">${categories.map(c => `
          <div class="cat-row">
            ${manage ? `<input value="${esc(c.name)}" aria-label="Category name" data-cat-input="${esc(c.id)}">
              <button class="btn btn-outline-dark btn-small" type="button" data-action="rename-category" data-id="${esc(c.id)}">Rename</button>
              <button class="btn btn-danger btn-small" type="button" data-action="delete-category" data-id="${esc(c.id)}">Delete</button>`
              : `<span><b>${esc(c.name)}</b></span><span></span><span></span>`}
          </div>`).join('') || '<p class="adm-empty">No occasions yet.</p>'}</div>
        ${manage ? `<form class="adm-row" id="categoryForm" style="margin-top:14px"><input name="name" maxlength="60" placeholder="New occasion name" required style="flex:1 1 240px"><button class="btn btn-green" type="submit">Add occasion</button></form>` : ''}
      </div>

      <div class="adm-card">
        <h2>Template library (${templates.length})</h2>
        <p class="lead">Inactive templates are kept here but are hidden from parents.</p>
        <div class="tpl-admin-grid">${templates.map(t => `
          <article class="tpl-admin">
            <div class="thumb" id="thumb-${uidOf(t.id)}"></div>
            <div class="meta">
              <b>${esc(t.name)}</b>
              <small>${esc(t.category)} · ${pill(t.active ? 'Active' : 'Inactive', t.active ? 'active' : 'inactive')}</small>
              <small>${esc(t.description || 'No description')}</small>
            </div>
            <div class="acts">
              <button class="btn btn-outline-dark btn-small" type="button" data-action="preview-template" data-id="${esc(t.id)}">Preview</button>
              ${manage ? `<button class="btn btn-outline-dark btn-small" type="button" data-action="edit-template" data-id="${esc(t.id)}">Edit</button>
              <button class="btn btn-outline-dark btn-small" type="button" data-action="toggle-template" data-id="${esc(t.id)}" data-active="${t.active ? '0' : '1'}">${t.active ? 'Deactivate' : 'Activate'}</button>
              <button class="btn btn-danger btn-small" type="button" data-action="delete-template" data-id="${esc(t.id)}">Delete</button>` : ''}
            </div>
          </article>`).join('') || '<p class="adm-empty">No templates yet.</p>'}
        </div>
      </div>`;

    for (const t of templates) {
      const el = $('#thumb-' + uidOf(t.id));
      if (el) el.innerHTML = window.TymaCard.buildSvg(cardFromTemplate(t, 'Ahmad', 'Your friend'), { uid: 'a' + uidOf(t.id) });
    }
    if (manage) {
      const form = $('#templateForm');
      form.addEventListener('input', queuePreview);
      form.addEventListener('change', queuePreview);
      updateTemplatePreview();
    }
  }

  const uidOf = s => String(s).replace(/[^a-z0-9]/gi, '').slice(0, 14) || 'x';

  function cardFromTemplate(t, recipient, sender) {
    return {
      title: t.name, arabic: t.arabic || '', recipient, sender,
      message: fillTemplate(t.content, { recipient, sender }),
      ref: 'TYMA-PREVIEW', edition: edition()
    };
  }

  function queuePreview() {
    clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(updateTemplatePreview, 120);
  }

  function updateTemplatePreview() {
    const form = $('#templateForm');
    const el = $('#templatePreview');
    if (!form || !el) return;
    const f = new FormData(form);
    const t = {
      name: String(f.get('name') || '').trim() || 'Template title',
      arabic: String(f.get('arabic') || '').trim(),
      content: String(f.get('content') || '').trim() || 'Your message will appear here.'
    };
    el.innerHTML = window.TymaCard.buildSvg(cardFromTemplate(t, String(f.get('pvRecipient') || 'Friend'), String(f.get('pvSender') || 'Your friend')), { uid: 'live' });
  }

  function clearTemplateForm() {
    state.editTemplateId = null;
    renderTemplates();
  }

  async function saveTemplate(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const status = $('#templateStatus');
    const id = String(f.get('id') || '');
    const payload = {
      name: String(f.get('name') || '').trim(),
      category: String(f.get('category') || ''),
      description: String(f.get('description') || '').trim(),
      arabic: String(f.get('arabic') || '').trim(),
      content: String(f.get('content') || '').trim(),
      active: f.get('active') === 'on'
    };
    status.className = 'status';
    status.textContent = 'Saving…';
    try {
      if (id) {
        await api('/api/admin/templates/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        toast('Template saved.');
      } else if (!navigator.onLine) {
        await offlineSave('template', payload);
        toast('Saved on this device. It will publish when the connection returns.');
      } else {
        await api('/api/admin/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        toast('Template created.');
      }
      state.editTemplateId = null;
      renderTemplates();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  function editTemplate(id) {
    state.editTemplateId = id;
    renderTemplates().then(() => $('#templateForm')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function toggleTemplate(id, active) {
    try {
      await api('/api/admin/templates/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active }) });
      toast(active ? 'Template published.' : 'Template hidden from parents.');
      renderTemplates();
    } catch (err) { handleError(err); }
  }

  async function deleteTemplate(id) {
    const t = state.templates.find(x => x.id === id);
    const ok = await confirmBox(`Delete the template “${t ? t.name : ''}”? This cannot be undone. Deactivating it hides it from parents instead.`, 'Delete template', true);
    if (!ok) return;
    try {
      await api('/api/admin/templates/' + id, { method: 'DELETE' });
      toast('Template deleted.');
      if (state.editTemplateId === id) state.editTemplateId = null;
      renderTemplates();
    } catch (err) { handleError(err); }
  }

  function previewTemplate(id) {
    const t = state.templates.find(x => x.id === id);
    if (!t) return;
    openDialog('Template preview', `
      <div class="adm-row" style="margin-bottom:12px"><label style="flex:1 1 180px">Recipient<input id="pvR" value="Ahmad"></label><label style="flex:1 1 180px">Sender<input id="pvS" value="Your friend"></label></div>
      <div class="thumb-live" id="pvBox" style="max-width:520px;margin:0 auto"></div>
      <p class="hint" style="text-align:center;margin-top:10px">Parents see this design with their own names and message.</p>`, true);
    const draw = () => { $('#pvBox').innerHTML = window.TymaCard.buildSvg(cardFromTemplate(t, $('#pvR').value || 'Friend', $('#pvS').value || 'Your friend'), { uid: 'pv' }); };
    $('#pvR').oninput = draw; $('#pvS').oninput = draw;
    draw();
  }

  async function saveCategory(e) {
    e.preventDefault();
    const name = String(new FormData(e.target).get('name') || '').trim();
    try {
      await api('/api/admin/categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      toast('Occasion added.');
      renderTemplates();
    } catch (err) { handleError(err); }
  }

  async function renameCategory(id) {
    const input = $(`[data-cat-input="${id}"]`);
    try {
      await api('/api/admin/categories/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: input.value.trim() }) });
      toast('Occasion renamed. Its templates have moved with it.');
      renderTemplates();
    } catch (err) { toast(err.message, true); }
  }

  async function deleteCategory(id) {
    const c = state.categories.find(x => x.id === id);
    const ok = await confirmBox(`Delete the occasion “${c ? c.name : ''}”?`, 'Delete occasion', true);
    if (!ok) return;
    try {
      await api('/api/admin/categories/' + id, { method: 'DELETE' });
      toast('Occasion deleted.');
      renderTemplates();
    } catch (err) { toast(err.message, true); }
  }

  // ---------- Announcements ----------
  async function renderAnnouncements() {
    state.announcements = await api('/api/admin/announcements');
    const editing = state.editAnnouncementId ? state.announcements.find(a => a.id === state.editAnnouncementId) : null;
    const manage = canManage();
    $('#content').innerHTML = `
      ${manage ? `
      <div class="adm-card">
        <h2>${editing ? 'Edit announcement' : 'New announcement'}</h2>
        <p class="lead">Publish now, save as a draft, or schedule it for later. Urgent items appear first to parents.</p>
        <form class="adm-form" id="announcementForm" novalidate>
          <input type="hidden" name="id" value="${esc(editing ? editing.id : '')}">
          <label>Title<input name="title" maxlength="120" required value="${esc(editing ? editing.title : '')}"></label>
          <label>Message<textarea name="body" rows="4" maxlength="2000" required>${esc(editing ? editing.body : '')}</textarea></label>
          <div class="two">
            <label>Priority
              <select name="priority">
                ${['NORMAL', 'IMPORTANT', 'URGENT'].map(p => `<option value="${p}" ${(editing ? editing.priority : 'NORMAL') === p ? 'selected' : ''}>${p === 'URGENT' ? 'Urgent / emergency' : p === 'IMPORTANT' ? 'Important' : 'Normal'}</option>`).join('')}
              </select>
            </label>
            <label>Status
              <select name="status">
                <option value="DRAFT" ${!editing || editing.status === 'DRAFT' ? 'selected' : ''}>Save as draft</option>
                <option value="PUBLISHED" ${editing && editing.status === 'PUBLISHED' ? 'selected' : ''}>Publish</option>
              </select>
            </label>
          </div>
          <label>Publish at (optional, leave empty to publish immediately)
            <input type="datetime-local" name="publishAt" value="${esc(editing && editing.publishAt ? toLocalInput(editing.publishAt) : '')}">
            <span class="hint">A future time schedules the announcement. It stays hidden from parents until then.</span>
          </label>
          <div class="btn-row">
            <button class="btn btn-green" type="submit">${editing ? 'Save changes' : 'Save announcement'}</button>
            ${editing ? '<button class="btn btn-outline-dark" type="button" data-action="cancel-announcement-edit">Cancel edit</button>' : ''}
          </div>
          <p class="status" id="announceStatus" role="status" aria-live="polite"></p>
        </form>
      </div>` : '<div class="adm-note" style="margin-bottom:20px">You can read announcements here. Only Super Administrators and Administrators can publish them.</div>'}
      <div class="adm-card">
        <h2>All announcements (${state.announcements.length})</h2>
        <div class="adm-table-wrap"><table class="adm-table">
          <tr><th>Title</th><th>Priority</th><th>Status</th><th>Publish at</th><th>Updated</th>${manage ? '<th>Actions</th>' : ''}</tr>
          ${state.announcements.map(a => `<tr>
            <td><b>${esc(a.title)}</b><br><small style="color:#5d716b">${esc(a.body.slice(0, 90))}${a.body.length > 90 ? '…' : ''}</small></td>
            <td>${pill(a.priority)}</td><td>${pill(a.status)}</td><td>${esc(fmt(a.publishAt))}</td><td>${esc(fmt(a.updatedAt || a.createdAt))}</td>
            ${manage ? `<td><div class="adm-row">
              <button class="btn btn-outline-dark btn-small" type="button" data-action="edit-announcement" data-id="${esc(a.id)}">Edit</button>
              <button class="btn btn-outline-dark btn-small" type="button" data-action="publish-announcement" data-id="${esc(a.id)}" data-status="${a.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED'}">${a.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}</button>
              <button class="btn btn-outline-dark btn-small" type="button" data-action="archive-announcement" data-id="${esc(a.id)}">Archive</button>
              <button class="btn btn-danger btn-small" type="button" data-action="delete-announcement" data-id="${esc(a.id)}">Delete</button>
            </div></td>` : ''}
          </tr>`).join('') || `<tr><td colspan="${manage ? 6 : 5}" class="adm-empty">No announcements yet.</td></tr>`}
        </table></div>
      </div>`;
  }

  function toLocalInput(iso) {
    const d = new Date(iso);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  async function saveAnnouncement(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const id = String(f.get('id') || '');
    const local = String(f.get('publishAt') || '');
    const status = $('#announceStatus');
    let publishAt = null;
    if (local) {
      const d = new Date(local);
      if (Number.isNaN(d.getTime())) { status.className = 'status error'; status.textContent = 'Please choose a valid publish time.'; return; }
      publishAt = d.toISOString();
    }
    const payload = {
      title: String(f.get('title') || '').trim(),
      body: String(f.get('body') || '').trim(),
      priority: f.get('priority'),
      status: f.get('status'),
      publishAt
    };
    status.className = 'status';
    status.textContent = 'Saving…';
    try {
      if (id) {
        await api('/api/admin/announcements/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        toast('Announcement updated.');
      } else if (!navigator.onLine) {
        await offlineSave('announcement', payload);
        toast('Saved on this device. It will publish when the connection returns.');
      } else {
        await api('/api/admin/announcements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        toast('Announcement saved.');
      }
      state.editAnnouncementId = null;
      renderAnnouncements();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  async function setAnnouncement(id, body, message) {
    try {
      await api('/api/admin/announcements/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      toast(message);
      renderAnnouncements();
    } catch (err) { handleError(err); }
  }

  async function deleteAnnouncement(id) {
    const ok = await confirmBox('Delete this announcement permanently?', 'Delete', true);
    if (!ok) return;
    try {
      await api('/api/admin/announcements/' + id, { method: 'DELETE' });
      toast('Announcement deleted.');
      renderAnnouncements();
    } catch (err) { handleError(err); }
  }

  // ---------- Camp statistics ----------
  async function renderStats() {
    const r = await api('/api/admin/reports');
    const max = Math.max(1, ...r.daily.map(d => Math.max(d.pins, d.greetings)));
    $('#content').innerHTML = `
      <div class="adm-stats">
        ${stat('Total PINs', r.pinsTotal)}${stat('Unused PINs', r.pinsUnused)}${stat('Redeemed PINs', r.pinsUsed)}
        ${stat('Receipts', r.receiptsTotal)}${stat('Approved', r.receiptsApproved)}${stat('Pending', r.receiptsPending)}
        ${stat('Rejected', r.receiptsRejected)}${stat('Text packages', r.textPackages)}${stat('Call packages', r.callPackages)}
        ${stat('Greetings created', r.greetings)}${stat('Verified transfer value', naira(r.revenueNgn))}${stat('Admin actions logged', r.activityCount)}
      </div>
      <div class="adm-card">
        <h2>Daily activity (last 30 days)</h2>
        <p class="lead">PINs issued and greetings created each day.</p>
        <div class="adm-table-wrap" style="padding:14px">
          ${r.daily.length ? r.daily.map(d => `
            <div style="display:grid;grid-template-columns:120px 1fr;gap:12px;align-items:center;margin-bottom:10px">
              <span>${esc(d.date)}</span>
              <div>
                <div style="height:10px;border-radius:6px;background:var(--gold);width:${Math.round((d.pins / max) * 100)}%;min-width:${d.pins ? 6 : 0}px" title="PINs ${d.pins}"></div>
                <div style="height:10px;border-radius:6px;background:var(--mint);width:${Math.round((d.greetings / max) * 100)}%;margin-top:6px;min-width:${d.greetings ? 6 : 0}px" title="Greetings ${d.greetings}"></div>
                <small class="hint">PINs ${d.pins} · Greetings ${d.greetings}</small>
              </div>
            </div>`).join('') : '<p class="adm-empty">No activity yet.</p>'}
        </div>
        <p class="hint">Verified transfer value counts approved transfer receipts only. Cash PINs are not counted as transfer revenue.</p>
      </div>`;
  }

  // ---------- Administrator accounts ----------
  async function renderAccounts() {
    const rows = await api('/api/admin/admins');
    $('#content').innerHTML = `
      <div class="adm-card">
        <h2>Administrator accounts</h2>
        <p class="lead">Built-in accounts are set in the server configuration and are switched back on when the server restarts. Super Administrators cannot be disabled here.</p>
        <div class="adm-table-wrap"><table class="adm-table">
          <tr><th>Name</th><th>Login</th><th>Role</th><th>Status</th><th>Action</th></tr>
          ${rows.map(a => `<tr>
            <td>${esc(a.name)}</td><td>${esc(a.login || a.email)}</td><td>${esc(roleLabel(a.role))}</td>
            <td>${pill(a.active ? 'Active' : 'Disabled', a.active ? 'active' : 'inactive')}</td>
            <td>${a.role === 'SUPER_ADMIN' ? '<span class="hint">Protected</span>'
              : `<button class="btn btn-outline-dark btn-small" type="button" data-action="toggle-admin" data-id="${esc(a.id)}">${a.active ? 'Disable' : 'Enable'}</button>`}</td>
          </tr>`).join('')}
        </table></div>
      </div>
      <div class="adm-card">
        <h2>Add an administrator</h2>
        <p class="lead">Give each new person a temporary password of at least 12 characters and ask them to keep it private.</p>
        <form class="adm-form" id="newAdminForm" novalidate>
          <div class="two">
            <label>Full name<input name="name" required maxlength="80"></label>
            <label>Login (email)<input name="email" type="email" required maxlength="120" autocomplete="off"></label>
          </div>
          <div class="two">
            <label>Temporary password<input name="password" type="password" minlength="12" required autocomplete="new-password"></label>
            <label>Role
              <select name="role"><option value="OFFICER">Registration Officer</option><option value="ADMIN">Administrator</option></select>
            </label>
          </div>
          <div class="btn-row"><button class="btn btn-green" type="submit">Create account</button></div>
          <p class="status" id="adminStatus" role="status" aria-live="polite"></p>
        </form>
      </div>`;
  }

  async function saveAdmin(e) {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    const status = $('#adminStatus');
    try {
      await api('/api/admin/admins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      toast('Account created.');
      renderAccounts();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }

  async function toggleAdmin(id) {
    try {
      await api(`/api/admin/admins/${id}/toggle`, { method: 'POST' });
      toast('Account updated.');
      renderAccounts();
    } catch (err) { handleError(err); }
  }

  // ---------- Security and activity logs ----------
  async function renderLogs() {
    const tab = state.logTab;
    const rows = tab === 'security' ? await api('/api/admin/security') : await api('/api/admin/activity');
    $('#content').innerHTML = `
      <div class="adm-card">
        <div class="adm-tabs" role="tablist">
          <button type="button" role="tab" aria-selected="${tab === 'security'}" data-action="log-tab" data-tab="security">Access monitor</button>
          <button type="button" role="tab" aria-selected="${tab === 'activity'}" data-action="log-tab" data-tab="activity">Activity log</button>
        </div>
        ${tab === 'security' ? `
          <p class="lead">Login attempts are recorded without passwords or tokens. Failed attempts are shown in red.</p>
          <div class="adm-table-wrap"><table class="adm-table">
            <tr><th>When</th><th>Login</th><th>Result</th><th>Role</th><th>Browser or device</th></tr>
            ${rows.map(r => `<tr><td>${esc(fmt(r.createdAt))}</td><td>${esc(r.login)}</td><td>${pill(r.success ? 'Successful' : 'Failed', r.success ? 'approved' : 'rejected')}</td><td>${esc(r.role || '—')}</td><td style="max-width:320px;font-size:12px">${esc(r.userAgent || 'Unknown')}</td></tr>`).join('') || '<tr><td colspan="5" class="adm-empty">No login events yet.</td></tr>'}
          </table></div>`
        : `
          <p class="lead">Every administrator action that changes data.</p>
          <div class="adm-table-wrap"><table class="adm-table">
            <tr><th>When</th><th>Admin</th><th>Action</th><th>Details</th></tr>
            ${rows.map(r => `<tr><td>${esc(fmt(r.createdAt))}</td><td>${esc(r.uid === 'system' ? 'System' : r.uid)}</td><td>${esc(r.action)}</td><td style="font-size:12px">${esc(JSON.stringify(r.details || {}))}</td></tr>`).join('') || '<tr><td colspan="4" class="adm-empty">No activity yet.</td></tr>'}
          </table></div>`}
      </div>`;
  }

  // ---------- Cash PIN ----------
  async function issueCashPin(e) {
    e.preventDefault();
    const f = new FormData(e.target);
    const status = $('#cashStatus');
    status.className = 'status';
    status.textContent = 'Generating…';
    try {
      const body = { camperName: String(f.get('camperName') || '').trim(), serviceType: f.get('serviceType') };
      if (canManage() && f.get('source')) body.source = f.get('source');
      const r = await api('/api/admin/pins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      state.issued.unshift({ camperName: r.camperName, pin: r.pin, serviceType: body.serviceType, source: body.source || 'CASH' });
      state.issued = state.issued.slice(0, 5);
      openDialog('PIN generated', `
        <p>Give this PIN to <b>${esc(r.camperName)}</b>. It works once.</p>
        <div class="pin-display">${esc(r.pin)}</div>
        <div class="adm-row" style="justify-content:center"><button class="btn btn-green" type="button" data-copy="${esc(r.pin)}">Copy PIN</button></div>`);
      renderCash();
    } catch (err) {
      status.className = 'status error';
      status.textContent = err.message;
    }
  }


  // ---------- Greeting cards: select and download ----------
  const EXPORT_BATCH = 60;
  const greetingState = { rows: [], selected: new Set(), busy: false };
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // Minimal ZIP writer (stored, no compression). Images are already compressed.
  function makeZip(entries) {
    const enc = new TextEncoder();
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name);
      const crc = crc32(e.data);
      const size = e.data.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, e.data);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true); cd.setUint16(12, dosTime, true);
      cd.setUint16(14, dosDate, true); cd.setUint32(16, crc, true); cd.setUint32(20, size, true);
      cd.setUint32(24, size, true); cd.setUint16(28, name.length, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + size;
    }
    const centralSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const cardFor = g => ({
    title: g.occasion || 'A Special Message',
    arabic: g.arabic || '',
    recipient: g.recipient,
    sender: g.sender,
    message: g.message,
    ref: g.ref,
    edition: (state.config?.campEdition || 'Camp Edition').toUpperCase()
  });

  const fileNameFor = (g, ext) => {
    const slug = String(g.recipient || 'card').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'card';
    return `${g.ref}-${slug}.${ext}`;
  };

  function shownGreetings() {
    const q = ($('#gSearch')?.value || '').trim().toLowerCase();
    const from = $('#gFrom')?.value || '';
    const to = $('#gTo')?.value || '';
    return greetingState.rows.filter(g => {
      const day = String(g.createdAt || '').slice(0, 10);
      if (from && day < from) return false;
      if (to && day > to) return false;
      return !q || [g.sender, g.recipient, g.ref, g.occasion].some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  async function renderGreetings() {
    greetingState.rows = await api('/api/admin/greetings');
    const ids = new Set(greetingState.rows.map(r => r.id));
    greetingState.selected = new Set([...greetingState.selected].filter(id => ids.has(id)));
    $('#content').innerHTML = `
      <div class="adm-card">
        <h2>Greeting cards</h2>
        <p class="lead">Every greeting created by parents. Select cards, then download them as ZIP files. Cards are built in this browser, so keep this tab open until the download finishes. Each ZIP holds up to ${EXPORT_BATCH} cards.</p>
        <div class="adm-toolbar">
          <input type="search" id="gSearch" placeholder="Search sender, recipient, reference or occasion" aria-label="Search greetings" style="flex:1 1 260px">
          <label style="font-size:13px;font-weight:700">From <input type="date" id="gFrom" style="width:auto;min-width:0"></label>
          <label style="font-size:13px;font-weight:700">To <input type="date" id="gTo" style="width:auto;min-width:0"></label>
          <label style="font-size:13px;font-weight:700">Format
            <select id="gFormat" style="width:auto;min-width:0"><option value="JPG">JPG (smaller files)</option><option value="PNG">PNG (sharper)</option></select>
          </label>
        </div>
        <div class="adm-toolbar">
          <button class="btn btn-outline-dark btn-small" type="button" data-action="g-select-shown">Select all shown</button>
          <button class="btn btn-outline-dark btn-small" type="button" data-action="g-clear">Clear selection</button>
          <button class="btn btn-green btn-small" type="button" data-action="g-download-selected" id="gDlSel">Download selected (0)</button>
          <button class="btn btn-gold btn-small" type="button" data-action="g-download-shown" id="gDlAll">Download all shown</button>
        </div>
        <p class="status" id="gStatus" role="status" aria-live="polite"></p>
        <div class="adm-table-wrap" id="gTable"></div>
      </div>`;
    drawGreetings();
  }

  function drawGreetings() {
    const rows = shownGreetings();
    const allShownSelected = rows.length > 0 && rows.every(r => greetingState.selected.has(r.id));
    $('#gTable').innerHTML = `<table class="adm-table">
      <tr><th><input type="checkbox" data-check-all aria-label="Select all shown" ${allShownSelected ? 'checked' : ''}></th>
        <th>Reference</th><th>Created</th><th>Sender</th><th>Recipient</th><th>Occasion</th><th>Card</th></tr>
      ${rows.map(g => `<tr>
        <td><input type="checkbox" data-check="${esc(g.id)}" aria-label="Select card ${esc(g.ref)}" ${greetingState.selected.has(g.id) ? 'checked' : ''}></td>
        <td><code>${esc(g.ref)}</code></td><td>${esc(fmt(g.createdAt))}</td>
        <td>${esc(g.sender)}</td><td>${esc(g.recipient)}</td><td>${esc(g.occasion || '—')}</td>
        <td><button class="btn btn-outline-dark btn-small" type="button" data-action="g-preview" data-id="${esc(g.id)}">Preview</button></td>
      </tr>`).join('') || '<tr><td colspan="7" class="adm-empty">No greeting cards match these filters.</td></tr>'}
    </table>`;
    updateGreetingButtons();
  }

  function updateGreetingButtons() {
    const n = greetingState.selected.size;
    const shown = shownGreetings().length;
    const sel = $('#gDlSel'), all = $('#gDlAll');
    if (sel) { sel.textContent = `Download selected (${n})`; sel.disabled = n === 0 || greetingState.busy; }
    if (all) { all.textContent = `Download all shown (${shown})`; all.disabled = shown === 0 || greetingState.busy; }
  }

  function setGreetingStatus(message, isError) {
    const el = $('#gStatus');
    if (!el) return;
    el.className = isError ? 'status error' : 'status';
    el.textContent = message;
  }

  async function downloadGreetings(list) {
    if (!list.length) { toast('No cards to download.', true); return; }
    if (greetingState.busy) return;
    greetingState.busy = true;
    updateGreetingButtons();
    const format = $('#gFormat').value === 'PNG' ? 'PNG' : 'JPG';
    const ext = format === 'PNG' ? 'png' : 'jpg';
    const parts = Math.ceil(list.length / EXPORT_BATCH);
    let done = 0;
    try {
      for (let p = 0; p < parts; p++) {
        const batch = list.slice(p * EXPORT_BATCH, (p + 1) * EXPORT_BATCH);
        const entries = [];
        for (const g of batch) {
          setGreetingStatus(`Building card ${done + 1} of ${list.length}${parts > 1 ? ` · ZIP ${p + 1} of ${parts}` : ''}…`);
          const blob = await window.TymaCard.renderImageBlob(cardFor(g), ext);
          entries.push({ name: fileNameFor(g, ext), data: new Uint8Array(await blob.arrayBuffer()) });
          done++;
        }
        setGreetingStatus(`Packing ZIP ${p + 1} of ${parts}…`);
        const name = parts > 1 ? `TYMA-greeting-cards-${p + 1}-of-${parts}.zip` : 'TYMA-greeting-cards.zip';
        saveBlob(makeZip(entries), name);
        await new Promise(r => setTimeout(r, 700));
      }
      api('/api/admin/greetings/export-log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: list.length, format }) }).catch(() => {});
      setGreetingStatus(`Done. ${list.length} card(s) saved in ${parts} ZIP file(s). If your browser asks, allow multiple downloads.`);
      toast('Download complete.');
    } catch (err) {
      setGreetingStatus(err.message, true);
      toast(err.message, true);
    } finally {
      greetingState.busy = false;
      updateGreetingButtons();
    }
  }

  function previewGreeting(id) {
    const g = greetingState.rows.find(r => r.id === id);
    if (!g) return;
    openDialog('Greeting card', `<div class="thumb-live" id="gPreview" style="max-width:520px;margin:0 auto"></div>
      <p class="hint" style="text-align:center;margin-top:10px">Reference ${esc(g.ref)} · ${esc(g.sender)} to ${esc(g.recipient)}</p>`, true);
    $('#gPreview').innerHTML = window.TymaCard.buildSvg(cardFor(g), { uid: 'gp' });
  }

  // ---------- Exports and small helpers ----------
  async function exportCsv() {
    try {
      const res = await fetch('/api/admin/export.csv', { headers: { Authorization: 'Bearer ' + localStorage.getItem(tokenKey) } });
      if (!res.ok) throw new Error('The report could not be downloaded.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tyma-registrations.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) { toast(err.message, true); }
  }

  // ---------- Event wiring ----------
  function bind() {
    $('#loginForm').addEventListener('submit', signIn);
    $('#logoutBtn').addEventListener('click', signOut);
    $('#menuBtn').addEventListener('click', () => {
      const open = $('#sidebar').classList.toggle('open');
      $('#menuBtn').setAttribute('aria-expanded', String(open));
    });
    $('#dialogClose').addEventListener('click', closeDialog);
    $('#sideNav').addEventListener('click', e => {
      const b = e.target.closest('[data-section]');
      if (b) go(b.dataset.section);
    });

    const content = $('#content');
    content.addEventListener('click', e => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      const { action, id } = el.dataset;
      const actions = {
        go: () => go(el.dataset.section),
        'view-receipt': () => viewReceipt(id),
        approve: () => approveReceipt(id),
        reject: () => rejectReceipt(id),
        'export-csv': exportCsv,
        'clear-template': clearTemplateForm,
        'edit-template': () => editTemplate(id),
        'toggle-template': () => toggleTemplate(id, el.dataset.active === '1'),
        'delete-template': () => deleteTemplate(id),
        'preview-template': () => previewTemplate(id),
        'rename-category': () => renameCategory(id),
        'delete-category': () => deleteCategory(id),
        'edit-announcement': () => { state.editAnnouncementId = id; renderAnnouncements().then(() => $('#announcementForm')?.scrollIntoView({ behavior: 'smooth' })); },
        'cancel-announcement-edit': () => { state.editAnnouncementId = null; renderAnnouncements(); },
        'publish-announcement': () => setAnnouncement(id, { status: el.dataset.status }, el.dataset.status === 'PUBLISHED' ? 'Announcement published.' : 'Announcement unpublished.'),
        'archive-announcement': () => setAnnouncement(id, { status: 'ARCHIVED' }, 'Announcement archived.'),
        'delete-announcement': () => deleteAnnouncement(id),
        'toggle-admin': () => toggleAdmin(id),
        'log-tab': () => { state.logTab = el.dataset.tab; renderLogs(); },
        'g-select-shown': () => { shownGreetings().forEach(g => greetingState.selected.add(g.id)); drawGreetings(); },
        'g-clear': () => { greetingState.selected.clear(); drawGreetings(); },
        'g-download-selected': () => downloadGreetings(greetingState.rows.filter(g => greetingState.selected.has(g.id))),
        'g-download-shown': () => downloadGreetings(shownGreetings()),
        'g-preview': () => previewGreeting(id)
      };
      if (actions[action]) actions[action]();
    });
    content.addEventListener('submit', e => {
      const id = e.target.id;
      if (id === 'templateForm') saveTemplate(e);
      if (id === 'categoryForm') saveCategory(e);
      if (id === 'announcementForm') saveAnnouncement(e);
      if (id === 'cashForm') issueCashPin(e);
      if (id === 'newAdminForm') saveAdmin(e);
    });
    content.addEventListener('input', e => {
      if (['regSearch'].includes(e.target.id) || ['regStatus', 'regPackage'].includes(e.target.id)) drawRegistrations();
      if (e.target.id === 'gSearch') drawGreetings();
      if (['pinSearch', 'pinStatusFilter', 'pinSourceFilter'].includes(e.target.id)) drawPins();
    });
    content.addEventListener('change', e => {
      if (['regStatus', 'regPackage'].includes(e.target.id)) drawRegistrations();
      if (['pinStatusFilter', 'pinSourceFilter'].includes(e.target.id)) drawPins();
      if (['gFrom', 'gTo'].includes(e.target.id)) drawGreetings();
      if (e.target.hasAttribute('data-check-all')) {
        const on = e.target.checked;
        shownGreetings().forEach(g => (on ? greetingState.selected.add(g.id) : greetingState.selected.delete(g.id)));
        drawGreetings();
      } else if (e.target.dataset.check !== undefined) {
        const id = e.target.dataset.check;
        if (e.target.checked) greetingState.selected.add(id); else greetingState.selected.delete(id);
        drawGreetings();
      }
    });
    $('#dialogBody').addEventListener('click', e => {
      const copy = e.target.closest('[data-copy]');
      if (copy && navigator.clipboard) navigator.clipboard.writeText(copy.dataset.copy).then(() => toast('PIN copied.'), () => toast('Please copy the PIN manually.', true));
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#dialog').classList.contains('open')) closeDialog();
    });
    window.addEventListener('online', () => syncOffline().catch(() => {}));
    window.addEventListener('hashchange', () => { const s = location.hash.replace('#', ''); if (s && s !== state.section) go(s); });
  }

  async function boot() {
    try {
      await Promise.all([document.fonts.load('40px Amiri', 'بسم'), document.fonts.load("40px 'Noto Serif'")]);
    } catch { /* fonts fall back to system serif */ }
    bind();
    if (!localStorage.getItem(tokenKey)) { showLogin(''); return; }
    try {
      const me = await api('/api/auth/me');
      state.admin = me.admin;
      await startPortal();
    } catch (err) {
      showLogin(err.status === 401 ? '' : 'Could not reach the server. Check your connection and try again.');
    }
  }

  boot();
})();
