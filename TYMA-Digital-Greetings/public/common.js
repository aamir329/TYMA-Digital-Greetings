// Shared helpers for the public site and the administrator portal.
(function () {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tokenKey = 'tymaAdminToken';

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    const token = localStorage.getItem(tokenKey);
    if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // Fill {recipient}, {sender} and {name} placeholders in template text.
  function fillTemplate(text, values) {
    return String(text ?? '')
      .replace(/\{recipient\}|\{name\}/g, values.recipient || 'Friend')
      .replace(/\{sender\}/g, values.sender || 'Your friend');
  }

  // Offline queue (IndexedDB) for receipt submissions and admin drafts.
  function dbOpen() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('tyma-offline-v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function offlineSave(type, payload) {
    const db = await dbOpen();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('queue', 'readwrite');
      tx.objectStore('queue').add({ type, payload, createdAt: Date.now() });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }
  async function syncOffline() {
    if (!navigator.onLine) return;
    const db = await dbOpen();
    const items = await new Promise((resolve, reject) => {
      const r = db.transaction('queue').objectStore('queue').getAll();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    for (const item of items) {
      try {
        if (item.type === 'receipt') {
          const fd = new FormData();
          for (const [k, v] of Object.entries(item.payload)) if (v !== null && v !== undefined) fd.append(k, v);
          const r = await fetch('/api/receipts', { method: 'POST', body: fd });
          if (!r.ok) throw new Error('Receipt sync failed');
        } else {
          const path = item.type === 'announcement' ? '/api/admin/announcements' : '/api/admin/templates';
          await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.payload) });
        }
        await new Promise(resolve => {
          const tx = db.transaction('queue', 'readwrite');
          tx.objectStore('queue').delete(item.id);
          tx.oncomplete = resolve;
        });
      } catch (e) {
        console.warn('Offline sync paused:', e.message);
        break;
      }
    }
  }

  window.Tyma = { api, esc, fillTemplate, offlineSave, syncOffline, tokenKey };
})();
