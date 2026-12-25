# تجهيز جهازك الويندوز (Windows 10 2004+ أو Windows 11)

> الخطوات دي على جهازك انت (الوكيل هنا لينكس ومش هيقدر يعملها عنك).
> كل أمر مكتوب هنا من المصادر الرسمية بس. متثبّتش أي حاجة من أي مصدر
> تاني بأسماء مشابهة.

## 1) الأدوات الأساسية

- **Git** و **GitHub CLI** و **Node.js 24 LTS** (24.11 أو أحدث) و
  **Visual Studio Build Tools** (Workload الـ C++ فقط — ده لازم عشان
  المكتبات الأصلية زي `uiohook-napi` وloopback الصوت تتبني):

```powershell
winget install Git.Git
winget install GitHub.cli
winget install OpenJS.NodeJS.LTS
winget install Microsoft.VisualStudio.2022.BuildTools
```

بعدها اقفل وافتح التيرمينال وشغّل:

```powershell
git --version; node --version; npm --version; gh --version
gh auth login
```

لازم Node يطلع 24.x. لو طلع أقل، نزّل Node 24 LTS من nodejs.org
وعدّل الـ PATH.

## 2) تثبيت REA

REA يتركّب من المصادر الرسمية دي بس: `github.com/morluto/rea` أو
`rea.tools` أو حزمة npm اسمها `rea-agents`. من مجلد موثوق **خارج**
مجلد المشروع (مثلًا `C:\Users\<you>\tools`):

```powershell
npx rea-agents setup
```

اختار الوكيل (agent) بتاعك ووافق على خطة التثبيت بعد ما تقراها
(هتعمل نسخة احتياطية من إعداداتك الأول). على ويندوز لو التثبيت
التلقائي ما سجّلش الأداة، امشِ على `docs/getting-started/installation.md`
في ريبو `morluto/rea`. بعدها **اقفل الوكيل وافتحه تاني** وبعدين:

```powershell
npx rea-agents --help
```

لو الأوامر ظهرت فـ REA شغال. ملحوظة: REA للفهم والفحص بس — احنا مش
هننسخ كود veadotube ولا هنحط الـ exe بتاعه جوه برنامجنا؛ بنقرأ وسائقه
الرسمية وبنكتب تنفيذنا الخاص.

## 3) تثبيت الـ Skills

من جوه مجلد المشروع:

```powershell
npx skills add vercel-labs/skills --skill find-skills
npx skills add obra/superpowers
npx skills add anthropics/skills --skill frontend-design
npx skills add anthropics/skills --skill webapp-testing
```

وبعدين دور على أي مهارة إضافية بنفس الطريقة
`npx skills find electron` (أو webrtc / web audio) — اقرأ `SKILL.md`
بتاعة أي مهارة قبل ما تستخدمها، ومتثبّتش حاجة من مصدر مجهول من غير
ما نتأكد سوا.

## 4) إيه اللي بيحصل بعد كده

- بنبدأ T1 (هيكل البرنامج + أول Setup.exe) بعد ما توافق على الخطة.
- فيه اختبارات يدوية لازم انت تعملها عشان أنا مقدرش: سماع المؤثرات
  وتقييمها، تجربة مايك الموبايل الحقيقي، والاختصارات واللعبة في المقدمة.
  بنقولك الخطوات بالظبط وقتها.
- من غير توقيع كود (code signing) ويندوز هيطلع تحذير SmartScreen وقت
  التثبيت — ده طبيعي وهنكتبلك تعدّيه إزاي في الدليل.
