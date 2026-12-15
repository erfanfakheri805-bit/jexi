#!/usr/bin/env python3
"""Runs after `npx cap add android`: copies native code, adds permissions,
services, signing and dependencies to the generated Android project."""
import pathlib, re, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = ROOT / "android" / "app"
MAIN = APP / "src" / "main"
JAVA_DIR = MAIN / "java" / "com" / "jexi" / "assistant"
RES = MAIN / "res"
NATIVE = ROOT / "native"
KEYSTORE = (ROOT / "signing" / "jexi.keystore").as_posix()


def die(msg):
    print("PATCH ERROR:", msg)
    sys.exit(1)


if not APP.exists():
    die("android/app not found - did `npx cap add android` run?")

# 1) native java sources -------------------------------------------------
JAVA_DIR.mkdir(parents=True, exist_ok=True)
for f in (NATIVE / "java").glob("*.java"):
    shutil.copy(f, JAVA_DIR / f.name)
    print("java:", f.name)

# 2) resources -----------------------------------------------------------
for src in (NATIVE / "res").rglob("*"):
    if src.is_file():
        dst = RES / src.relative_to(NATIVE / "res")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(src, dst)
        print("res:", dst.relative_to(RES))

# launcher name (Persian) + splash background
sx = RES / "values" / "strings.xml"
if sx.exists():
    t = sx.read_text(encoding="utf-8")
    t = re.sub(r'(<string name="app_name">).*?(</string>)', r"\1جکسی\2", t)
    t = re.sub(r'(<string name="title_activity_main">).*?(</string>)', r"\1جکسی\2", t)
    sx.write_text(t, encoding="utf-8")
st = RES / "values" / "styles.xml"
if st.exists():
    t = st.read_text(encoding="utf-8")
    t2 = t.replace("@drawable/splash", "@color/jexi_ic_bg")
    if t2 != t:
        st.write_text(t2, encoding="utf-8")
        print("styles: splash background recolored")

# 3) manifest ------------------------------------------------------------
mf = MAIN / "AndroidManifest.xml"
s = mf.read_text(encoding="utf-8")
if "JexiAccessibilityService" not in s:
    perms = [
        "android.permission.INTERNET",
        "android.permission.ACCESS_NETWORK_STATE",
        "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS",
        "android.permission.CALL_PHONE",
        "android.permission.SEND_SMS",
        "android.permission.READ_CONTACTS",
        "android.permission.VIBRATE",
        "android.permission.WAKE_LOCK",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION",
        "android.permission.QUERY_ALL_PACKAGES",
        "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
        "com.android.alarm.permission.SET_ALARM",
    ]
    perm_xml = "".join(
        '    <uses-permission android:name="%s" />\n' % p
        for p in perms
        if 'android:name="%s"' % p not in s
    )
    queries = """    <queries>
        <intent><action android:name="android.intent.action.MAIN" /><category android:name="android.intent.category.LAUNCHER" /></intent>
        <intent><action android:name="android.intent.action.TTS_SERVICE" /></intent>
        <intent><action android:name="android.speech.RecognitionService" /></intent>
        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>
        <intent><action android:name="android.intent.action.DIAL" /></intent>
        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="smsto" /></intent>
    </queries>
"""
    if "<application" not in s:
        die("no <application> in manifest")
    s = s.replace("<application", perm_xml + queries + "    <application", 1)
    services = """
        <service
            android:name=".JexiAccessibilityService"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/jexi_accessibility_config" />
        </service>

        <service
            android:name=".JexiNotificationListener"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>
"""
    idx = s.rfind("</application>")
    if idx < 0:
        die("no </application> in manifest")
    s = s[:idx] + services + "    " + s[idx:]
    if "windowSoftInputMode" not in s:
        s = s.replace('android:launchMode="singleTask"', 'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"', 1)
    mf.write_text(s, encoding="utf-8")
    print("manifest patched")

# 4) gradle: signing + dependencies --------------------------------------
bg = APP / "build.gradle"
g = bg.read_text(encoding="utf-8")
if "jexiSigning" not in g:
    g += """

// ---- Jexi additions (appended by scripts/patch_android.py) ----
android {
    signingConfigs {
        jexiSigning {
            storeFile file('%s')
            storePassword 'jexi-assistant'
            keyAlias 'jexi'
            keyPassword 'jexi-assistant'
            storeType 'pkcs12'
        }
    }
    defaultConfig {
        ndk {
            abiFilters 'arm64-v8a', 'armeabi-v7a'
        }
    }
    buildTypes {
        release {
            signingConfig signingConfigs.jexiSigning
        }
    }
    lint {
        checkReleaseBuilds false
        abortOnError false
    }
}

dependencies {
    implementation 'com.alphacephei:vosk-android:0.3.47'
    implementation 'net.java.dev.jna:jna:5.13.0@aar'
}
""" % KEYSTORE
    bg.write_text(g, encoding="utf-8")
    print("build.gradle patched")

print("patch done")
