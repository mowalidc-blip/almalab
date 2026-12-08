# طبقة التطبيق والإشعارات — الملعب

الملفات دي بتتحط في **جذر الريبو** (فوق `index.html` مباشرة).

## التشغيل

```bash
node tools/build-pages.mjs     # البيلد العادي
node tools/pwa-build.mjs       # الطبقة الجديدة (لازم بعد البيلد)
```

`pwa-build.mjs` بيعمل تلات حاجات:

1. يقرأ صفحات `match/*.html` و`competition/*.html` ويولّد:
   - `data/pwa/comps.json` — البطولات وفرقها (لواجهة اختيار الفرق)
   - `data/pwa/fixtures/YYYY-MM-DD.json` — مباريات كل يوم (الـ Worker بيقرأها)
   - `data/pwa/index.json` — الأيام المتاحة
2. يكتب `assets/pwa-config.js` من `pwa.config.json`.
3. يحقن في كل صفحة: المانيفست، أيقونة الآيفون، `pwa.css`، `pwa.js`، زر 🔔 في
   الهيدر، ورابط «إشعارات الأهداف» في الفوتر. الحقن متعلّم بـ `<!--pwa:head-->`
   فالتشغيل التاني مش بيكرر حاجة.

وبيولّد صفحتين: `follow.html` و`offline.html`، وبيضيف قسم الإشعارات في
`privacy.html` (مرة واحدة).

## الإعداد

`pwa.config.json`:

```json
{
  "siteUrl": "https://almalab.vercel.app",
  "workerUrl": "https://almalab-goals.<account>.workers.dev",
  "vapidPublicKey": "<المفتاح العام>"
}
```

قبل ما تملأهم، الموقع بيفتح عادي والإشعارات بتقول للقارئ إنها لسه مش متظبطة.

## الهيدرز

`vercel.headers.snippet.json` بيتدمج جوه `vercel.json` الموجود (متستبدلوش)، عشان
`sw.js` ميتكاشش والمانيفست يتقدم بنوعه الصح.

## ملاحظات

- المسارات المضافة كلها مطلقة (`/assets/...`) عشان تشتغل من أي عمق.
- `sw.js` لازم يفضل في الجذر عشان يتحكم في كل الموقع.
- التفاصيل الكاملة والخطوات بالترتيب في `PWA-RUNBOOK.md`.
