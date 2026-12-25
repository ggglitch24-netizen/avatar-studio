# إزاي التحديثات بتتنشر وتوصل للمستخدم (T10)

## اللي موجود دلوقتي

- **موقع التحديثات**: مجلد `site/` (صفحة تحميل عربية + `updates/latest.json`).
  البرنامج فيه زرار «التحقق من التحديثات» بيقرا `latest.json` من النطاق
  `avatar-studio-updates.vercel.app` ويقارن الإصدار بـ `APP_VERSION`.
  لو فيه أحدث: بيوري ملاحظات الإصدار ولينك التحميل.
- **ملفات التثبيت**: `Setup.exe` + `latest.yml` + `.blockmap` بتتبني في
  GitHub Actions على ويندوز (`.github/workflows/build-windows.yml`) وتترفع
  على GitHub Release لما يتعمل tag بصيغة `v1.2.3`.
- **التثبيت التلقائي جوه البرنامج**: `electron-updater` جاهز في الـ main
  process، ومش بيشتغل غير لما: (1) الـ publish في `package.json` يتشال منه
  `TODO_OWNER/TODO_REPO` ويتحط ريبو GitHub الحقيقي، و(2) البرنامج يتبني
  كنسخة مثبتة (packaged). لحد ما الريبو يتربط، الزرار بيتحقق وبيوري اللينك.

## خطوات نشر أي تحديث جديد (لما تطلب تعديل)

1. ننفّذ التعديل + اختباراته ونعمل commit.
2. نزوّد `version` في `package.json` ونفس الرقم في `APP_VERSION` جوه
   `src/renderer/src/App.tsx` (ونكتب تنبيه اختبار بيمنع الاختلاف مستقبلًا).
3. نحدّث `site/updates/latest.json`: نفس رقم الإصدار + `notes` عربية +
   `downloadUrl` (لينك أصل الـ Release على GitHub).
4. نعمل tag `v<الإصدار>` وندفع للريبو → CI يبني `Setup.exe` ويرفعه مع
   `latest.yml`/`.blockmap` على Release.
5. ننشر مجلد `site/` على Vercel (انظر خطوة النشر اليدوية تحت).
6. المستخدم يفتح البرنامج → الإعدادات → «التحقق من التحديثات» → يظهر
   الإصدار الجديد وملاحظاته ولينك التحميل.

## نشر موقع التحديثات على Vercel (خطوة يدوية واحدة — التوكن الحالي قراءة فقط)

جرّبنا النشر من هنا بـ Vercel connector: الاعتماديات سليمة وقراءة المشاريع
شغالة، لكن إنشاء مشروع اترفض بـ `Access denied` (صلاحيات التوكن قراءة).
الحل بأي طريقة من دول — من غير ما تبعت أي توكن لحد:

- **من المتصفح**: vercel.com → Add New Project → ارفع مجلد `site/` كمشروع
  static (Framework Preset: Other، مفيش Build Command) → Deploy. سمّي
  المشروع `avatar-studio-updates` عشان النطاق يبقى
  `avatar-studio-updates.vercel.app` زي ما البرنامج متوقع.
- **أو CLI على جهازك**: 

```powershell
cd avatar-studio\site
npx vercel deploy --prod
```

بعد النشر، زرار «التحقق من التحديثات» في البرنامج هيشتغل على طول
(للإصدار الحالي 0.1.0 هيقول «أنت على أحدث إصدار»).

## ملحوظة صدق

- المثبّت على ويندوز لسه ما اتبناش بنجاح هنا: التجميع من لينكس بيقف عند
  Wine (مش متثبت في البيئة دي). البناء الصح بيحصل على Windows CI بعد
  ما الكود يترفع لريبو GitHub.
- من غير توقيع كود (code signing) ويندوز هيطلّع تحذير SmartScreen أول مرة.
