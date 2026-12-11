/* =========================================================
   sync.js — تسجيل الدخول والمزامنة مع Supabase (بدون مكتبات خارجية)
   الفكرة: كل جهاز عندو نسخة محلية. التعديلات بتنعلّم _dirty وبتنبعت،
   وبعدين منجيب كل شي تغيّر بالسيرفر من آخر مرة. آخر تعديل بيربح.
   ========================================================= */
const Sync = (() => {
  const cfg = window.SYNC_CONFIG || {};
  const enabled = !!(cfg.url && cfg.anonKey);
  const base = (cfg.url || '').replace(/\/+$/, '');
  const ls = {
    get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  };
  let session = ls.get('sb_session');
  let profile = ls.get('sb_profile');
  let busy = false, again = false, timer = null, debounce = null;
  let state = { status: 'idle', error: '', last: ls.get('sb_lastSync') };
  const listeners = new Set();
  const emit = () => listeners.forEach(f => f(state));
  const setState = s => { state = { ...state, ...s }; emit(); };

  /* ---------- الطلبات ---------- */
  async function auth(grant, body) {
    const r = await fetch(`${base}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST', headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.msg || j.error || 'auth'); e.status = r.status; throw e; }
    session = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, uid: j.user.id, email: j.user.email };
    ls.set('sb_session', session);
  }
  async function token() {
    if (!session) throw new Error('no_session');
    if (Date.now() > session.exp - 60000) {
      try { await auth('refresh_token', { refresh_token: session.refresh }); }
      catch (e) { if (e.status === 400 || e.status === 401) { session = null; ls.set('sb_session', null); api.onSignedOut?.(); } throw e; }
    }
    return session.access;
  }
  async function req(path, opt = {}) {
    const r = await fetch(base + path, { ...opt, headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + await token(), ...(opt.headers || {}) } });
    if (!r.ok) { const e = new Error(`${r.status} ${await r.text()}`); e.status = r.status; throw e; }
    return r;
  }
  const getJSON = async path => (await req('/rest/v1/' + path)).json();
  const rpc = async (fn, args = {}) => {
    const r = await req('/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  async function upsert(table, rows) {
    for (let i = 0; i < rows.length; i += 200)
      await req('/rest/v1/' + table, {
        method: 'POST', body: JSON.stringify(rows.slice(i, i + 200)),
        headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      });
  }
  const patch = (table, ids, body) => req(`/rest/v1/${table}?id=in.(${ids.map(encodeURIComponent).join(',')})`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(body),
  });

  /* ---------- تحويل بين الشكل المحلي وشكل السيرفر ---------- */
  const isOwner = () => profile?.role === 'owner';
  const TABLE = { clinics: 'clinics', patients: 'patients', appts: 'appointments', visits: 'visits', images: 'images' };
  const stores = () => isOwner() ? DB.SYNCED : ['clinics', 'patients', 'appts', 'visits', 'images'];
  const pushable = s => isOwner() || s === 'patients' || s === 'appts' || s === 'visits' || s === 'images';
  const PATIENT_SECRET = ['dob', 'startDate', 'dx', 'diagnosis', 'treatment'];

  async function toRemote(s, r) {
    const common = { id: r.id, client_ts: r.updatedAt || 0, deleted: false };
    switch (s) {
      case 'clinics': return { ...common, name: r.name, color: r.color, ord: r.order ?? 0, msg: r.msg || null, doc_phone: r.docPhone || null };
      case 'patients': {
        const row = { ...common, clinic_id: r.clinicId, name: r.name, phone: r.phone || '', created_at: r.createdAt || 0,
          tx_type: r.txType || null, cost_syp: r.costSYP || null, cost_usd: r.costUSD || null };
        if (isOwner()) row.enc = await Crypt.encJSON(Object.fromEntries(PATIENT_SECRET.map(k => [k, r[k] ?? null])));
        else delete row.deleted;
        return row;
      }
      case 'appts': return { ...common, patient_id: r.patientId, clinic_id: r.clinicId, date: r.date || null, time: r.time || null, reminded_at: r.remindedAt || null, tbd: !!r.tbd, status: r.status || 'scheduled', visit_id: r.visitId || null };
      case 'visits': {
        const clinicId = r.clinicId || (await DB.get('patients', r.patientId))?.clinicId || null;
        const pub = { date: r.date, treatment: r.treatment, notes: r.notes, nextRequired: r.nextRequired, paidSYP: r.paidSYP, paidUSD: r.paidUSD, rate: r.rate, nextDate: r.nextDate, nextTime: r.nextTime, nextTBD: r.nextTBD, createdAt: r.createdAt };
        const row = { ...common, patient_id: r.patientId, clinic_id: clinicId, pub };
        if (!isOwner()) delete row.deleted;
        return row;
      }
      case 'images': {
        let clinicId = r.clinicId;
        if (!clinicId) {   // الصورة مربوطة بمريض أو بجلسة: منعرف العيادة منهن
          const pat = (await DB.get('patients', r.ownerId)) || (await DB.get('patients', (await DB.get('visits', r.ownerId))?.patientId));
          clinicId = pat?.clinicId || null;
        }
        const row = { ...common, owner_id: r.ownerId, kind: r.kind, created_at: r.createdAt, clinic_id: clinicId, plain: !!r.plain };
        if (!isOwner()) delete row.deleted;
        return row;
      }
    }
  }
  async function fromRemote(s, row, existing) {
    const meta = { id: row.id, updatedAt: Number(row.client_ts) || 0 };
    switch (s) {
      case 'clinics': return { ...meta, name: row.name, color: row.color, order: row.ord, msg: row.msg || '', docPhone: row.doc_phone || '' };
      case 'patients': {
        const secret = isOwner() && row.enc ? await Crypt.decJSON(row.enc) : {};
        return { ...(existing || {}), ...meta, clinicId: row.clinic_id, name: row.name, phone: row.phone || '', createdAt: Number(row.created_at) || Date.now(),
          txType: row.tx_type || '', costSYP: Number(row.cost_syp) || 0, costUSD: Number(row.cost_usd) || 0, ...secret };
      }
      case 'appts': return { ...meta, patientId: row.patient_id, clinicId: row.clinic_id, date: row.date || '', time: row.time || '', remindedAt: Number(row.reminded_at) || 0, tbd: row.tbd, status: row.status, visitId: row.visit_id || '' };
      case 'visits': return { ...meta, patientId: row.patient_id, clinicId: row.clinic_id || '', ...(row.pub || (row.enc ? await Crypt.decJSON(row.enc) : {})) };
      case 'images': {
        if (existing?.blob) return { ...existing, ...meta };
        const enc = new Uint8Array(await (await req(`/storage/v1/object/authenticated/images/${row.id}`)).arrayBuffer());
        return { ...meta, ownerId: row.owner_id, kind: row.kind, createdAt: Number(row.created_at), clinicId: row.clinic_id || '', plain: !!row.plain, blob: new Blob([row.plain ? enc : await Crypt.decBytes(enc)], { type: 'image/jpeg' }) };
      }
    }
  }

  /* ---------- الإرسال ---------- */
  async function push() {
    for (const s of stores().filter(pushable)) {
      const dirty = (await DB.all(s)).filter(r => r._dirty);
      if (!dirty.length) continue;
      await upsert(TABLE[s], await Promise.all(dirty.map(r => toRemote(s, r))));
      if (s === 'images') {   // السطر أول (صلاحيات الرفع بتعتمد عليه)، وبعدين الملف
        for (const im of dirty) {
          const bytes = new Uint8Array(await im.blob.arrayBuffer());
          const body = im.plain ? bytes : await Crypt.encBytes(bytes);   // صور العيادة بدون تشفير
          await req(`/storage/v1/object/images/${im.id}`, { method: 'POST', headers: { 'x-upsert': 'true', 'Content-Type': 'application/octet-stream' }, body });
        }
      }
      for (const r of dirty) {           // إذا ما تعدّل من جديد أثناء الإرسال، منشيل العلامة
        const cur = await DB.get(s, r.id);
        if (cur && cur.updatedAt === r.updatedAt) { delete cur._dirty; await DB.put(s, cur); }
      }
    }
    const tombs = await DB.all('tombs');
    for (const s of DB.SYNCED) {
      const ts = tombs.filter(t => t.store === s);
      if (!ts.length) continue;
      if (pushable(s) && !(!isOwner() && (s === 'patients' || s === 'visits' || s === 'images'))) {
        await patch(TABLE[s], ts.map(t => t.rid), { deleted: true, client_ts: Date.now() });
        if (s === 'images') await req('/storage/v1/object/images', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: ts.map(t => t.rid) }) });
      }
      for (const t of ts) await DB.del('tombs', t.id);
    }
  }

  /* ---------- الاستقبال ---------- */
  async function pull() {
    let changed = false;
    for (const s of stores()) {
      const key = 'pull_' + s;
      let since = await DB.metaGet(key) || '1970-01-01T00:00:00Z';
      let failed = false;   // إذا فشل شي (متل تنزيل صورة)، منرجع منجربه بالمرة الجاية
      const from = new Date(new Date(since).getTime() - 120000).toISOString(); // تداخل دقيقتين للأمان
      for (let offset = 0; ; offset += 500) {
        const rows = await getJSON(`${TABLE[s]}?select=*&updated_at=gte.${encodeURIComponent(from)}&order=updated_at.asc,id.asc&limit=500&offset=${offset}`);
        for (const row of rows) {
          const existing = await DB.get(s, row.id);
          if (!failed && row.updated_at > since) since = row.updated_at;
          if (existing?._dirty && existing.updatedAt > Number(row.client_ts)) continue; // تعديلي أحدث
          if (row.deleted) { if (existing) { await DB.del(s, row.id); changed = true; } continue; }
          if (existing && !existing._dirty && existing.updatedAt === Number(row.client_ts) && s !== 'patients') continue;
          try { await DB.put(s, await fromRemote(s, row, existing)); changed = true; }
          catch (e) { console.warn('sync: skipped', s, row.id, e); failed = true; }
        }
        if (rows.length < 500) break;
      }
      await DB.metaSet(key, since);
    }
    return changed;
  }

  /* ---------- التشغيل ---------- */
  async function syncNow() {
    if (!enabled || !session || !profile) return;
    if (isOwner() && !Crypt.getKey()) return;
    if (busy) { again = true; return; }
    if (!navigator.onLine) { setState({ status: 'offline' }); return; }
    busy = true; setState({ status: 'syncing', error: '' });
    try {
      await push();
      const changed = await pull();
      state.last = new Date().toISOString(); ls.set('sb_lastSync', state.last);
      setState({ status: 'ok' });
      if (changed) api.onPulled?.();
    } catch (e) {
      console.warn('sync failed', e);
      setState({ status: navigator.onLine ? 'error' : 'offline', error: String(e.message || e) });
    } finally {
      busy = false;
      if (again) { again = false; setTimeout(syncNow, 500); }
    }
  }
  function start() {
    clearInterval(timer);
    timer = setInterval(syncNow, 60000);
    addEventListener('online', syncNow);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
    DB.onChange = () => { clearTimeout(debounce); debounce = setTimeout(syncNow, 2500); };
    syncNow();
  }

  /* ---------- الحسابات ---------- */
  async function login(email, password) {
    await auth('password', { email: email.trim(), password });
    const rows = await getJSON(`profiles?user_id=eq.${session.uid}&select=role,clinic_id`);
    if (!rows.length) { session = null; ls.set('sb_session', null); throw new Error('no_profile'); }
    profile = rows[0]; ls.set('sb_profile', profile);
  }
  async function refreshProfile() {
    try {
      const rows = await getJSON(`profiles?user_id=eq.${session.uid}&select=role,clinic_id`);
      if (!rows.length) return 'revoked';
      if (rows[0].role !== profile.role || rows[0].clinic_id !== profile.clinic_id) { profile = rows[0]; ls.set('sb_profile', profile); return 'changed'; }
    } catch { }
    return 'same';
  }
  async function logout() {
    try { if (session) await req('/auth/v1/logout', { method: 'POST' }); } catch { }
    session = null; profile = null; Crypt.setKey(null);
    ['sb_session', 'sb_profile', 'sb_lastSync'].forEach(k => ls.set(k, null));
    for (const s of [...DB.SYNCED, 'meta', 'tombs']) await DB.clear(s);
  }

  /* كلمة سر التشفير (للطبيب بس) */
  async function hasEncryptionSetup() { return (await getJSON('owner_settings?id=eq.1&select=id')).length > 0; }
  async function unlock(pass) {
    const rows = await getJSON('owner_settings?id=eq.1&select=salt,verifier');
    let k;
    if (!rows.length) {
      const salt = Crypt.newSalt();
      k = await Crypt.derive(pass, salt); Crypt.setKey(k);
      await upsert('owner_settings', [{ id: 1, salt, verifier: await Crypt.encJSON({ ok: 'clinics' }) }]);
    } else {
      k = await Crypt.derive(pass, rows[0].salt); Crypt.setKey(k);
      try { await Crypt.decJSON(rows[0].verifier); } catch { Crypt.setKey(null); throw new Error('wrong_pass'); }
    }
    await DB.metaSet('cryptoKey', k);
  }
  async function loadKey() { const k = await DB.metaGet('cryptoKey'); if (k) Crypt.setKey(k); return !!k; }
  async function countDirty() {
    let n = (await DB.all('tombs')).length;
    for (const s of DB.SYNCED) n += (await DB.all(s)).filter(r => r._dirty).length;
    return n;
  }

  const api = {
    enabled, start, syncNow, login, logout, unlock, loadKey, hasEncryptionSetup, refreshProfile, countDirty, rpc,
    pull: async () => { await pull(); },
    get session() { return session; },
    get profile() { return profile; },
    get state() { return state; },
    isOwner, isStaff: () => profile?.role === 'staff',
    subscribe: f => { listeners.add(f); f(state); return () => listeners.delete(f); },
    onPulled: null, onSignedOut: null,
  };
  return api;
})();



