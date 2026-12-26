به‌روزرسانی جکسی — نسخهٔ ۱٫۳ (فقط فایل‌های تغییرکرده)
=====================================================

این فایل راهنماست؛ آپلودش نکن.

چطوری جایگزین کنم؟
1) این ZIP رو از حالت فشرده دربیار.
2) توی GitHub، مخزنت رو باز کن ← Add file ← Upload files.
3) این‌ها رو بکش داخل صفحه (با همین پوشه‌ها، تا فایل‌های هم‌اسم جایگزین بشن):
      پوشهٔ native      (فایل‌های جدید/عوض‌شده داخلش)
      پوشهٔ scripts
      پوشهٔ www
      پوشهٔ .github     (اگه نرفت: فایل build-workflow.yml.txt رو توی
                         .github/workflows/build.yml بچسبون)
      فایل README-FA.md
      فایل build-workflow.yml.txt
4) Commit changes ← بیلد خودش شروع می‌شه. وقتی سبز شد، APK رو از Releases یا Artifacts بردار.

فایل‌های این بسته (همه جایگزین فایل قبلی‌ان، به‌جز مورد «جدید»):
  native/java/JexiNativePlugin.java
  native/java/VoskEngine.java
  native/comp/wake/JexiListenService.java
  native/comp/wake/JexiWakePlugin.java
  native/comp/voice/JexiVoicePlugin.java
  scripts/patch_android.py
  scripts/build.sh
  www/index.html
  www/js/app.js
  www/js/learn.js
  www/js/nlu.js
  www/js/persona.js
  www/js/skills.js
  www/js/store.js
  www/js/tools.js
  www/js/voicekit.js
  www/js/wake.js
  www/js/translit.js        ← جدید
  .github/workflows/build.yml  و  build-workflow.yml.txt  (برای اطمینان از آخرین نسخهٔ بیلد)
  README-FA.md

چیزی برای حذف نیست.
اگه بعد از بیلد، اسم APK دوباره «brain» نداشت: صفحهٔ Summary همون اجرا (Actions ← اجرا ← بالای صفحه)
دلیل شکست رو نشون می‌ده؛ متنش رو برای من بفرست.
