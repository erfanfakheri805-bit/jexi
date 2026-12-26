#!/usr/bin/env python3
"""Runs after `npx cap add android`. Copies native code, adds permissions/services/signing/dependencies.

  --components brain,assist,wake,msgs,voice   optional parts to include (any subset, default: none)
  --no-vosk                                   leave out the offline speech library (smallest risk)
Exit code 20 = a prerequisite of the 'brain' component is not available (the build then falls back).
"""
import argparse, io, os, pathlib, re, shutil, sys, urllib.request, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
AND = ROOT / "android"
APP = AND / "app"
MAIN = APP / "src" / "main"
JAVA_DIR = MAIN / "java" / "com" / "jexi" / "assistant"
RES = MAIN / "res"
NATIVE = ROOT / "native"
KEYSTORE = (ROOT / "signing" / "jexi.keystore").as_posix()


def log(*a):
    print("[patch]", *a, flush=True)


def die(msg, code=1):
    print("PATCH ERROR:", msg, flush=True)
    sys.exit(code)


def http_get(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def copy_files(src, dst, pattern="*"):
    if not src.exists():
        return
    dst.mkdir(parents=True, exist_ok=True)
    for f in src.glob(pattern):
        if f.is_file():
            shutil.copy(f, dst / f.name)
            log("copied", f.name)


def copy_tree(src, dst):
    if not src.exists():
        return
    for f in src.rglob("*"):
        if f.is_file():
            d = dst / f.relative_to(src)
            d.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(f, d)


# ---------------------------------------------------------------- full-tier prerequisites
def prepare_brain():
    """Looks at the real LiteRT-LM package before we use it. Returns settings or exits with code 20."""
    if os.environ.get("JEXI_FAKE_LITERT"):
        return {"ver": "0.0.0", "min_sdk": 26, "kgp": "2.2.20"}
    base = "https://dl.google.com/dl/android/maven2/com/google/ai/edge/litertlm/litertlm-android/"
    try:
        meta = http_get(base + "maven-metadata.xml", 60).decode("utf-8", "replace")
    except Exception as e:
        die("cannot read LiteRT-LM metadata: %s" % e, 20)
    rel = re.search(r"<release>([^<]+)</release>", meta)
    versions = re.findall(r"<version>([^<]+)</version>", meta)
    stable = [v for v in versions if re.fullmatch(r"\d+(\.\d+)*", v)]
    ver = rel.group(1) if rel and re.fullmatch(r"\d+(\.\d+)*", rel.group(1)) else (stable[-1] if stable else None)
    if not ver:
        die("no stable LiteRT-LM version found", 20)
    log("LiteRT-LM version:", ver)
    try:
        aar = http_get("%s%s/litertlm-android-%s.aar" % (base, ver, ver), 400)
    except Exception as e:
        die("cannot download the LiteRT-LM package: %s" % e, 20)
    z = zipfile.ZipFile(io.BytesIO(aar))
    names = z.namelist()
    manifest = z.read("AndroidManifest.xml").decode("utf-8", "replace") if "AndroidManifest.xml" in names else ""
    m = re.search(r'minSdkVersion="(\d+)"', manifest)
    min_sdk = int(m.group(1)) if m else 26
    abis = sorted({n.split("/")[1] for n in names if n.startswith("jni/") and n.endswith(".so")})
    log("package minSdk:", min_sdk, "abis:", abis)
    need = ["Engine", "EngineConfig", "Backend", "Conversation", "ConversationConfig", "Contents", "Message", "SamplerConfig"]
    try:
        jar = zipfile.ZipFile(io.BytesIO(z.read("classes.jar")))
        have = set(jar.namelist())
    except Exception as e:
        die("LiteRT-LM classes.jar unreadable: %s" % e, 20)
    missing = [c for c in need if "com/google/ai/edge/litertlm/%s.class" % c not in have]
    sample = sorted(n for n in have if n.startswith("com/google/ai/edge/litertlm/") and "$" not in n)[:60]
    log("LiteRT-LM classes (first 60):", [n.split("/")[-1] for n in sample])
    if missing:
        log("WARNING: expected classes not found at the usual place (the compiler will decide):", missing)
    kgp = "2.1.0"
    try:
        kmeta = http_get("https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-gradle-plugin/maven-metadata.xml", 60).decode()
        kv = set(re.findall(r"<version>([^<]+)</version>", kmeta))
        for v in ["2.2.20", "2.2.21", "2.2.10", "2.2.0", "2.1.21", "2.1.20", "2.1.10", "2.1.0"]:
            if v in kv:
                kgp = v
                break
    except Exception as e:
        log("kotlin plugin lookup failed, using", kgp, e)
    return {"ver": ver, "min_sdk": max(min_sdk, 24), "kgp": kgp}


# ---------------------------------------------------------------- manifest
def patch_manifest(comps):
    mf = MAIN / "AndroidManifest.xml"
    s = mf.read_text(encoding="utf-8")
    if "JexiAccessibilityService" in s:
        return
    perms = [
        "android.permission.INTERNET", "android.permission.ACCESS_NETWORK_STATE", "android.permission.RECORD_AUDIO",
        "android.permission.MODIFY_AUDIO_SETTINGS", "android.permission.CALL_PHONE", "android.permission.SEND_SMS",
        "android.permission.READ_CONTACTS", "android.permission.VIBRATE", "android.permission.WAKE_LOCK",
        "android.permission.POST_NOTIFICATIONS", "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.QUERY_ALL_PACKAGES", "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
        "com.android.alarm.permission.SET_ALARM",
    ]
    if "wake" in comps:
        perms += ["android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_MICROPHONE",
                  "android.permission.SYSTEM_ALERT_WINDOW", "android.permission.USE_FULL_SCREEN_INTENT"]
    if "voice" in comps:
        perms += ["android.permission.REQUEST_INSTALL_PACKAGES"]
    perm_xml = "".join('    <uses-permission android:name="%s" />\n' % p for p in perms if 'android:name="%s"' % p not in s)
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
    if "assist" in comps:
        services += """
        <service
            android:name=".JexiInteractionService"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_VOICE_INTERACTION">
            <meta-data
                android:name="android.voice_interaction"
                android:resource="@xml/jexi_interaction_service" />
            <intent-filter>
                <action android:name="android.service.voice.VoiceInteractionService" />
            </intent-filter>
        </service>

        <service
            android:name=".JexiSessionService"
            android:exported="true"
            android:permission="android.permission.BIND_VOICE_INTERACTION" />
"""
    if "wake" in comps:
        services += """
        <service
            android:name=".JexiListenService"
            android:exported="false"
            android:foregroundServiceType="microphone" />
"""
    idx = s.rfind("</application>")
    if idx < 0:
        die("no </application> in manifest")
    s = s[:idx] + services + "    " + s[idx:]
    if "windowSoftInputMode" not in s:
        s = s.replace('android:launchMode="singleTask"', 'android:launchMode="singleTask"\n            android:windowSoftInputMode="adjustResize"', 1)
    mf.write_text(s, encoding="utf-8")
    log("manifest patched")


# ---------------------------------------------------------------- gradle
def patch_gradle(comps, novosk, brain):
    g = APP / "build.gradle"
    t = g.read_text(encoding="utf-8")
    if "jexiSigning" in t:
        return
    if "brain" in comps:
        rb = AND / "build.gradle"
        r = rb.read_text(encoding="utf-8")
        m = re.search(r"^(\s*)classpath\s+['\"]com\.android\.tools\.build:gradle:[^'\"]+['\"]\s*$", r, re.M)
        if not m:
            die("cannot find the Android Gradle plugin line in android/build.gradle", 21)
        r = r[: m.end()] + "\n%sclasspath 'org.jetbrains.kotlin:kotlin-gradle-plugin:%s'" % (m.group(1), brain["kgp"]) + r[m.end():]
        rb.write_text(r, encoding="utf-8")
        m2 = re.search(r"^apply plugin: ['\"]com\.android\.application['\"]\s*$", t, re.M)
        if not m2:
            die("cannot find the application plugin line in app/build.gradle", 22)
        t = t[: m2.end()] + "\napply plugin: 'kotlin-android'" + t[m2.end():]
        vg = AND / "variables.gradle"
        if vg.exists():
            v = vg.read_text(encoding="utf-8")
            vg.write_text(re.sub(r"minSdkVersion\s*=\s*\d+", "minSdkVersion = %d" % brain["min_sdk"], v), encoding="utf-8")
            log("minSdkVersion ->", brain["min_sdk"])
    deps = []
    if not novosk:
        deps += ["implementation 'com.alphacephei:vosk-android:0.3.47'", "implementation 'net.java.dev.jna:jna:5.13.0@aar'"]
    if "brain" in comps:
        deps += ["implementation 'com.google.ai.edge.litertlm:litertlm-android:%s'" % brain["ver"]]
    t += """

// ---- Jexi additions (appended by scripts/patch_android.py, components: %s) ----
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
%s
}
""" % (",".join(sorted(comps)) or "none", KEYSTORE, "\n".join("    " + d for d in deps))
    g.write_text(t, encoding="utf-8")
    log("build.gradle patched; dependencies:", deps)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--components", default="")
    ap.add_argument("--no-vosk", action="store_true")
    args = ap.parse_args()
    comps = [c for c in args.components.split(",") if c]
    novosk = args.no_vosk
    if novosk and "wake" in comps:
        comps.remove("wake")
        log("wake needs the offline speech library; skipped")
    if not APP.exists():
        die("android/app not found - did `npx cap add android` run?")
    log("components:", comps or "none", "| offline speech library:", "no" if novosk else "yes")
    brain = prepare_brain() if "brain" in comps else None

    JAVA_DIR.mkdir(parents=True, exist_ok=True)
    copy_files(NATIVE / "java", JAVA_DIR, "*.java")
    if novosk:
        copy_files(NATIVE / "stub" / "vosk", JAVA_DIR, "*.java")
    for c in comps:
        d = NATIVE / "comp" / c
        if not d.exists():
            die("unknown component %s" % c)
        copy_files(d, JAVA_DIR, "*.java")
        copy_files(d, JAVA_DIR, "*.kt")
        copy_tree(d / "res", RES)

    copy_tree(NATIVE / "res", RES)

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

    patch_manifest(comps)
    patch_gradle(comps, novosk, brain)
    log("patch done")


if __name__ == "__main__":
    main()
