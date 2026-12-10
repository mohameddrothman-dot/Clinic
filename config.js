/* =========================================================
   config.js — ربط التطبيق بـ Supabase
   إذا الخانتين فاضيين: التطبيق بيشتغل على الجهاز بس (بدون حسابات ومزامنة).
   المفتاح هون هو المفتاح العلني (publishable/anon): مصمم ليكون علني. الحماية من قواعد السيرفر.
   ⚠️ لا تحط هون أبداً مفتاح service_role أو secret.
   ========================================================= */
window.SYNC_CONFIG = {
  url: 'https://xrryqogbmltkchnsvtso.supabase.co',
  anonKey: 'sb_publishable_m1n2ffpv0Bn4QipFvq9VYg_9svZ49fi',
};
