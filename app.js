/* =========================================================
   app.js — الشاشات والأزرار
   العناوين:  #/c/<id> = صفحة العيادة   |   #/p/<id> = ملف المريض
   الأوضاع:  local = بدون مزامنة | owner = الطبيب (كل شي) | staff = العيادة (مواعيد بس)
   ========================================================= */

/* رقم النسخة: لازم يطابق VERSION بملف sw.js (بيتكبّر الاتنين سوا عند كل تعديل) */
const APP_VERSION = 'v19';
async function versionLine() {
  let cached = '';
  try { cached = ((await caches.keys()).find(k => k.startsWith('clinics-')) || '').replace('clinics-', ''); } catch { }
  const stale = cached && cached !== APP_VERSION;
  return `<p class="ver">رقم النسخة: <b dir="ltr">${APP_VERSION}</b>${stale ? ` <span class="badge tbd">في نسخة أحدث (${esc(cached)}): سكّر التطبيق وافتحو مرتين</span>` : ''}</p>`;
}

const COLORS = ['#0f766e', '#1d4ed8', '#7c3aed', '#be185d', '#b45309', '#15803d', '#0e7490', '#9333ea', '#c2410c', '#4d7c0f'];
/* خيارات التشخيص — فيك تعدّل الأسماء أو تزيد خيارات من هون */
const DX = [
  { key: 'skeletal', label: 'الصنف الهيكلي', options: ['أول', 'ثاني', 'ثالث'] },
  { key: 'growth', label: 'نموذج النمو', options: ['عمودي', 'طبيعي', 'أفقي'] },
  { key: 'overbite', label: 'التغطية', options: ['مفتوحة', 'حد لحد', 'ضحلة', 'طبيعية', 'عميقة', 'مغطية'] },
  { key: 'overjet', label: 'البروز', options: ['معكوسة', 'حد لحد', 'طبيعية', 'زائدة'] },
];
/* أسماء العيادات الافتراضية (بالترتيب). بتنطبق مرة وحدة على التطبيق، وبعدها التعديل من الإعدادات */
const CLINIC_NAMES = ['BIANCO', 'MH', 'Mudar clinic', 'Alamal', 'Razan clinic', 'Yally Clinic', 'Amory Clinic', 'Your Clinic', 'قدسيا التخصيصية', 'Taleb Clinic'];
/* نوع المعالجة (نفس الأرشيف) */
const TX_TYPES = { removable: 'متحرك', functional: 'وظيفي', fixed: 'ثابت' };
const CURRENCIES = [['SYP', 'ليرة سورية جديدة'], ['USD', 'دولار']];

/* ---------- المدفوعات (ليرة + دولار، الباقي لكل عملة لحالها) ---------- */
function parseMoney(txt) {
  const s = String(txt || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/٫/g, '.').replace(/[\s,،٬]/g, '');
  if (!s) return 0;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}
const fmtMoney = (n, cur) => n.toLocaleString('en-US') + ' ' + (cur === 'USD' ? '$' : 'ل.س جديدة');
function paidTotals(visits) {
  const sum = cur => Math.round(visits.reduce((n, v) => n + (v['paid' + cur] || 0), 0) * 100) / 100;
  return { SYP: sum('SYP'), USD: sum('USD') };
}
const moneyText = o => CURRENCIES.filter(([c]) => o[c]).map(([c]) => fmtMoney(o[c], c)).join(' + ');
function remaining(p, paid) {
  const out = {};
  for (const [c] of CURRENCIES) if (p['cost' + c]) out[c] = Math.round((p['cost' + c] - paid[c]) * 100) / 100;
  return out;
}
/* ---------- سعر الصرف: ليرة (جديدة) مقابل 1$ ، بيتسجّل مع كل دفعة بالليرة بيوم تسجيلها ---------- */
const RATE_MIN = 20, RATE_MAX = 1000;   // سعر الليرة الجديدة بس. رقم بالآلاف = سعر القديمة (غلط)
const validRate = n => Number.isFinite(n) && n >= RATE_MIN && n <= RATE_MAX;
/* مصدر السعر: موقع الليرة اليوم فقط. الموقع ما بيسمح للتطبيق يقرا منو مباشرة، فالطبيب بيكتب السعر بإيدو
   (بيفتح الموقع من رابط جنب الخانة). آخر سعر انكتب بيتحفظ، وبيتقترح بس إذا انكتب اليوم نفسو. */
const RATE_SITE = 'https://www.sp-today.com/';
const cachedRate = () => { try { const c = JSON.parse(store.get('rateCache')); return validRate(c?.v) ? c : null; } catch { return null; } };
const saveRate = n => store.set('rateCache', JSON.stringify({ v: n, day: todayStr() }));
const todayRate = () => { const c = cachedRate(); return c && c.day === todayStr() ? c.v : null; };
/* الدفعات بالدولار: دولار + (ليرة ÷ سعر يوم الدفعة). الدفعات القديمة بالليرة بدون سعر بتنحسب لحالها */
function usdPaid(visits) {
  let usd = 0, noRate = 0, syp = 0, sypUsd = 0;
  for (const v of visits) {
    usd += v.paidUSD || 0;
    if (v.paidSYP) { if (validRate(v.rate)) { const x = v.paidSYP / v.rate; usd += x; sypUsd += x; syp += v.paidSYP; } else noRate += v.paidSYP; }
  }
  const r2 = n => Math.round(n * 100) / 100;
  return { usd: r2(usd), noRate, syp, sypUsd: r2(sypUsd) };
}
/* إذا المطلوب بالدولار: الحساب كله بالدولار. المطلوب بالليرة بس: الحساب القديم (لكل عملة لحالها) */
const usdMode = p => (p.costUSD || 0) > 0;
function usdSummary(p, visits) {
  const paid = usdPaid(visits);
  const lastRate = visits.find(v => validRate(v.rate))?.rate || cachedRate()?.v || 0;   // الجلسات مرتبة من الأحدث
  const costSypUsd = p.costSYP && lastRate ? Math.round(p.costSYP / lastRate * 100) / 100 : 0;
  const required = Math.round((p.costUSD + costSypUsd) * 100) / 100;
  return { ...paid, required, left: Math.round((required - paid.usd) * 100) / 100, costSypUsd, lastRate };
}
/* بيقرا الخانات من الفورم وبيحطها على obj. false إذا المكتوب مو رقم */
function readMoney(f, prefix, obj) {
  const vals = CURRENCIES.map(([c]) => [prefix + c, parseMoney(f[prefix + c].value)]);
  if (vals.some(([, v]) => v === null)) { alert('المبلغ لازم يكون رقم'); return false; }
  for (const [k, v] of vals) if (v) obj[k] = v; else delete obj[k];
  return true;
}
const moneyInputs = (prefix, obj = {}) => '<div class="row2">' + CURRENCIES.map(([c, name]) =>
  `<label class="field"><span>${name}</span><input type="text" inputmode="decimal" dir="ltr" autocomplete="off" name="${prefix}${c}" placeholder="0" value="${esc(obj[prefix + c] || '')}"></label>`).join('') + '</div>';
const fmtT = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`; };
/* ---------- تذكير واتساب (رسالة وحدة للكل، بتتعدّل من الإعدادات) ---------- */
const WA_COUNTRY = '963';   // رمز سوريا: للأرقام اللي بتبدأ بـ 0
const WA_VARS = ['الاسم', 'التاريخ', 'الساعة', 'العيادة'];
const WA_DEFAULT = 'مرحباً {الاسم} 🌷\nتذكير بموعدك بـ {العيادة} يوم {التاريخ} الساعة {الساعة}.\nإذا ما بتقدر تحضر خبّرنا لنغيّر الموعد. شكراً لك.';
const REMIND_DAYS = 7;   // التذكير بيبلّش لما يضل أسبوع أو أقل على الموعد
const DOC_NAME = 'د. محمد';
const DOC_PHONE_DEFAULT = '0952377614';   // رقم الواتساب اللي بتوصلو إشعارات العيادات (بيتعدّل من الإعدادات)
const docPhone = () => clinics.find(c => c.docPhone)?.docPhone || DOC_PHONE_DEFAULT;
const inWeek = n => n.kind === 'date' && n.days <= REMIND_DAYS;
/* رسالة ثابتة لد. محمد: مواعيد تاريخ معين بهالعيادة */
function docMessage(date, list, clinicName) {
  const lines = list.map((r, i) => `${i + 1}. ${r.p.name}${r.n.time ? ' — ' + fmtT(r.n.time) : ''}`).join('\n');
  return `مرحبا ${DOC_NAME} 👋\nبحب أذكرك بمواعيدنا بتاريخ ${fmtShort(date)} (${clinicName}).\nالمواعيد هي المرضى المسجلين دورهم:\n${lines}`;
}
function notifyDoctor(date, list, clinicName) {
  const ph = waPhone(docPhone());
  if (!ph) return alert('رقم الدكتور مو مضبوط. ينضبط من الإعدادات.');
  window.open(`https://wa.me/${ph}?text=${encodeURIComponent(docMessage(date, list, clinicName))}`, '_blank', 'noopener');
}
const waTemplate = () => clinics.find(c => c.msg)?.msg || WA_DEFAULT;
function waText(tpl, p, n) {
  if (!n.time) tpl = tpl.replace(/\s*الساعة\s*\{الساعة\}/g, '');
  const vals = { 'الاسم': p.name, 'التاريخ': fmtShort(n.date), 'الساعة': fmtT(n.time), 'العيادة': clinicById(p.clinicId)?.name || '' };
  return tpl.replace(/\{([^{}]+)\}/g, (m, k) => k in vals ? vals[k] : m);
}
function waPhone(raw) {
  let d = String(raw || '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = WA_COUNTRY + d.slice(1);
  return d.length >= 9 ? d : '';
}
const canRemind = (p, n) => !!waPhone(p?.phone) && ['date', 'today', 'late'].includes(n.kind) && !!n.date;
async function remind(p, n) {
  const ph = waPhone(p.phone);
  if (!ph) return toast('ما في رقم صحيح للمريض');
  window.open(`https://wa.me/${ph}?text=${encodeURIComponent(waText(waTemplate(), p, n))}`, '_blank', 'noopener');
  if (n.appt) { n.appt.remindedAt = Date.now(); await DB.save('appts', n.appt); route(); }   // علّمو: انبعت التذكير
}
const apptKey =a => (a.date || '') + ' ' + (a.time || '99:99');

/* أزرار الموعد السريعة (بالأيام) */
const QUICK = [[7, 'أسبوع'], [14, 'أسبوعين'], [21, '3 أسابيع'], [28, '4 أسابيع'], [42, '6 أسابيع']];
const IMG_MAX = 1800;      // أقصى عرض/ارتفاع للصورة بعد الضغط (بكسل)
const IMG_QUALITY = 0.85;  // جودة JPEG

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { } },
};
const ICON = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M18 15l-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  prev: '<svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
};

/* ---------- التواريخ ---------- */
const DFMT = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const DFMT_SHORT = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayStr = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtD = s => s ? DFMT.format(parseD(s)) : '';
const fmtShort = s => s ? DFMT_SHORT.format(parseD(s)) : '';
const daysFromToday = s => Math.round((parseD(s) - parseD(todayStr())) / 864e5);
function ageText(dob) {
  if (!dob) return '';
  const b = parseD(dob), t = new Date();
  let m = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
  if (t.getDate() < b.getDate()) m--;
  if (m < 0) return '';
  const y = Math.floor(m / 12), r = m % 12;
  if (y === 0) return `${r} شهر`;
  return r ? `${y} سنة و${r} شهر` : `${y} سنة`;
}
function durationText(start) {
  if (!start) return '';
  const d = daysFromToday(start) * -1;
  if (d < 0) return 'لم تبدأ بعد';
  if (d === 0) return 'اليوم';
  if (d < 31) return `منذ ${d} يوم`;
  const m = Math.floor(d / 30.44);
  if (m < 12) return `منذ ${m} شهر`;
  const y = Math.floor(m / 12), r = m % 12;
  return `منذ ${y} سنة${r ? ` و${r} شهر` : ''}`;
}

/* ---------- الحالة ---------- */
let mode = 'local';
let clinics = [];
let urls = [];            // روابط الصور المؤقتة (لتنظيف الذاكرة)
let clinicTab = 'appts';
let pendingRender = false;
const blobUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
const clinicById = id => clinics.find(c => c.id === id);
const isStaff = () => mode === 'staff';

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2400);
}

/* ---------- المواعيد ---------- */
/* الموعد الحالي = الموعد "المحجوز" (scheduled). المحدد بتاريخ قبل "يحدد لاحقاً" */
function currentAppt(appts) {
  return appts.filter(a => a.status === 'scheduled')
    .sort((a, b) => (!!a.tbd - !!b.tbd) || apptKey(a).localeCompare(apptKey(b)))[0];
}
function nextOf(appts, hasHistory) {
  const a = currentAppt(appts);
  if (!a) {
    const last = [...appts].sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0))[0];
    if (last?.status === 'missed') return { kind: 'missed', date: last.date, appt: last };
    return { kind: hasHistory || appts.length ? 'none' : 'new' };
  }
  if (a.tbd || !a.date) return { kind: 'tbd', appt: a };
  const d = daysFromToday(a.date);
  return { kind: d < 0 ? 'late' : d === 0 ? 'today' : 'date', date: a.date, time: a.time || '', days: d, appt: a };
}
function nextBadge(n) {
  const t = n.time ? ' · ' + fmtT(n.time) : '';
  switch (n.kind) {
    case 'late': return `<span class="badge late">متأخر ${-n.days} يوم · ${fmtShort(n.date)}${t}</span>`;
    case 'today': return `<span class="badge today">موعده اليوم${t}</span>`;
    case 'date': return `<span class="badge">${n.days === 1 ? 'بكرا' : fmtShort(n.date)}${t}</span>`;
    case 'tbd': return `<span class="badge tbd">يحدد لاحقاً</span>`;
    case 'missed': return `<span class="badge late">ما حضر${n.date ? ' · ' + fmtShort(n.date) : ''}</span>`;
    case 'none': return `<span class="badge none">بدون موعد</span>`;
    default: return `<span class="badge none">جديد</span>`;
  }
}
async function apptsByPatient() {
  const m = {};
  for (const a of await DB.all('appts')) (m[a.patientId] ||= []).push(a);
  return m;
}

/* اختيار الموعد القادم (مستعمل بنافذة الجلسة ونافذة الموعد) */
function nextPicker(selected, dateVal, withNone, timeVal) {
  return `
    <div class="radios">
      <label><input type="radio" name="mode" value="date" ${selected === 'date' ? 'checked' : ''}> تاريخ محدد</label>
      <label><input type="radio" name="mode" value="tbd" ${selected === 'tbd' ? 'checked' : ''}> يحدد لاحقاً</label>
      ${withNone ? `<label><input type="radio" name="mode" value="none" ${selected === 'none' ? 'checked' : ''}> بدون موعد</label>` : ''}
    </div>
    <div class="radios quick">${QUICK.map(([d, t]) => `<label data-d="${d}">+${t}</label>`).join('')}</div>
    <div class="row2 when">
      <input type="date" name="nextDate" class="date-input" value="${esc(dateVal)}">
      <input type="time" name="nextTime" class="date-input" value="${esc(timeVal || '')}" aria-label="الساعة">
    </div>`;
}
function wireNextPicker(f, baseDate) {
  const sync = () => { $('.when', f).hidden = $('.quick', f).hidden = f.mode.value !== 'date'; };
  $$('[name=mode]', f).forEach(r => r.onchange = sync); sync();
  $$('.quick label', f).forEach(l => l.onclick = () => {
    const d = parseD(baseDate() || todayStr()); d.setDate(d.getDate() + +l.dataset.d);
    f.nextDate.value = ymd(d);
  });
}

/* ---------- الصور ---------- */
/* صور الآيفون (HEIC): المتصفحات ما عدا سفاري ما بتقراها. منحمّل المحوّل (heic2any) وقت الحاجة بس */
const isHeic = f => /hei[cf]/i.test(f.type || '') || /\.hei[cf]$/i.test(f.name || '');
let heicLoader;
function loadHeic() {
  return heicLoader ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'heic2any.js'; s.onload = () => res(window.heic2any); s.onerror = () => { heicLoader = null; rej(new Error('heic-lib')); };
    document.head.appendChild(s);
  });
}
async function heicToJpeg(file) {
  const conv = await loadHeic();
  const out = await conv({ blob: file, toType: 'image/jpeg', quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}
async function compress(file) {
  try {
    let src = file;
    if (isHeic(file)) {
      try { await createImageBitmap(file); }   // سفاري بيقراها مباشرة
      catch { toast('عم يحوّل صورة الآيفون…'); src = await heicToJpeg(file); }
    }
    const bmp = await createImageBitmap(src, { imageOrientation: 'from-image' });
    const s = Math.min(1, IMG_MAX / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', IMG_QUALITY));
  } catch { return null; }   // المتصفح ما قدر يقرا الصورة (غالباً HEIC من الآيفون على الويندوز)
}
async function saveImages(files, ownerId, kind) {
  let bad = 0;
  for (const f of files) {
    const blob = await compress(f);
    if (!blob) { bad++; continue; }
    await DB.save('images', { id: DB.uid(), ownerId, kind, blob, createdAt: Date.now(), ...(isStaff() ? { plain: true, clinicId: Sync.profile.clinic_id } : {}) });
  }
  if (bad) alert(`${bad} صورة ما انحفظت: صيغتها ما بيقرأها هالمتصفح (غالباً HEIC، صيغة الآيفون).\nالحل: ارفعها من الآيفون نفسو (بيحوّلها لحالو)، أو حوّلها لـ JPG قبل الرفع.`);
  return bad;
}
const imagesOf = async (ownerId, kind) =>
  (await DB.by('images', 'ownerId', ownerId)).filter(i => !kind || i.kind === kind).sort((a, b) => a.createdAt - b.createdAt);

function pickFiles(multiple = true) {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'image/*'; i.multiple = multiple;
    i.onchange = () => res([...i.files]);
    i.click();
  });
}

/* ---------- تنزيل كل صور المريض: ملف ZIP (مجلد باسم المريض، ومجلد فرعي لكل جلسة) ---------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
/* ZIP بدون ضغط (الصور JPEG أصلاً مضغوطة). أسماء الملفات UTF-8 فبتطلع عربي سليم */
async function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const dt = new Date(), dosTime = (dt.getHours() << 11) | (dt.getMinutes() << 5) | (dt.getSeconds() >> 1), dosDate = ((dt.getFullYear() - 1980) << 9) | ((dt.getMonth() + 1) << 5) | dt.getDate();
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer()), name = enc.encode(f.name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(h.buffer, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(c.buffer, name);
    offset += 30 + name.length + data.length;
  }
  const csize = central.reduce((n, p) => n + (p.byteLength ?? p.length), 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
}
const safeName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
async function downloadAllImages(p, loose, visits, vImgs) {
  const folder = safeName(p.name) || 'مريض';
  const files = [];
  [...loose].sort((a, b) => a.createdAt - b.createdAt).forEach((im, i) => files.push({ name: `${folder}/صورة ${i + 1} (${ymd(new Date(im.createdAt))}).jpg`, blob: im.blob }));
  const used = {};
  for (const v of [...visits].sort((a, b) => a.date.localeCompare(b.date))) {
    const list = vImgs[v.id] || [];
    if (!list.length) continue;
    let sub = `جلسة ${v.date}`; used[sub] = (used[sub] || 0) + 1;
    if (used[sub] > 1) sub += ` (${used[sub]})`;
    list.forEach((im, i) => files.push({ name: `${folder}/${sub}/صورة ${i + 1}.jpg`, blob: im.blob }));
  }
  if (!files.length) return toast('ما في صور للتنزيل');
  toast(`عم يجهّز ${files.length} صورة…`);
  const zip = await makeZip(files);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(zip); a.download = `${folder}.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('تم: ملف ' + folder + '.zip');
}

/* ---------- عارض الصور ---------- */
function openLightbox(list, index, onDeleted) {
  const lb = $('#lightbox');
  const show = () => {
    const im = list[index];
    lb.innerHTML = `
      <div class="lb-top">
        <button class="icon-btn" data-x aria-label="إغلاق">${ICON.close}</button>
        <span>${index + 1} / ${list.length} · ${fmtD(ymd(new Date(im.createdAt)))}</span>
        <button class="btn small" data-dl>⬇ تنزيل</button>
        ${isStaff() ? '<span></span>' : `<button class="btn small" data-del>${ICON.trash} حذف</button>`}
      </div>
      <div class="lb-img">
        <img src="${blobUrl(im.blob)}" alt="">
        ${list.length > 1 ? `<button class="nav prev" data-p>${ICON.prev}</button><button class="nav next" data-n>${ICON.next}</button>` : ''}
      </div>`;
  };
  const close = () => { lb.hidden = true; document.removeEventListener('keydown', key); afterOverlay(); };
  const move = d => { index = (index + d + list.length) % list.length; show(); };
  const key = e => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') move(1); if (e.key === 'ArrowRight') move(-1); };
  lb.onclick = async e => {
    if (e.target.closest('[data-x]') || e.target.classList.contains('lb-img')) close();
    else if (e.target.closest('[data-p]')) move(-1);
    else if (e.target.closest('[data-n]')) move(1);
    else if (e.target.closest('[data-dl]')) {
      const im = list[index], a = document.createElement('a');
      a.href = URL.createObjectURL(im.blob);
      a.download = `صورة-${ymd(new Date(im.createdAt))}-${index + 1}.jpg`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    else if (e.target.closest('[data-del]')) {
      if (isStaff() || !confirm('حذف هالصورة؟')) return;
      await DB.remove('images', list[index].id);
      list.splice(index, 1);
      if (!list.length) close(); else { index = Math.min(index, list.length - 1); show(); }
      onDeleted?.();
    }
  };
  document.addEventListener('keydown', key);
  show(); lb.hidden = false;
}

/* ---------- النوافذ ---------- */
function openModal(html) {
  $('#sheet').innerHTML = html;
  $('#modal').hidden = false;
  const first = $('#sheet input[type=text], #sheet input[type=email], #sheet textarea');
  if (first && matchMedia('(pointer:fine)').matches) first.focus();
  return $('#sheet');
}
function closeModal() { $('#modal').hidden = true; $('#sheet').innerHTML = ''; afterOverlay(); }
/* إذا وصلت بيانات جديدة والنافذة مفتوحة، منحدّث الشاشة بعد ما تتسكّر */
function afterOverlay() { if (pendingRender && $('#modal').hidden && $('#lightbox').hidden) { pendingRender = false; route(); } }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

function filePicker(sheet, name) {
  const holder = $(`[data-pick="${name}"]`, sheet);
  holder.files = [];
  $('button', holder).onclick = async () => {
    const fs = await pickFiles();
    holder.files.push(...fs);
    $('.picked', holder).innerHTML = holder.files.map(f => `<img src="${blobUrl(f)}">`).join('');
  };
  return () => holder.files;
}
const pickField = (name, label) => `
  <div class="field" data-pick="${name}"><span>${label} <small>(اختياري)</small></span>
    <button type="button" class="btn small">${ICON.plus} اختيار صور</button><div class="picked"></div></div>`;

/* ---------- شريط العيادات ---------- */
async function renderClinicsBar(activeId) {
  const bar = $('#clinicsBar');
  bar.hidden = isStaff();
  if (isStaff()) return;
  const patients = await DB.all('patients');
  const count = id => patients.filter(p => p.clinicId === id).length;
  bar.innerHTML = clinics.map(c => `
    <a href="#/c/${c.id}" class="${c.id === activeId ? 'on' : ''}" style="--c:${c.color}">
      <span class="dot"></span>${esc(c.name)} <span class="n">${count(c.id)}</span></a>`).join('');
  $('a.on', bar)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
const setClinicColor = c => document.documentElement.style.setProperty('--clinic', c?.color || COLORS[0]);

/* ---------- صفحة العيادة (للطبيب) / شاشة المواعيد (للعيادة) ---------- */
async function renderClinic(id) {
  const clinic = clinicById(id);
  if (!clinic) { if (clinics[0]) location.hash = `#/c/${clinics[0].id}`; return; }
  store.set('lastClinic', id);
  setClinicColor(clinic);
  $('#title').textContent = isStaff() ? clinic.name : 'عياداتي';
  await renderClinicsBar(id);

  const patients = await DB.by('patients', 'clinicId', id);
  const aMap = await apptsByPatient();
  const vSet = new Set((await DB.all('visits')).map(v => v.patientId));
  const rows = patients.map(p => ({ p, n: nextOf(aMap[p.id] || [], vSet.has(p.id)) }));

  const week = rows.filter(r => ['today', 'date'].includes(r.n.kind) && r.n.days <= 7).length;
  const today = rows.filter(r => r.n.kind === 'today').length;
  const late = rows.filter(r => r.n.kind === 'late').length;
  const tbd = rows.filter(r => r.n.kind === 'tbd').length;

  $('#main').innerHTML = `
    <div class="clinic-head">
      <h2>${esc(clinic.name)}</h2>
      <button class="btn primary" id="addPatient">${ICON.plus} مريض جديد</button>
    </div>
    <div class="stats">
      <div class="stat"><b>${today}</b>اليوم</div>
      <div class="stat"><b>${week}</b>خلال أسبوع</div>
      <div class="stat late"><b>${late}</b>متأخر</div>
      <div class="stat"><b>${tbd}</b>يحدد لاحقاً</div>
      <div class="stat"><b>${patients.length}</b>مريض</div>
    </div>
    <div class="seg">
      <button data-tab="appts" class="${clinicTab === 'appts' ? 'on' : ''}">المواعيد</button>
      <button data-tab="patients" class="${clinicTab === 'patients' ? 'on' : ''}">كل المرضى</button>
    </div>
    <input class="search" id="search" type="search" placeholder="بحث بالاسم أو الرقم…">
    <div id="list"></div>`;

  const row = r => `
    <a class="prow" href="#/p/${r.p.id}">
      <div class="avatar">${esc(r.p.name.trim()[0] || '؟')}</div>
      <div class="pinfo"><b>${esc(r.p.name)}</b>
        <span>${[!isStaff() && ageText(r.p.dob), r.p.phone && `<bdi>${esc(r.p.phone)}</bdi>`].filter(Boolean).join(' · ') || '&nbsp;'}</span></div>
      ${r.p.txType ? `<span class="badge tx">${TX_TYPES[r.p.txType] || ''}</span>` : ''}
      ${nextBadge(r.n)}
      <span class="qbtns">${r.n.appt?.remindedAt && r.n.kind !== 'late' ? '<span class="badge today">انبعت تذكير ✓</span>' : ''}${canRemind(r.p, r.n) && ['today', 'date'].includes(r.n.kind) && r.n.days <= REMIND_DAYS ? `<span role="button" class="btn small wa" data-wa="${r.p.id}">${r.n.appt?.remindedAt ? 'أعد التذكير' : 'تذكير واتساب'}</span>` : ''}<span role="button" class="btn small" data-qa="${r.p.id}">${ICON.cal} موعد</span><span role="button" class="btn small" data-qv="${r.p.id}">${ICON.plus} جلسة</span></span>
    </a>`;
  const listHtml = items => items.length ? `<div class="list">${items.map(row).join('')}</div>` : '';

  const draw = () => {
    const q = $('#search').value.trim().toLowerCase();
    const f = rows.filter(r => !q || r.p.name.toLowerCase().includes(q) || (r.p.phone || '').includes(q));
    let html;
    if (clinicTab === 'patients') {
      f.sort((a, b) => a.p.name.localeCompare(b.p.name, 'ar'));
      html = listHtml(f);
    } else {
      const byDate = (a, b) => apptKey(a.n).localeCompare(apptKey(b.n));
      /* تذكيرات: باقي أسبوع أو أقل على الموعد، مجمّعة حسب التاريخ */
      const week = f.filter(r => inWeek(r.n)).sort(byDate);
      const dates = [...new Set(week.map(r => r.n.date))];
      const todo = week.filter(r => !r.n.appt?.remindedAt).length;
      const weekHtml = week.length ? `<div class="group-title remind-title">⏰ تذكيرات: باقي أسبوع أو أقل (${week.length}${todo ? ` · ${todo} لسا ما انبعتلن` : ' · كلن انبعتلن ✓'})</div>` +
        dates.map(dt => {
          const list = week.filter(r => r.n.date === dt);
          return `<div class="remind-date"><span>${fmtShort(dt)} <small>(${list.length})</small></span>${isStaff() ? `<button class="btn small" data-doc="${dt}">📲 ذكّر ${DOC_NAME}</button>` : ''}</div>${listHtml(list)}`;
        }).join('') : '';
      const groups = [
        ['اليوم', f.filter(r => r.n.kind === 'today').sort(byDate)],
        ['متأخرين', f.filter(r => r.n.kind === 'late').sort(byDate)],
        ['قادمة', f.filter(r => r.n.kind === 'date' && !inWeek(r.n)).sort(byDate)],
        ['يحدد لاحقاً', f.filter(r => r.n.kind === 'tbd')],
        ['ما حضروا (لازم تواصل)', f.filter(r => r.n.kind === 'missed')],
      ];
      html = weekHtml + groups.filter(g => g[1].length).map(([t, it]) => `<div class="group-title">${t} (${it.length})</div>${listHtml(it)}`).join('');
    }
    $('#list').innerHTML = html || `<div class="empty-state">${patients.length ? (q ? 'ما في نتائج' : 'ما في مواعيد') : 'ما في مرضى بهالعيادة لسا.<br>اضغط «مريض جديد» لتبلّش.'}</div>`;
    const quick = (attr, fn) => $$(`[${attr}]`).forEach(b => b.onclick = e => {
      e.preventDefault(); e.stopPropagation();
      fn(patients.find(p => p.id === b.getAttribute(attr)));
    });
    $$('[data-doc]').forEach(b => b.onclick = () => notifyDoctor(b.dataset.doc, rows.filter(r => inWeek(r.n) && r.n.date === b.dataset.doc).sort((a, c) => apptKey(a.n).localeCompare(apptKey(c.n))), clinic.name));
    quick('data-wa', p => remind(p, rows.find(r => r.p.id === p.id).n));
    quick('data-qa', p => apptForm(p));
    quick('data-qv', p => visitForm(null, p));
  };
  $('#search').oninput = draw;
  $$('.seg button').forEach(b => b.onclick = () => {
    clinicTab = b.dataset.tab;
    $$('.seg button').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
  $('#addPatient').onclick = () => patientForm(null, id);
  draw();
}

/* ---------- ملف المريض (للطبيب بس) ---------- */
async function renderPatient(id) {
  const p = await DB.get('patients', id);
  if (!p || (isStaff() && p.clinicId !== Sync.profile.clinic_id)) { location.hash = '#/'; return; }
  const clinic = clinicById(p.clinicId);
  setClinicColor(clinic);
  $('#title').textContent = isStaff() ? (clinic?.name || 'عياداتي') : 'عياداتي';
  await renderClinicsBar(p.clinicId);

  const visits = (await DB.by('visits', 'patientId', id)).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const xrays = await imagesOf(id, 'xray');
  const clin = await imagesOf(id, 'clinical');
  const vImgs = {};
  for (const v of visits) vImgs[v.id] = await imagesOf(v.id);
  const n = nextOf(await DB.by('appts', 'patientId', id), visits.length > 0);
  const dxSel = DX.filter(g => p.dx?.[g.key]);
  const lastReq = visits[0]?.nextRequired || '';
  const paid = paidTotals(visits), rest = remaining(p, paid);
  const payLine = (label, v, cls = '') => `<div class="pay-line"><span>${label}</span><bdi class="money ${cls}">${v}</bdi></div>`;
  const us = usdMode(p) ? usdSummary(p, visits) : null;
  const usdRows = !us ? '' : `<div class="pay-block"><b>الحساب بالدولار</b>` +
    payLine('المطلوب', fmtMoney(us.required, 'USD')) +
    payLine('المدفوع', fmtMoney(us.usd, 'USD')) +
    (us.syp ? `<div class="muted" style="font-size:.82rem">منها ${fmtMoney(us.syp, 'SYP')} (= ${fmtMoney(us.sypUsd, 'USD')} بسعر يوم كل دفعة)</div>` : '') +
    (us.left < 0 ? payLine('دفع زيادة', fmtMoney(-us.left, 'USD')) : payLine('الباقي', fmtMoney(us.left, 'USD'), us.left ? 'pay-left' : 'pay-ok')) +
    (us.noRate ? `<div class="muted" style="font-size:.82rem;color:#b45309">⚠ دفعات قديمة بالليرة بدون سعر صرف (${fmtMoney(us.noRate, 'SYP')}) ما انحسبت. افتح جلستها واكتب السعر.</div>` : '') +
    (us.costSypUsd ? `<div class="muted" style="font-size:.82rem">المطلوب فيه ${fmtMoney(p.costSYP, 'SYP')} محوّلة بآخر سعر (${us.lastRate}).</div>` : '') + '</div>';
  const payRows = us ? usdRows : CURRENCIES.filter(([c]) => p['cost' + c] || paid[c]).map(([c, name]) => `<div class="pay-block"><b>${name}</b>` +
    (p['cost' + c] ? payLine('المطلوب', fmtMoney(p['cost' + c], c)) : '') + payLine('المدفوع', fmtMoney(paid[c], c)) +
    (rest[c] === undefined ? '' : rest[c] < 0 ? payLine('دفع زيادة', fmtMoney(-rest[c], c)) : payLine('الباقي', fmtMoney(rest[c], c), rest[c] ? 'pay-left' : 'pay-ok')) + '</div>').join('');

  const gallery = (list, kind, vid = '') => `
    <div class="gallery" data-gallery="${kind}" data-v="${vid}">
      ${list.map((im, i) => `<img src="${blobUrl(im.blob)}" data-i="${i}" loading="lazy" alt="">`).join('')}
      ${kind !== 'visit' ? `<div class="add-tile" data-add="${kind}">${ICON.plus}<br>إضافة</div>` : ''}
    </div>`;

  $('#main').innerHTML = `
    <a class="back" href="#/c/${p.clinicId}">${ICON.back} ${esc(clinic?.name || 'رجوع')}</a>

    <section class="card">
      <div class="phead">
        <div class="avatar">${esc(p.name.trim()[0] || '؟')}</div>
        <div class="info">
          <h2>${esc(p.name)}</h2>
          <div class="facts">
            ${p.dob ? `<span>المواليد: <b>${fmtD(p.dob)}</b> (${ageText(p.dob)})</span>` : ''}
            ${p.phone ? `<span>الرقم: <b><a href="tel:${esc(p.phone)}"><bdi>${esc(p.phone)}</bdi></a></b></span>` : ''}
            ${p.startDate ? `<span>بدء المعالجة: <b>${fmtD(p.startDate)}</b> (${durationText(p.startDate)})</span>` : ''}
            ${p.txType ? `<span>نوع المعالجة: <b>${TX_TYPES[p.txType] || ''}</b></span>` : ''}
            <span>عدد الجلسات: <b>${visits.length}</b></span>
          </div>
          <div class="next-box"><span>الموعد القادم:</span> ${nextBadge(n)}
            ${['date', 'today', 'late'].includes(n.kind) ? `<span class="muted">${fmtD(n.date)}${n.time ? ' · ' + fmtT(n.time) : ''}</span>` : ''}
            <button class="btn small" id="editAppt">${ICON.cal} تعديل الموعد</button>
            ${canRemind(p, n) ? `<button class="btn small wa" id="waBtn">تذكير واتساب</button>` : ''}</div>
          ${lastReq ? `<div class="req-box">المطلوب بالموعد القادم: <b>${esc(lastReq)}</b></div>` : ''}
        </div>
        <div class="actions">
          <button class="btn small" id="editP">${ICON.edit} تعديل</button>
          ${xrays.length + clin.length + Object.values(vImgs).reduce((n, l) => n + l.length, 0) ? `<button class="btn small" id="dlAll">⬇ تنزيل كل الصور</button>` : ''}
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-head"><h2>💵 الدفعات والكلفة</h2><button class="btn small" id="editCost">${ICON.edit} المبلغ المطلوب</button></div>
      ${payRows || '<p class="text-block muted">ما في كلفة ولا دفعات لسا. «المبلغ المطلوب» بتحدد فيه كلفة العلاج الكاملة، والدفعات بتنسجل مع كل جلسة.</p>'}
    </section>
    <div style="height:12px"></div>

    ${isStaff() ? `<section class="card"><div class="card-head"><h2>الصور السريرية <span class="muted">${clin.length}</span></h2></div>${gallery(clin, 'clinical')}</section>
    <div style="height:12px"></div>` : `<div class="grid2">
      <section class="card"><div class="card-head"><h2>التشخيص</h2></div>
        ${dxSel.length ? `<ul class="dx-list">${dxSel.map(g => `<li><span>${g.label}</span><b>${esc(p.dx[g.key])}</b></li>`).join('')}</ul>` : ''}
        ${p.diagnosis ? `<p class="text-block">${esc(p.diagnosis)}</p>` : ''}
        ${!dxSel.length && !p.diagnosis ? '<p class="text-block muted">لم يُكتب بعد</p>' : ''}</section>
      <section class="card"><div class="card-head"><h2>خطة العلاج</h2></div>
        <p class="text-block ${p.treatment ? '' : 'muted'}">${esc(p.treatment || 'لم تُكتب بعد')}</p></section>
    </div>
    <div style="height:12px"></div>

    <div class="grid2">
      <section class="card"><div class="card-head"><h2>صور الأشعة <span class="muted">${xrays.length}</span></h2></div>${gallery(xrays, 'xray')}</section>
      <section class="card"><div class="card-head"><h2>الصور السريرية <span class="muted">${clin.length}</span></h2></div>${gallery(clin, 'clinical')}</section>
    </div>
    <div style="height:12px"></div>`}

    <section class="card">
      <div class="card-head"><h2>الجلسات <span class="muted">${visits.length}</span></h2>
        <button class="btn primary small" id="addVisit">${ICON.plus} جلسة جديدة</button></div>
      <div class="timeline">
        ${visits.map(v => `
          <div class="visit">
            <div class="visit-head">
              <b>${fmtShort(v.date)} <span class="muted" style="font-weight:400">${parseD(v.date).getFullYear()}</span></b>
              <button class="btn small" data-editv="${v.id}">${ICON.edit} تعديل</button>
            </div>
            ${v.treatment ? `<div class="s-field"><span>الشغل المنجز</span><p class="text-block">${esc(v.treatment)}</p></div>` : ''}
            ${v.notes ? `<div class="s-field"><span>ملاحظات</span><p class="text-block">${esc(v.notes)}</p></div>` : ''}
            ${v.nextRequired ? `<div class="s-field"><span>الإجراء المطلوب</span><p class="text-block">${esc(v.nextRequired)}</p></div>` : ''}
            ${moneyText(paidTotals([v])) ? `<div class="s-field"><span>المدفوع</span><bdi class="money">${moneyText(paidTotals([v]))}</bdi>${v.paidSYP && validRate(v.rate) ? ` <small class="muted">(≈ ${fmtMoney(Math.round(v.paidSYP / v.rate * 100) / 100, 'USD')} بسعر ${v.rate})</small>` : ''}</div>` : ''}
            <div class="muted" style="font-size:14px;margin-top:4px">الموعد القادم: ${v.nextTBD ? 'يحدد لاحقاً' : v.nextDate ? fmtD(v.nextDate) + (v.nextTime ? ' · ' + fmtT(v.nextTime) : '') : '—'}</div>
            ${vImgs[v.id].length ? gallery(vImgs[v.id], 'visit', v.id) : ''}
          </div>`).join('') || '<div class="empty-state">ما في جلسات مسجلة لسا</div>'}
      </div>
    </section>`;

  const rerender = () => renderPatient(id);
  $('#editP').onclick = () => patientForm(p);
  $('#editAppt').onclick = () => apptForm(p);
  $('#editCost').onclick = () => costForm(p);
  $('#dlAll')?.addEventListener('click', () => downloadAllImages(p, [...xrays, ...clin], visits, vImgs));
  $('#waBtn')?.addEventListener('click', () => remind(p, n));
  $('#addVisit').onclick = () => visitForm(null, p);
  $$('[data-editv]').forEach(b => b.onclick = () => visitForm(visits.find(v => v.id === b.dataset.editv), p));
  $$('[data-add]').forEach(b => b.onclick = async () => {
    const fs = await pickFiles(); if (!fs.length) return;
    toast('عم يحفظ الصور…');
    await saveImages(fs, id, b.dataset.add); rerender(); toast('انحفظت الصور');
  });
  $$('.gallery img').forEach(img => img.onclick = () => {
    const g = img.closest('.gallery');
    const list = g.dataset.gallery === 'xray' ? xrays : g.dataset.gallery === 'clinical' ? clin : vImgs[g.dataset.v];
    openLightbox([...list], +img.dataset.i, rerender);
  });
}

/* ---------- نموذج المريض (للطبيب) ---------- */
function patientForm(p, clinicId) {
  const isNew = !p;
  p = p || { clinicId };
  const staff = isStaff();   // حساب العيادة: بيانات أساسية بس (بدون تشخيص ولا صور)
  const sheet = openModal(`
    <h3>${isNew ? 'مريض جديد' : 'تعديل ملف المريض'}</h3>
    <form id="pf">
      <label class="field"><span>الاسم</span><input type="text" name="name" required value="${esc(p.name)}"></label>
      <div class="row2">
        <label class="field"><span>الرقم <small>(اختياري)</small></span><input type="tel" name="phone" dir="ltr" value="${esc(p.phone)}"></label>
        ${staff ? '' : `<label class="field"><span>المواليد</span><input type="date" name="dob" value="${esc(p.dob)}"></label>`}
      </div>
      ${staff ? '' : `<div class="row2">
        <label class="field"><span>تاريخ بدء المعالجة</span><input type="date" name="startDate" value="${esc(p.startDate || (isNew ? todayStr() : ''))}"></label>
        <label class="field"><span>العيادة</span><select name="clinicId">${clinics.map(c => `<option value="${c.id}" ${c.id === p.clinicId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      </div>`}
      ${staff ? '' : `<div class="field dx-field"><span>التشخيص</span>
        ${DX.map(g => `
          <div class="dx-group"><small>${g.label}</small>
            <div class="radios">${g.options.map(o => `<label><input type="radio" name="dx_${g.key}" value="${esc(o)}" ${p.dx?.[g.key] === o ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>
          </div>`).join('')}
        <textarea name="diagnosis" placeholder="ملاحظات تشخيصية إضافية…">${esc(p.diagnosis)}</textarea>
      </div>`}
      <div class="field"><span>نوع المعالجة <small>(اختياري)</small></span>
        <div class="radios tx-radios">${Object.entries(TX_TYPES).map(([k, t]) => `<label><input type="radio" name="txType" value="${k}" ${p.txType === k ? 'checked' : ''}> ${t}</label>`).join('')}</div></div>
      ${staff ? '' : `<label class="field"><span>خطة العلاج</span><textarea name="treatment">${esc(p.treatment)}</textarea></label>`}
      ${isNew ? `<div class="field"><span>💵 كلفة العلاج الكاملة <small>(اختياري)</small></span>${moneyInputs('cost', p)}
        <label class="chk"><input type="checkbox" name="payFull"> دفع الكلفة كاملة الآن (بتنسجل كدفعة اليوم)</label></div>` : ''}
      ${isNew ? `<div class="field"><span>الموعد الأول <small>(التاريخ والساعة)</small></span>${nextPicker('none', '', true)}</div>` : ''}
      ${isNew && !staff ? pickField('xray', 'صور أشعة') + pickField('clinical', 'صور سريرية') : ''}
      <div class="sheet-actions">
        <button class="btn primary" type="submit">حفظ</button>
        <button class="btn" type="button" data-cancel>إلغاء</button>
        <span class="spacer"></span>
        ${isNew || staff ? '' : `<button class="btn danger" type="button" data-delete>${ICON.trash} حذف المريض</button>`}
      </div>
    </form>`);
  if (isNew) wireNextPicker($('#pf'), () => todayStr());
  /* كبسة تانية على نفس الخيار بتلغيه */
  $$('.dx-group input, .tx-radios input', sheet).forEach(r => {
    r.addEventListener('pointerdown', () => r.wasChecked = r.checked);
    r.addEventListener('click', () => { if (r.wasChecked) r.checked = false; });
  });
  const xr = isNew && !staff && filePicker(sheet, 'xray');
  const cl = isNew && !staff && filePicker(sheet, 'clinical');
  $('[data-cancel]', sheet).onclick = closeModal;
  $('[data-delete]', sheet)?.addEventListener('click', async () => {
    if (!confirm(`حذف ملف «${p.name}» مع كل جلساته وصوره ومواعيده؟ ما فيك ترجعه.`)) return;
    await deletePatient(p.id);
    closeModal(); location.hash = `#/c/${p.clinicId}`; toast('انحذف المريض');
  });
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    const btn = $('[type=submit]', sheet); btn.disabled = true;
    const fd = Object.fromEntries(new FormData(e.target));
    const dx = {};
    for (const g of DX) { if (fd['dx_' + g.key]) dx[g.key] = fd['dx_' + g.key]; delete fd['dx_' + g.key]; }
    const payFull = !!fd.payFull;
    const firstAppt = { mode: fd.mode, date: fd.nextDate, time: fd.nextTime };
    for (const k of ['payFull', 'costSYP', 'costUSD', 'mode', 'nextDate', 'nextTime']) delete fd[k];
    fd.txType = fd.txType || '';
    if (isNew && firstAppt.mode === 'date' && !firstAppt.date) { alert('اختار تاريخ الموعد الأول، أو اختار «بدون موعد».'); btn.disabled = false; return; }
    const medical = staff ? {} : { dx, diagnosis: fd.diagnosis.trim() };
    const rec = { ...p, ...fd, ...medical, name: fd.name.trim(), phone: fd.phone.trim(), id: p.id || DB.uid(), createdAt: p.createdAt || Date.now() };
    if (isNew && !readMoney(e.target, 'cost', rec)) { btn.disabled = false; return; }
    delete rec._dirty;
    await DB.save('patients', rec);
    if (isNew && payFull && (rec.costSYP || rec.costUSD)) {
      const pv = { id: DB.uid(), patientId: rec.id, clinicId: rec.clinicId, date: todayStr(), treatment: 'دفع الكلفة كاملة', createdAt: Date.now() };
      if (rec.costSYP) {
        pv.paidSYP = rec.costSYP;
        let rt = todayRate();
        if (!rt) {
          const a = prompt(`دفع الكلفة كاملة فيها ${fmtMoney(rec.costSYP, 'SYP')}.\nاكتب سعر صرف اليوم: كم ليرة سورية جديدة = 1$ (من موقع الليرة اليوم)`, '');
          const n = parseMoney(a); if (validRate(n)) rt = n;
        }
        if (rt) { pv.rate = rt; saveRate(rt); }
        else alert('الدفعة انسجلت بالليرة بدون سعر صرف. افتح الجلسة بعدين واكتب السعر.');
      }
      if (rec.costUSD) pv.paidUSD = rec.costUSD;
      await DB.save('visits', pv);
    }
    if (isNew && (firstAppt.mode === 'date' || firstAppt.mode === 'tbd'))
      await DB.save('appts', { id: DB.uid(), patientId: rec.id, clinicId: rec.clinicId, status: 'scheduled', visitId: '', date: firstAppt.mode === 'date' ? firstAppt.date : '', time: firstAppt.mode === 'date' ? firstAppt.time : '', tbd: firstAppt.mode === 'tbd' });
    if (!isNew && p.clinicId !== rec.clinicId)   // نقل المريض لعيادة تانية: مواعيده بتنتقل معه
      for (const a of await DB.by('appts', 'patientId', rec.id)) { a.clinicId = rec.clinicId; await DB.save('appts', a); }
    if (isNew && !staff) { await saveImages(xr(), rec.id, 'xray'); await saveImages(cl(), rec.id, 'clinical'); }
    closeModal();
    if (location.hash === `#/p/${rec.id}`) renderPatient(rec.id); else location.hash = `#/p/${rec.id}`;
    toast('انحفظ');
  };
}
async function deletePatient(id) {
  for (const v of await DB.by('visits', 'patientId', id)) await deleteVisit(v.id);
  for (const a of await DB.by('appts', 'patientId', id)) await DB.remove('appts', a.id);
  for (const im of await DB.by('images', 'ownerId', id)) await DB.remove('images', im.id);
  await DB.remove('patients', id);
}
async function deleteVisit(id) {
  for (const im of await DB.by('images', 'ownerId', id)) await DB.remove('images', im.id);
  await DB.remove('visits', id);
}

/* سطر صغير بنافذة الجلسة: كم الباقي على المريض */
function payHint(p, visits) {
  if (usdMode(p)) { const u = usdSummary(p, visits); return u.left > 0 ? `<small class="muted">الباقي حالياً: <bdi>${fmtMoney(u.left, 'USD')}</bdi></small>` : ''; }
  const rest = remaining(p, paidTotals(visits));
  const txt = CURRENCIES.filter(([c]) => rest[c] > 0).map(([c]) => fmtMoney(rest[c], c)).join(' + ');
  return txt ? `<small class="muted">الباقي حالياً: <bdi>${txt}</bdi></small>` : '';
}
/* ---------- المبلغ المطلوب (كلفة العلاج) ---------- */
function costForm(p) {
  const sheet = openModal(`
    <h3>المبلغ المطلوب · ${esc(p.name)}</h3>
    <form id="cf">
      <p class="muted" style="margin:0 0 10px;font-size:14px">كلفة العلاج الكاملة. إذا كتبت مبلغ بالدولار، الباقي بينحسب بالدولار (دفعات الليرة بتتحول بسعر يوم الدفعة). إذا كتبت بالليرة بس، الباقي بيضل بالليرة.</p>
      ${moneyInputs('cost', p)}
      <div class="sheet-actions"><button class="btn primary" type="submit">حفظ</button><button class="btn" type="button" data-cancel>إلغاء</button></div>
    </form>`);
  $('[data-cancel]', sheet).onclick = closeModal;
  $('#cf').onsubmit = async e => {
    e.preventDefault();
    const rec = { ...p }; delete rec._dirty;
    if (!readMoney(e.target, 'cost', rec)) return;
    await DB.save('patients', rec); closeModal(); route(); toast('انحفظ المبلغ');
  };
}

/* ---------- نموذج الجلسة (للطبيب) ---------- */
async function visitForm(v, p) {
  const isNew = !v;
  v = v || { patientId: p.id, date: todayStr() };
  const appts = await DB.by('appts', 'patientId', p.id);
  const otherVisits = (await DB.by('visits', 'patientId', p.id)).filter(x => x.id !== v.id);
  const linked = !isNew && appts.find(a => a.visitId === v.id && a.status === 'scheduled');
  const sel = linked ? (linked.tbd ? 'tbd' : 'date') : v.nextTBD ? 'tbd' : v.nextDate ? 'date' : (isNew ? 'date' : 'none');
  const sheet = openModal(`
    <h3>${isNew ? 'جلسة جديدة' : 'تعديل الجلسة'} · ${esc(p.name)}</h3>
    <form id="vf">
      <label class="field"><span>تاريخ الجلسة</span><input type="date" name="date" required value="${esc(v.date)}"></label>
      <label class="field"><span>الشغل المنجز بالجلسة</span><textarea name="treatment">${esc(v.treatment)}</textarea></label>
      <label class="field"><span>ملاحظات <small>(اختياري)</small></span><textarea name="notes" style="min-height:56px">${esc(v.notes)}</textarea></label>
      <div class="field"><span>💵 المدفوع بهالجلسة <small>(اختياري)</small></span>${moneyInputs('paid', v)}
        <label class="field" id="rateBox" hidden style="margin-top:8px"><span>سعر الصرف: كم ليرة سورية جديدة = 1$ <small>(بيتسجّل مع الدفعة)</small></span>
          <input type="text" inputmode="decimal" dir="ltr" autocomplete="off" name="rate" placeholder="مثلاً 155" value="${esc(v.rate || '')}">
          <small class="muted" id="rateNote"></small></label>
        ${payHint(p, otherVisits)}</div>
      ${pickField('imgs', isNew ? 'صور سريرية' : 'إضافة صور سريرية')}
      <div class="field"><span>الموعد القادم</span>${nextPicker(sel, linked?.date || v.nextDate, true, linked?.time || v.nextTime)}</div>
      <label class="field"><span>الإجراء المطلوب بالموعد القادم <small>(اختياري)</small></span><input type="text" name="nextRequired" value="${esc(v.nextRequired)}" placeholder="مثلاً: تبديل سلك، تركيب حاصرات…"></label>
      <div class="sheet-actions">
        <button class="btn primary" type="submit">حفظ</button>
        <button class="btn" type="button" data-cancel>إلغاء</button>
        <span class="spacer"></span>
        ${isNew || isStaff() ? '' : `<button class="btn danger" type="button" data-delete>${ICON.trash} حذف الجلسة</button>`}
      </div>
    </form>`);
  const imgs = filePicker(sheet, 'imgs');
  const f = $('#vf');
  wireNextPicker(f, () => f.date.value);
  /* سعر الصرف: بيظهر لما في مبلغ بالليرة، وبيتعبّى من الإنترنت (وبتقدر تعدّلو) */
  const syncRate = () => {
    $('#rateBox', sheet).hidden = !(parseMoney(f.paidSYP.value) > 0);
    if ($('#rateBox', sheet).hidden || f.rate.value.trim()) return;
    const t = todayRate(), last = cachedRate();
    if (t) f.rate.value = t;
    $('#rateNote', sheet).innerHTML = (t ? 'آخر سعر كتبتو اليوم. ' : last ? `آخر سعر كتبتو كان ${last.v} (${fmtD(last.day)}): اكتب سعر اليوم. ` : 'اكتب سعر اليوم. ')
      + `<a href="${RATE_SITE}" target="_blank" rel="noopener">افتح موقع الليرة اليوم</a>`;
  };
  f.paidSYP.addEventListener('input', syncRate); syncRate();
  $('[data-cancel]', sheet).onclick = closeModal;
  $('[data-delete]', sheet)?.addEventListener('click', async () => {
    if (!confirm('حذف هالجلسة مع صورها؟')) return;
    await deleteVisit(v.id); closeModal(); route(); toast('انحذفت الجلسة');
  });
  f.onsubmit = async e => {
    e.preventDefault();
    const m = f.mode.value;
    if (m === 'date' && !f.nextDate.value) { alert('اختار تاريخ الموعد القادم، أو اختار «يحدد لاحقاً».'); return; }
    const rec = {
      ...v, id: v.id || DB.uid(), clinicId: p.clinicId, createdAt: v.createdAt || Date.now(),
      date: f.date.value, treatment: f.treatment.value.trim(), notes: f.notes.value.trim(),
      nextRequired: f.nextRequired.value.trim(),
      nextTBD: m === 'tbd', nextDate: m === 'date' ? f.nextDate.value : '',
      nextTime: m === 'date' ? f.nextTime.value : '',
    };
    if (!readMoney(f, 'paid', rec)) return;
    if (rec.paidSYP) {
      const rt = parseMoney(f.rate.value);
      if (!validRate(rt)) { alert(`اكتب سعر الصرف: كم ليرة سورية جديدة = 1$ (من موقع الليرة اليوم). لازم يكون بين ${RATE_MIN} و ${RATE_MAX}، وإذا كان الرقم بالآلاف فهاد سعر الليرة القديمة.`); $('#rateBox', sheet).hidden = false; return; }
      rec.rate = rt;
    } else delete rec.rate;
    /* حماية من خلط الليرة القديمة بالجديدة: إذا الدفعة بالدولار أكبر من المعقول بيسأل قبل ما يحفظ */
    if (rec.paidSYP) {
      const eq = Math.round(((rec.paidUSD || 0) + rec.paidSYP / rec.rate) * 100) / 100;
      const left = usdMode(p) ? usdSummary(p, otherVisits).left : null;
      if ((left !== null ? eq > Math.max(left, 0) + 1 : eq > 2000) &&
        !confirm(`هالدفعة بتساوي ${fmtMoney(eq, 'USD')} بسعر ${rec.rate}.${left !== null ? `\nالباقي على المريض ${fmtMoney(Math.max(left, 0), 'USD')} بس.` : ''}\nتأكد إنو المبلغ ${rec.paidSYP.toLocaleString('en-US')} مكتوب بالليرة السورية الجديدة (مو القديمة). متابعة؟`)) return;
    }
    if (rec.rate) saveRate(rec.rate);
    $('[type=submit]', sheet).disabled = true;
    delete rec._dirty;
    await DB.save('visits', rec);
    await saveImages(imgs(), rec.id, 'visit');

    /* الجلسة الجديدة بتعتبر الموعد المحجوز (إذا كان بتاريخها أو قبلها) "حضر" */
    if (isNew) {
      const cur = currentAppt(appts);
      if (cur && (cur.tbd || !cur.date || cur.date <= rec.date)) { cur.status = 'attended'; await DB.save('appts', cur); }
    }
    const target = linked || (isNew ? currentAppt(appts) : null);
    if (m === 'none') { if (linked) await DB.remove('appts', linked.id); }
    else if (target) Object.assign(target, { date: rec.nextDate, time: rec.nextTime, tbd: rec.nextTBD, visitId: rec.id, ...(target.date !== rec.nextDate || (target.time || '') !== rec.nextTime ? { remindedAt: 0 } : {}) }) && await DB.save('appts', target);
    else await DB.save('appts', { id: DB.uid(), patientId: p.id, clinicId: p.clinicId, date: rec.nextDate, time: rec.nextTime, tbd: rec.nextTBD, status: 'scheduled', visitId: rec.id });

    closeModal(); route(); toast('انحفظت الجلسة');
  };
}

/* ---------- نافذة الموعد (للعيادة وللطبيب) ---------- */
async function apptForm(p, clinicId) {
  const isNewPatient = !p;
  const appts = p ? await DB.by('appts', 'patientId', p.id) : [];
  const cur = currentAppt(appts);
  const n = nextOf(appts, true);
  const sheet = openModal(`
    <h3>${isNewPatient ? 'مريض جديد' : esc(p.name)}</h3>
    <form id="af">
      ${isNewPatient ? `
        <label class="field"><span>الاسم</span><input type="text" name="name" required></label>
        <label class="field"><span>الرقم <small>(اختياري)</small></span><input type="tel" name="phone" dir="ltr"></label>`
      : `<div class="appt-info">
          ${p.phone ? `<a class="btn small" href="tel:${esc(p.phone)}" dir="ltr">${ICON.phone || ''}${esc(p.phone)}</a>` : ''}
          <span>الموعد الحالي: ${nextBadge(n)} ${cur?.date ? `<span class="muted">${fmtD(cur.date)}${cur.time ? ' · ' + fmtT(cur.time) : ''}</span>` : ''}</span>
        </div>`}
      <div class="field"><span>${cur ? 'تغيير الموعد' : 'الموعد (التاريخ والساعة)'}</span>${nextPicker(cur?.tbd ? 'tbd' : 'date', cur?.date || '', false, cur?.time)}</div>
      <div class="sheet-actions">
        <button class="btn primary" type="submit">${ICON.check} حفظ الموعد</button>
        <button class="btn" type="button" data-cancel>إغلاق</button>
      </div>
      ${cur ? `
        <div class="settings-section">
          <p>بعد الموعد:</p>
          <div class="actions">
            <button class="btn" type="button" data-st="attended">${ICON.check} حضر</button>
            <button class="btn" type="button" data-st="missed">ما حضر</button>
            <button class="btn danger" type="button" data-st="cancelled">إلغاء الموعد</button>
          </div>
        </div>` : ''}
    </form>`);
  const f = $('#af');
  wireNextPicker(f, () => todayStr());
  const done = msg => { closeModal(); route(); toast(msg); };
  $('[data-cancel]', sheet).onclick = closeModal;
  $$('[data-st]', sheet).forEach(b => b.onclick = async () => {
    cur.status = b.dataset.st; await DB.save('appts', cur);
    done({ attended: 'تسجّل: حضر', missed: 'تسجّل: ما حضر', cancelled: 'انلغى الموعد' }[b.dataset.st]);
  });
  f.onsubmit = async e => {
    e.preventDefault();
    const m = f.mode.value;
    if (m === 'date' && !f.nextDate.value) { alert('اختار التاريخ، أو اختار «يحدد لاحقاً».'); return; }
    $('[type=submit]', sheet).disabled = true;
    if (isNewPatient) {
      p = await DB.save('patients', { id: DB.uid(), clinicId, name: f.name.value.trim(), phone: f.phone.value.trim(), createdAt: Date.now() });
    }
    const vals = { date: m === 'date' ? f.nextDate.value : '', time: m === 'date' ? f.nextTime.value : '', tbd: m === 'tbd' };
    if (cur && (cur.date !== vals.date || (cur.time || '') !== vals.time)) vals.remindedAt = 0;   // موعد جديد = تذكير جديد
    if (cur) await DB.save('appts', Object.assign(cur, vals));
    else await DB.save('appts', { id: DB.uid(), patientId: p.id, clinicId: p.clinicId, status: 'scheduled', visitId: '', ...vals });
    done('انحفظ الموعد');
  };
}

/* ---------- الإعدادات ---------- */
function settings() {
  if (isStaff()) return accountSheet();
  const sheet = openModal(`
    <h3>الإعدادات</h3>
    <h2 style="margin-bottom:10px">العيادات</h2>
    <div id="clist"></div>
    <button class="btn small" id="addC">${ICON.plus} إضافة عيادة</button>
    ${mode === 'owner' ? `
    <div class="settings-section">
      <h2 style="margin-bottom:6px">حسابات العيادات</h2>
      <p>كل حساب عيادة بيشوف مرضى <b>عيادته بس</b>: الاسم والرقم ونوع المعالجة والمواعيد والجلسات (الشغل والملاحظات) والدفعات والمبلغ المطلوب. بيضيف مريض وجلسة وموعد. بيرفع وبيشوف الصور السريرية بس (بدون تشفير). ما بيشوف التشخيص ولا خطة العلاج ولا الأشعة ولا العيادات التانية، وما بيحذف شي.<br>
         1) اعمل الحساب من Supabase ← Authentication ← Users ← Add user.  2) اربطه هون بالعيادة.</p>
      <div id="staffList" class="muted">عم يحمّل…</div>
      <form id="staffForm" class="staff-form">
        <input type="email" name="email" placeholder="إيميل حساب العيادة" required dir="ltr">
        <select name="clinic">${clinics.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <button class="btn small primary" type="submit">ربط</button>
      </form>
    </div>
    <div class="settings-section">
      <h2 style="margin-bottom:6px">المزامنة</h2>
      <p>داخل باسم <bdi>${esc(Sync.session?.email)}</bdi></p>
      <div class="actions">
        <button class="btn" id="syncNow">مزامنة الآن</button>
        <button class="btn danger" id="logout">تسجيل خروج</button>
      </div>
    </div>` : `
    <div class="settings-section">
      <h2 style="margin-bottom:6px">المزامنة</h2>
      <p>غير مفعّلة: البيانات على هالجهاز بس. لتفعيلها شوف ملف «دليل المزامنة».</p>
    </div>`}
    <div class="settings-section">
      <h2 style="margin-bottom:6px">رسالة تذكير الواتساب</h2>
      <p>رسالة وحدة لكل العيادات. <b>لا تعدّل الكلمات اللي بين { }</b>، لأنها بتتبدّل لحالها (الاسم والتاريخ والساعة والعيادة). عدّل الكلام اللي حواليها بس. اكبس على الكلمة لتنحط مكان المؤشر.</p>
      <div class="radios" id="waVars">${WA_VARS.map(v => `<label data-v="{${v}}">{${v}}</label>`).join('')}</div>
      <textarea id="waMsg" class="wa-msg" rows="5"></textarea>
      <div class="wa-prev muted" id="waPrev"></div>
      <label class="field" style="margin-top:10px"><span>رقم واتساب د. محمد <small>(بتوصلو إشعارات العيادات)</small></span><input type="tel" dir="ltr" id="docPhone" placeholder="0952377614"></label>
      <div class="actions" style="margin-top:8px"><button class="btn small primary" id="waSave">حفظ الرسالة</button><button class="btn small" id="waReset">رجّع الافتراضية</button></div>
    </div>
    <div class="settings-section">
      <h2 style="margin-bottom:6px">النسخ الاحتياطي</h2>
      <p>نسخة كاملة على شكل ملف (مع الصور، وبدون تشفير). احفظها بمكان آمن.</p>
      <div class="actions">
        <button class="btn" id="exp">تصدير نسخة احتياطية</button>
        <button class="btn" id="imp">استيراد نسخة احتياطية</button>
      </div>
      <p id="lastBackup" style="margin-top:8px"></p>
    </div>
    <div id="verBox"></div>
    <div class="sheet-actions"><button class="btn primary" data-cancel>تم</button></div>`);
  versionLine().then(h => { const b = $('#verBox'); if (b) b.innerHTML = h; });
  const lb = store.get('lastBackup');
  $('#lastBackup').textContent = lb ? `آخر تصدير: ${fmtD(lb)}` : 'ما صدّرت أي نسخة لسا.';

  const drawList = async () => {
    const patients = await DB.all('patients');
    $('#clist').innerHTML = clinics.map((c, i) => `
      <div class="clinic-edit" data-id="${c.id}">
        <input type="color" value="${c.color}">
        <input type="text" value="${esc(c.name)}">
        <button class="icon-btn" data-up ${i === 0 ? 'disabled' : ''} aria-label="لفوق">${ICON.up}</button>
        <button class="icon-btn" data-down ${i === clinics.length - 1 ? 'disabled' : ''} aria-label="لتحت">${ICON.down}</button>
        <span class="muted" style="font-size:.8rem;white-space:nowrap">${patients.filter(p => p.clinicId === c.id).length} مريض</span>
        <button class="btn small" data-merge title="نقل كل مرضاها لعيادة تانية وحذفها">دمج</button>
        <button class="icon-btn" data-del aria-label="حذف" title="${patients.filter(p => p.clinicId === c.id).length} مريض">${ICON.trash}</button>
      </div>`).join('');
    $$('.clinic-edit', sheet).forEach(row => {
      const c = clinicById(row.dataset.id);
      const [color, name] = $$('input', row);
      color.onchange = async () => { c.color = color.value; await DB.save('clinics', c); };
      name.onchange = async () => { c.name = name.value.trim() || c.name; await DB.save('clinics', c); };
      $('[data-up]', row).onclick = () => swap(clinics.indexOf(c), -1);
      $('[data-down]', row).onclick = () => swap(clinics.indexOf(c), 1);
      $('[data-merge]', row).onclick = async () => {
        const others = clinics.filter(x => x !== c);
        if (!others.length) return alert('ما في عيادة تانية للدمج.');
        const cnt = id => patients.filter(p => p.clinicId === id).length;
        const ans = prompt(`دمج «${c.name}» (${cnt(c.id)} مريض) داخل أي عيادة؟\nاكتب رقمها:\n` + others.map((o, i) => `${i + 1}) ${o.name} (${cnt(o.id)} مريض)`).join('\n'));
        if (ans === null) return;
        const to = others[parseInt(ans, 10) - 1];
        if (!to) return alert('رقم غير صحيح.');
        if (!confirm(`نقل كل مرضى «${c.name}» ومواعيدهم وجلساتهم إلى «${to.name}»، وبعدين حذف «${c.name}». ما رح يضيع أي مريض. تمام؟`)) return;
        for (const s of ['patients', 'appts', 'visits', 'images']) for (const r of await DB.all(s)) if (r.clinicId === c.id) { r.clinicId = to.id; await DB.save(s, r); }
        await DB.remove('clinics', c.id);
        clinics = clinics.filter(x => x !== c);
        await saveClinicOrder(); drawList(); toast(`انتقلوا إلى «${to.name}»`);
      };
      $('[data-del]', row).onclick = async () => {
        if (clinics.length === 1) return alert('لازم تضل عيادة وحدة على الأقل.');
        const ps = patients.filter(p => p.clinicId === c.id);
        if (!confirm(ps.length ? `بعيادة «${c.name}» في ${ps.length} مريض. حذف العيادة بيحذفهن كلهن مع صورهن. متأكد؟` : `حذف عيادة «${c.name}»؟`)) return;
        for (const p of ps) await deletePatient(p.id);
        await DB.remove('clinics', c.id);
        clinics = clinics.filter(x => x !== c);
        await saveClinicOrder(); drawList();
      };
    });
  };
  const swap = async (i, d) => {
    [clinics[i], clinics[i + d]] = [clinics[i + d], clinics[i]];
    await saveClinicOrder(); drawList();
  };
  $('#addC').onclick = async () => {
    const c = { id: DB.uid(), name: `عيادة ${clinics.length + 1}`, color: COLORS[clinics.length % COLORS.length], order: clinics.length };
    clinics.push(c); await DB.save('clinics', c); drawList();
  };
  /* رسالة الواتساب */
  const waBox = $('#waMsg'); waBox.value = waTemplate();
  const waPreview = () => {
    const ex = waText(waBox.value, { name: 'محمد أحمد', clinicId: clinics[0]?.id }, { date: todayStr(), time: '16:30' });
    $('#waPrev').textContent = 'مثال: ' + ex;
  };
  waBox.oninput = waPreview; waPreview();
  $$('#waVars label', sheet).forEach(l => l.onclick = () => {
    const s = waBox.selectionStart ?? waBox.value.length, e = waBox.selectionEnd ?? s;
    waBox.setRangeText(l.dataset.v, s, e, 'end'); waBox.focus(); waPreview();
  });
  const waSaveAll = async txt => { for (const c of clinics) { c.msg = txt; await DB.save('clinics', c); } };
  $('#docPhone').value = docPhone();
  $('#waSave').onclick = async () => {
    const txt = waBox.value.trim();
    const bad = [...txt.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).filter(k => !WA_VARS.includes(k));
    const open = (txt.match(/\{/g) || []).length !== (txt.match(/\}/g) || []).length;
    if (bad.length || open) return alert(bad.length ? `الكلمة {${bad[0]}} مو معروفة. استعمل بس: ${WA_VARS.map(v => '{' + v + '}').join('  ')}` : 'في قوس { أو } ناقص. الكلمات لازم تكون كاملة متل {الاسم}.');
    if (!txt) return alert('الرسالة فاضية.');
    const ph = $('#docPhone').value.trim();
    if (ph && !waPhone(ph)) return alert('رقم د. محمد مو صحيح.');
    for (const c of clinics) { c.docPhone = ph; await DB.save('clinics', c); }
    await waSaveAll(txt); toast('انحفظت الرسالة والرقم');
  };
  $('#waReset').onclick = async () => { waBox.value = WA_DEFAULT; await waSaveAll(''); waPreview(); toast('رجعت الرسالة الافتراضية'); };
  $('#exp').onclick = exportBackup;
  $('#imp').onclick = importBackup;
  $('[data-cancel]', sheet).onclick = () => { closeModal(); route(); };
  drawList();

  if (mode === 'owner') {
    $('#syncNow').onclick = () => { Sync.syncNow(); toast('عم يزامن…'); };
    $('#logout').onclick = logout;
    const drawStaff = async () => {
      try {
        const list = await Sync.rpc('list_staff');
        $('#staffList').innerHTML = list.length ? list.map(s => `
          <div class="staff-row"><bdi>${esc(s.email)}</bdi> <span class="badge none">${esc(clinicById(s.clinic_id)?.name || '؟')}</span>
            <button class="icon-btn" data-rm="${esc(s.email)}" aria-label="إلغاء الربط">${ICON.trash}</button></div>`).join('')
          : 'ما في حسابات عيادات لسا.';
        $$('[data-rm]', sheet).forEach(b => b.onclick = async () => {
          if (!confirm(`إلغاء صلاحية ${b.dataset.rm}؟ ما عاد بيقدر يشوف أي شي.`)) return;
          await Sync.rpc('remove_staff', { p_email: b.dataset.rm }); drawStaff();
        });
      } catch { $('#staffList').textContent = 'بدها إنترنت لتظهر.'; }
    };
    $('#staffForm').onsubmit = async e => {
      e.preventDefault();
      const fm = e.target;
      try {
        const r = await Sync.rpc('assign_staff', { p_email: fm.email.value, p_clinic: fm.clinic.value });
        if (r === 'no_user') return alert('ما في حساب بهالإيميل. اعمله أولاً من Supabase ← Authentication ← Users ← Add user.');
        if (r === 'is_owner') return alert('هاد حسابك أنت.');
        fm.email.value = ''; toast('انربط الحساب'); drawStaff();
      } catch { alert('ما زبط. تأكد من الإنترنت.'); }
    };
    drawStaff();
  }
}
async function saveClinicOrder() {
  for (const [i, c] of clinics.entries()) if (c.order !== i) { c.order = i; await DB.save('clinics', c); }
}
function accountSheet() {
  const sheet = openModal(`
    <h3>الحساب</h3>
    <p>داخل باسم <bdi>${esc(Sync.session?.email)}</bdi></p>
    <div class="actions">
      <button class="btn" id="syncNow">مزامنة الآن</button>
      <button class="btn danger" id="logout">تسجيل خروج</button>
    </div>
    <div id="verBox"></div>
    <div class="sheet-actions"><button class="btn primary" data-cancel>تم</button></div>`);
  versionLine().then(h => { const b = $('#verBox'); if (b) b.innerHTML = h; });
  $('#syncNow').onclick = () => { Sync.syncNow(); toast('عم يزامن…'); };
  $('#logout').onclick = logout;
  $('[data-cancel]', sheet).onclick = closeModal;
}
async function logout() {
  const n = await Sync.countDirty();
  if (!confirm(n ? `في ${n} تعديل ما انبعت للسيرفر لسا (بدها إنترنت). إذا طلعت هلق بيضيعوا. متأكد؟` : 'تسجيل خروج؟ البيانات بتنمسح من هالجهاز (وبتضل على السيرفر).')) return;
  await Sync.logout(); location.replace(location.pathname);
}

/* ---------- النسخ الاحتياطي ---------- */
const toDataUrl = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
async function exportBackup() {
  toast('عم يجهّز النسخة…');
  const data = { app: 'clinics', version: 2, exportedAt: new Date().toISOString() };
  for (const s of ['clinics', 'patients', 'visits', 'appts']) data[s] = await DB.all(s);
  data.images = [];
  for (const im of await DB.all('images')) data.images.push({ ...im, blob: await toDataUrl(im.blob) });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `clinics-backup-${todayStr()}.json`;
  a.click();
  store.set('lastBackup', todayStr());
  $('#lastBackup') && ($('#lastBackup').textContent = `آخر تصدير: ${fmtD(todayStr())}`);
}
async function importBackup() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => {
    try {
      const data = JSON.parse(await i.files[0].text());
      if (data.app !== 'clinics') throw new Error();
      if (!confirm(`النسخة فيها ${data.patients.length} مريض. الاستيراد بيستبدل كل البيانات الحالية على هالجهاز. متابعة؟`)) return;
      toast('عم يستورد…');
      for (const s of DB.SYNCED) await DB.clear(s);
      for (const s of ['clinics', 'patients', 'visits', 'appts']) for (const r of data[s] || []) await DB.put(s, { ...r, _dirty: 1 });
      for (const im of data.images) await DB.put('images', { ...im, _dirty: 1, blob: await (await fetch(im.blob)).blob() });
      if (!data.appts) await DB.metaSet('apptsMigrated', 0);
      await migrateAppts();
      await loadClinics(); closeModal(); location.hash = '#/'; route(); toast('تم الاستيراد');
      if (mode === 'owner') Sync.syncNow();
    } catch { alert('الملف مو نسخة احتياطية صحيحة من هالتطبيق.'); }
  };
  i.click();
}

/* ---------- ترحيل: المواعيد كانت جوّا الجلسات، صارت جدول لحالها ---------- */
async function migrateAppts() {
  if (await DB.metaGet('apptsMigrated')) return;
  const visits = await DB.all('visits');
  for (const p of await DB.all('patients')) {
    const last = visits.filter(v => v.patientId === p.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)[0];
    if (last && (last.nextTBD || last.nextDate))
      await DB.save('appts', { id: DB.uid(), patientId: p.id, clinicId: p.clinicId, date: last.nextDate || '', tbd: !!last.nextTBD, status: 'scheduled', visitId: last.id });
  }
  await DB.metaSet('apptsMigrated', 1);
}

/* ---------- تسجيل الدخول وكلمة سر التشفير ---------- */
function screen(html) {
  $('#clinicsBar').hidden = true; $('#syncBtn').hidden = true; $('#btnSettings').hidden = true;
  $('#title').textContent = 'عياداتي';
  $('#main').innerHTML = `<div class="auth-card card">${html}</div>`;
}
function showLogin() {
  screen(`
    <div class="auth-icon">${ICON.lock}</div>
    <h2>تسجيل الدخول</h2>
    <form id="loginForm">
      <label class="field"><span>الإيميل</span><input type="email" name="email" required dir="ltr" autocomplete="username"></label>
      <label class="field"><span>كلمة السر</span><input type="password" name="password" required dir="ltr" autocomplete="current-password"></label>
      <p class="form-error" id="err" hidden></p>
      <button class="btn primary wide" type="submit">دخول</button>
    </form>`);
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = $('[type=submit]', f), err = $('#err');
    btn.disabled = true; err.hidden = true;
    try {
      await Sync.login(f.email.value, f.password.value);
      Sync.isOwner() ? showUnlock() : startSynced();
    } catch (x) {
      err.hidden = false;
      err.textContent = x.message === 'no_profile' ? 'الحساب موجود بس ما إلو صلاحية لسا. اطلب من الطبيب يربطه بعيادة.'
        : !navigator.onLine || x instanceof TypeError ? 'ما في اتصال بالإنترنت.'
        : 'الإيميل أو كلمة السر غلط.';
      btn.disabled = false;
    }
  };
}
async function showUnlock() {
  screen('<p class="muted">عم يتحقق…</p>');
  let first;
  try { first = !(await Sync.hasEncryptionSetup()); }
  catch { screen(`<p>بدها إنترنت لأول مرة.</p><button class="btn primary" onclick="showUnlock()">إعادة المحاولة</button>`); return; }
  screen(`
    <div class="auth-icon">${ICON.lock}</div>
    <h2>${first ? 'اختار كلمة سر التشفير' : 'كلمة سر التشفير'}</h2>
    <p class="muted">${first
      ? 'هي غير كلمة سر الحساب. فيها بتنشفّر البيانات الطبية والصور قبل ما تطلع من جهازك، ولا Supabase ولا العيادات بيقدروا يقروها.<br><b class="warn-text">إذا نسيتها، البيانات المشفّرة على السيرفر ما بترجع أبداً.</b> اكتبها بمكان آمن.'
      : 'نفس كلمة السر اللي اخترتها أول مرة. بتنطلب مرة وحدة على كل جهاز.'}</p>
    <form id="unlockForm">
      <label class="field"><span>كلمة سر التشفير</span><input type="password" name="p1" required minlength="10" dir="ltr" autocomplete="new-password"></label>
      ${first ? '<label class="field"><span>أعدها مرة تانية</span><input type="password" name="p2" required dir="ltr" autocomplete="new-password"></label><p class="muted" style="font-size:13px">10 أحرف على الأقل. جملة طويلة أحسن من كلمة معقّدة.</p>' : ''}
      <p class="form-error" id="err" hidden></p>
      <button class="btn primary wide" type="submit">متابعة</button>
      <button class="btn wide" type="button" id="out" style="margin-top:8px">تسجيل خروج</button>
    </form>`);
  $('#out').onclick = async () => { await Sync.logout(); location.replace(location.pathname); };
  $('#unlockForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = $('[type=submit]', f), err = $('#err');
    err.hidden = true;
    if (first && f.p1.value !== f.p2.value) { err.hidden = false; err.textContent = 'كلمتين السر مو متطابقتين.'; return; }
    btn.disabled = true; btn.textContent = 'عم يجهّز…';
    try { await Sync.unlock(f.p1.value); startSynced(); }
    catch (x) {
      err.hidden = false; err.textContent = x.message === 'wrong_pass' ? 'كلمة سر التشفير غلط.' : 'ما زبط. تأكد من الإنترنت.';
      btn.disabled = false; btn.textContent = 'متابعة';
    }
  };
}

/* ---------- إجبار التحديث: إذا في نسخة أحدث على الموقع، بتطلع شاشة وحدة بدل التطبيق ---------- */
function showUpdateWall(v) {
  if ($('#updWall')) return;
  const w = document.createElement('div');
  w.id = 'updWall';
  w.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;font-family:inherit';
  w.innerHTML = `<div style="font-size:2.4rem">⬇</div><h2 style="margin:0">في تحديث جديد</h2><p class="muted" style="margin:0;max-width:320px">لازم تحدّث التطبيق عشان يكمّل. بياناتك ما رح تنمسح.</p><p class="muted" style="margin:0;font-size:.8rem">نسختك ${APP_VERSION} ← الجديدة v${v}</p><button class="btn primary" id="updGo">تحديث الآن</button>`;
  document.body.appendChild(w);
  $('#updGo').onclick = async () => {
    $('#updGo').disabled = true; $('#updGo').textContent = 'عم يحدّث…';
    try {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      for (const k of await caches.keys()) if (k.startsWith('clinics-')) await caches.delete(k);
    } catch { }
    location.reload();
  };
}
async function forceUpdateCheck() {
  if (!navigator.onLine || !location.protocol.startsWith('http')) return;
  try {
    const r = await fetch('sw.js?c=' + Date.now(), { cache: 'no-store' });
    const m = (await r.text()).match(/const VERSION = 'v(\d+)'/);
    if (m && +m[1] > +APP_VERSION.slice(1)) showUpdateWall(m[1]);
  } catch { }
}

/* ---------- التشغيل ---------- */
async function loadClinics() {
  clinics = (await DB.all('clinics')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (!clinics.length && !isStaff()) {
    clinics = Array.from({ length: 10 }, (_, i) => ({ id: DB.uid() + i, name: CLINIC_NAMES[i], color: COLORS[i], order: i }));
    for (const c of clinics) await DB.save('clinics', c);
    await DB.metaSet('clinicNames1', 1);
  }
  /* مرة وحدة: تسمية العيادات الموجودة بالأسماء الجديدة حسب الترتيب (الأسماء التانية بالإعدادات ما بتنلمس بعدها) */
  if (clinics.length && !isStaff() && !(await DB.metaGet('clinicNames1'))) {
    for (const [i, c] of clinics.entries()) if (CLINIC_NAMES[i] && c.name !== CLINIC_NAMES[i]) { c.name = CLINIC_NAMES[i]; await DB.save('clinics', c); }
    await DB.metaSet('clinicNames1', 1);
  }
}
function route() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  window.scrollTo(0, 0);
  if (isStaff()) {
    const id = Sync.profile.clinic_id;
    if (!clinicById(id)) { $('#main').innerHTML = '<div class="empty-state">ما في عيادة مربوطة بهالحساب. تواصل مع الطبيب.</div>'; return; }
    const [, t, pid] = location.hash.slice(1).split('/');
    return t === 'p' && pid ? renderPatient(pid) : renderClinic(id);
  }
  const [, type, id] = location.hash.slice(1).split('/');
  if (type === 'p') return renderPatient(id);
  if (type === 'c') return renderClinic(id);
  const last = store.get('lastClinic');
  location.replace(`#/c/${clinicById(last) ? last : clinics[0].id}`);
}

/* تنقّل سريع بالكيبورد: Alt + رقم العيادة (1..9، و0 للعاشرة) */
document.addEventListener('keydown', e => {
  if (isStaff() || !e.altKey || !/^[0-9]$/.test(e.key)) return;
  const c = clinics[e.key === '0' ? 9 : +e.key - 1];
  if (c) { e.preventDefault(); location.hash = `#/c/${c.id}`; }
});

/* مؤشر المزامنة فوق */
function wireSyncBadge() {
  const b = $('#syncBtn'); b.hidden = false;
  const TXT = { idle: '…', syncing: 'عم يزامن…', ok: 'متزامن', offline: 'بدون إنترنت', error: 'خطأ بالمزامنة' };
  Sync.subscribe(s => { b.textContent = TXT[s.status] || ''; b.dataset.s = s.status; b.title = s.error || (s.last ? 'آخر مزامنة: ' + new Date(s.last).toLocaleString('ar-SY-u-nu-latn') : ''); });
  b.onclick = () => { if (Sync.state.status === 'error') toast('خطأ: ' + Sync.state.error.slice(0, 120)); Sync.syncNow(); };
}

async function startSynced() {
  mode = Sync.isOwner() ? 'owner' : 'staff';
  if (!(await DB.metaGet('firstPull'))) {
    screen('<p class="muted">عم يجيب البيانات من السيرفر…</p>');
    try {
      if (mode === 'owner' && !(await DB.metaGet('initMarked'))) {   // البيانات الموجودة على الجهاز من قبل: لازم تنرفع
        for (const s of DB.SYNCED) for (const r of await DB.all(s)) if (!r._dirty) { r._dirty = 1; r.updatedAt ||= Date.now(); await DB.put(s, r); }
        await DB.metaSet('initMarked', 1);
      }
      await Sync.pull();
      await DB.metaSet('firstPull', 1);
    } catch (e) {
      console.warn(e);
      screen(`<p>ما قدر يجيب البيانات. تأكد من الإنترنت.</p><button class="btn primary" id="retry">إعادة المحاولة</button>`);
      $('#retry').onclick = startSynced; return;
    }
  }
  $('#btnSettings').hidden = false;
  wireSyncBadge();
  Sync.onPulled = async () => {
    await loadClinics();
    if ($('#modal').hidden && $('#lightbox').hidden) route(); else pendingRender = true;
  };
  Sync.onSignedOut = () => location.replace(location.pathname);
  await loadClinics();
  route();
  Sync.start();
  Sync.refreshProfile().then(async r => {
    if (r === 'revoked') { alert('انلغت صلاحية هالحساب.'); await Sync.logout(); location.replace(location.pathname); }
    else if (r === 'changed') location.reload();
  });
}

$('#btnSettings').onclick = settings;
window.addEventListener('hashchange', () => { if (mode !== 'auth') route(); });
(async () => {
  await DB.open();
  await migrateAppts();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
  forceUpdateCheck();
  if (Sync.enabled) {
    mode = 'auth';
    if (!Sync.session || !Sync.profile) return showLogin();
    if (Sync.isOwner() && !(await Sync.loadKey())) return showUnlock();
    return startSynced();
  }
  await loadClinics();
  route();
})();




















