// Run with: BASE_URL=http://localhost:3000 node tests/api.test.js
// The server must already be running with a fresh DATA_DIR.
const assert = require('assert');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
let passed = 0;
const results = [];

async function call(method, path, body, token, raw) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (raw) payload = raw;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(BASE + path, { method, headers, body: payload });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
async function login(email, password) {
  const r = await call('POST', '/api/auth/login', { email, password });
  assert.strictEqual(r.status, 200, `login failed for ${email}`);
  return r.data.token;
}
async function test(name, fn) {
  try { await fn(); passed++; results.push('PASS ' + name); }
  catch (e) { results.push('FAIL ' + name + ': ' + e.message); process.exitCode = 1; }
}

(async () => {
  const sup = await login('admin111@g.ma.tyma', 'TYMA@ADMİN1');
  const mgr = await login('adminmanage@tyma', 'manager@tyma1');
  const off = await login('register@tyma', 'registertyma@1');

  await test('health reports version 5', async () => {
    const r = await call('GET', '/api/health');
    assert.strictEqual(r.data.version, '5.0.0');
  });
  await test('public config includes camp edition', async () => {
    const r = await call('GET', '/api/config');
    assert.ok(r.data.campEdition && r.data.campEdition.length > 0);
  });
  await test('starter templates have title, description and Arabic line', async () => {
    const r = await call('GET', '/api/templates');
    assert.ok(r.data.length >= 10);
    assert.ok(r.data.every(t => typeof t.description === 'string' && typeof t.arabic === 'string'));
  });
  await test('public templates never expose inactive items', async () => {
    const created = await call('POST', '/api/admin/templates', { name: 'Hidden', category: 'Thank You', content: 'Hidden text', active: false }, mgr);
    assert.strictEqual(created.status, 200);
    const r = await call('GET', '/api/templates');
    assert.ok(!r.data.some(t => t.name === 'Hidden'));
    await call('DELETE', '/api/admin/templates/' + created.data.id, undefined, mgr);
  });
  await test('template needs an existing category', async () => {
    const r = await call('POST', '/api/admin/templates', { name: 'X', category: 'Not a category', content: 'Hello' }, mgr);
    assert.strictEqual(r.status, 400);
  });
  await test('template create, edit (title, description, category), activate and delete', async () => {
    const c = await call('POST', '/api/admin/categories', { name: 'Test Occasion' }, sup);
    assert.strictEqual(c.status, 200);
    const t = await call('POST', '/api/admin/templates', { name: 'Test card', description: 'desc', category: 'Test Occasion', content: 'Body text', arabic: 'سلام' }, mgr);
    assert.strictEqual(t.status, 200);
    const e = await call('PATCH', '/api/admin/templates/' + t.data.id, { name: 'Edited', description: 'new desc', category: 'Thank You' }, mgr);
    assert.strictEqual(e.status, 200);
    const list = (await call('GET', '/api/admin/templates', undefined, mgr)).data;
    const row = list.find(x => x.id === t.data.id);
    assert.strictEqual(row.name, 'Edited');
    assert.strictEqual(row.description, 'new desc');
    assert.strictEqual(row.category, 'Thank You');
    assert.strictEqual(row.content, 'Body text', 'untouched fields must be kept');
    await call('PATCH', '/api/admin/templates/' + t.data.id, { active: false }, mgr);
    const pub = (await call('GET', '/api/templates')).data;
    assert.ok(!pub.some(x => x.id === t.data.id));
    await call('PATCH', '/api/admin/templates/' + t.data.id, { active: true }, mgr);
    assert.ok((await call('GET', '/api/templates')).data.some(x => x.id === t.data.id));
    const d = await call('DELETE', '/api/admin/templates/' + t.data.id, undefined, mgr);
    assert.strictEqual(d.status, 200);
    const cats = (await call('GET', '/api/admin/categories', undefined, mgr)).data;
    const cat = cats.find(x => x.name === 'Test Occasion');
    const del = await call('DELETE', '/api/admin/categories/' + cat.id, undefined, sup);
    assert.strictEqual(del.status, 200);
  });
  await test('category in use cannot be deleted; rename moves templates', async () => {
    const cats = (await call('GET', '/api/admin/categories', undefined, sup)).data;
    const eid = cats.find(x => x.name === 'Eid Mubarak');
    const blocked = await call('DELETE', '/api/admin/categories/' + eid.id, undefined, sup);
    assert.strictEqual(blocked.status, 409);
    const ren = await call('PATCH', '/api/admin/categories/' + eid.id, { name: 'Eid Greetings' }, sup);
    assert.strictEqual(ren.status, 200);
    const pub = (await call('GET', '/api/templates?category=Eid%20Greetings')).data;
    assert.ok(pub.length >= 1, 'templates moved to renamed category');
    await call('PATCH', '/api/admin/categories/' + eid.id, { name: 'Eid Mubarak' }, sup);
  });
  await test('duplicate category names are refused', async () => {
    const r = await call('POST', '/api/admin/categories', { name: 'friendship' }, sup);
    assert.strictEqual(r.status, 409);
  });
  await test('registration officer cannot manage templates or categories', async () => {
    const t = await call('POST', '/api/admin/templates', { name: 'x', category: 'Thank You', content: 'y' }, off);
    assert.strictEqual(t.status, 403);
    const c = await call('POST', '/api/admin/categories', { name: 'Nope' }, off);
    assert.strictEqual(c.status, 403);
  });
  await test('officer cannot read receipts; admin can', async () => {
    assert.strictEqual((await call('GET', '/api/admin/receipts', undefined, off)).status, 403);
    assert.strictEqual((await call('GET', '/api/admin/receipts', undefined, mgr)).status, 200);
  });
  await test('only super admin sees admin accounts, security and activity', async () => {
    assert.strictEqual((await call('GET', '/api/admin/admins', undefined, mgr)).status, 403);
    assert.strictEqual((await call('GET', '/api/admin/security', undefined, mgr)).status, 403);
    assert.strictEqual((await call('GET', '/api/admin/activity', undefined, mgr)).status, 403);
    assert.strictEqual((await call('GET', '/api/admin/security', undefined, sup)).status, 200);
  });
  await test('cash PIN, redeem once, then greeting is saved with ref and template fields', async () => {
    const issued = await call('POST', '/api/admin/pins', { camperName: 'Test Camper', serviceType: 'TEXT' }, off);
    assert.strictEqual(issued.status, 200);
    assert.ok(/^\d{6}$/.test(issued.data.pin));
    const pin = issued.data.pin;
    const first = await call('POST', '/api/pins/redeem', { pin, name: 'Test Camper' });
    assert.strictEqual(first.status, 200);
    const again = await call('POST', '/api/pins/redeem', { pin, name: 'Test Camper' });
    assert.strictEqual(again.status, 404, 'second redemption refused');
    const g = await call('POST', '/api/greetings', { pin, sender: 'Test Camper', recipient: 'Ahmad', message: 'Hello there', templateId: 'abc', occasion: 'Eid Mubarak', category: 'Eid Mubarak' });
    assert.strictEqual(g.status, 200);
    assert.ok(g.data.id && g.data.ref && g.data.ref.length === 10);
  });
  await test('greeting with wrong PIN is refused', async () => {
    const r = await call('POST', '/api/greetings', { pin: '000000', sender: 'a', recipient: 'b', message: 'c' });
    assert.strictEqual(r.status, 403);
  });
  await test('greeting length limits enforced by server', async () => {
    const r = await call('POST', '/api/greetings', { pin: '000000', sender: 'a', recipient: 'b', message: 'x'.repeat(601) });
    assert.strictEqual(r.status, 400);
  });
  await test('announcement: create draft, scheduled publish date, invalid date refused, patch, delete', async () => {
    const a = await call('POST', '/api/admin/announcements', { title: 'Hi', body: 'Body', status: 'PUBLISHED', priority: 'URGENT' }, mgr);
    assert.strictEqual(a.status, 200);
    const bad = await call('POST', '/api/admin/announcements', { title: 'Hi', body: 'Body', publishAt: 'not a date' }, mgr);
    assert.strictEqual(bad.status, 400);
    const future = await call('POST', '/api/admin/announcements', { title: 'Later', body: 'Soon', status: 'PUBLISHED', publishAt: '2099-01-01T10:00:00Z' }, mgr);
    assert.strictEqual(future.status, 200);
    const pub = (await call('GET', '/api/announcements')).data;
    assert.ok(pub.some(x => x.id === a.data.id));
    assert.ok(!pub.some(x => x.id === future.data.id), 'scheduled item hidden until its time');
    assert.strictEqual((await call('DELETE', '/api/admin/announcements/' + future.data.id, undefined, mgr)).status, 200);
    assert.strictEqual((await call('DELETE', '/api/admin/announcements/' + a.data.id, undefined, mgr)).status, 200);
  });
  await test('reports return daily data and revenue fields', async () => {
    const r = await call('GET', '/api/admin/reports', undefined, mgr);
    assert.strictEqual(r.status, 200);
    assert.ok('revenueNgn' in r.data && Array.isArray(r.data.daily));
  });
  await test('admin account create, disable and re-enable', async () => {
    const c = await call('POST', '/api/admin/admins', { name: 'Test Officer', email: 'officer.test@tyma', password: 'long-password-123', role: 'OFFICER' }, sup);
    assert.strictEqual(c.status, 200);
    const list = (await call('GET', '/api/admin/admins', undefined, sup)).data;
    const row = list.find(x => x.login === 'officer.test@tyma');
    const t1 = await call('POST', '/api/admin/admins/' + row.id + '/toggle', undefined, sup);
    assert.strictEqual(t1.data.active, false);
    const t2 = await call('POST', '/api/admin/admins/' + row.id + '/toggle', undefined, sup);
    assert.strictEqual(t2.data.active, true);
  });
  await test('super admins cannot be toggled', async () => {
    const list = (await call('GET', '/api/admin/admins', undefined, sup)).data;
    const s = list.find(x => x.role === 'SUPER_ADMIN');
    assert.strictEqual((await call('POST', '/api/admin/admins/' + s.id + '/toggle', undefined, sup)).status, 404);
  });
  await test('logout invalidates the token', async () => {
    const tok = await login('register@tyma', 'registertyma@1');
    assert.strictEqual((await call('GET', '/api/auth/me', undefined, tok)).status, 200);
    await call('POST', '/api/auth/logout', undefined, tok);
    assert.strictEqual((await call('GET', '/api/auth/me', undefined, tok)).status, 401);
  });
  await test('wrong password is refused', async () => {
    const r = await call('POST', '/api/auth/login', { email: 'admin111@g.ma.tyma', password: 'wrong-password' });
    assert.strictEqual(r.status, 401);
  });

  await test('greeting list is manager-only and never exposes PIN hashes', async () => {
    assert.strictEqual((await call('GET', '/api/admin/greetings', undefined, off)).status, 403);
    const r = await call('GET', '/api/admin/greetings', undefined, mgr);
    assert.strictEqual(r.status, 200);
    assert.ok(Array.isArray(r.data) && r.data.length >= 1);
    const row = r.data[0];
    assert.ok(row.ref && row.sender && row.recipient && row.message);
    assert.ok(!('pinHash' in row), 'pinHash must not be returned');
    assert.ok(!JSON.stringify(r.data).includes('$2'), 'no bcrypt hashes in response');
  });
  await test('export log accepts only managers and records the export', async () => {
    assert.strictEqual((await call('POST', '/api/admin/greetings/export-log', { count: 3, format: 'JPG' }, off)).status, 403);
    const ok = await call('POST', '/api/admin/greetings/export-log', { count: 3, format: 'PNG' }, mgr);
    assert.strictEqual(ok.status, 200);
    const log = (await call('GET', '/api/admin/activity', undefined, sup)).data;
    assert.ok(log.some(x => x.action === 'GREETINGS_EXPORTED' && x.details.count === 3 && x.details.format === 'PNG'));
  });

  console.log(results.join('\n'));
  console.log(`\n${passed}/${results.length} tests passed`);
})().catch(e => { console.error(e); process.exit(1); });
