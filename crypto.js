/* =========================================================
   crypto.js — تشفير البيانات الطبية والصور قبل ما تطلع من الجهاز
   AES-GCM 256، والمفتاح مأخوذ من كلمة سر التشفير (PBKDF2, 310000 دورة).
   المفتاح ما بينبعت لأي مكان، وبينحفظ على الجهاز بشكل ما بينقرا (non-extractable).
   ========================================================= */
const Crypt = (() => {
  const te = new TextEncoder(), td = new TextDecoder();
  let key = null;

  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function derive(pass, saltB64) {
    const base = await crypto.subtle.importKey('raw', te.encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: unb64(saltB64), iterations: 310000, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encBytes(u8) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, u8));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return out;
  }
  async function decBytes(u8) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8.subarray(0, 12) }, key, u8.subarray(12)));
  }

  return {
    derive, encBytes, decBytes,
    newSalt: () => b64(crypto.getRandomValues(new Uint8Array(16))),
    setKey: k => { key = k; },
    getKey: () => key,
    encJSON: async o => b64(await encBytes(te.encode(JSON.stringify(o)))),
    decJSON: async s => JSON.parse(td.decode(await decBytes(unb64(s)))),
  };
})();
