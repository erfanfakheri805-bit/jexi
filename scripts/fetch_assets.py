#!/usr/bin/env python3
"""Optional build-time downloads. Every part is best-effort: if something fails
the app still builds and simply falls back (system fonts / system speech)."""
import glob, os, pathlib, shutil, subprocess, sys, tarfile, tempfile, urllib.request, zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
WWW_FONTS = ROOT / "www" / "fonts"
MODEL_DIR = ROOT / "android" / "app" / "src" / "main" / "assets" / "vosk-model-fa"

MODEL_URLS = [
    "https://alphacephei.com/vosk/models/vosk-model-small-fa-0.4.zip",
    "https://huggingface.co/rhasspy/vosk-models/resolve/main/fa/vosk-model-small-fa-0.5.zip",
    "https://alphacephei.com/vosk/models/vosk-model-small-fa-0.5.zip",
]


def get_font():
    try:
        tmp = tempfile.mkdtemp()
        subprocess.run(["npm", "pack", "vazirmatn", "--silent"], cwd=tmp, check=True, timeout=90)
        tgz = glob.glob(os.path.join(tmp, "*.tgz"))[0]
        with tarfile.open(tgz) as t:
            t.extractall(tmp)
        files = glob.glob(os.path.join(tmp, "package", "**", "*.woff2"), recursive=True)
        def pick(*names):
            for f in files:
                if os.path.basename(f).lower() in names:
                    return f
            return None
        reg = pick("vazirmatn-regular.woff2")
        bold = pick("vazirmatn-bold.woff2")
        var = None
        for f in files:
            b = os.path.basename(f).lower()
            if "variable" in b or "[wght]" in b:
                var = f
                break
        WWW_FONTS.mkdir(parents=True, exist_ok=True)
        if reg and bold:
            shutil.copy(reg, WWW_FONTS / "vazir-400.woff2")
            shutil.copy(bold, WWW_FONTS / "vazir-700.woff2")
            print("font: static regular+bold")
        elif var:
            shutil.copy(var, WWW_FONTS / "vazir-400.woff2")
            shutil.copy(var, WWW_FONTS / "vazir-700.woff2")
            print("font: variable")
        else:
            print("font: no woff2 found, using system fonts")
    except Exception as e:
        print("font: skipped ->", e)


CACHE_DIR = ROOT / ".cache" / "vosk-model-fa"


def get_model():
    if MODEL_DIR.exists() and any(MODEL_DIR.iterdir()):
        print("model: already present")
        return
    if CACHE_DIR.exists() and any(CACHE_DIR.iterdir()):
        MODEL_DIR.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(CACHE_DIR, MODEL_DIR)
        print("model: copied from cache")
        return
    for url in MODEL_URLS:
        try:
            print("model: trying", url)
            tmp = tempfile.mkdtemp()
            zpath = os.path.join(tmp, "m.zip")
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=180) as r, open(zpath, "wb") as out:
                shutil.copyfileobj(r, out)
            if not zipfile.is_zipfile(zpath):
                raise RuntimeError("not a zip")
            ex = os.path.join(tmp, "x")
            with zipfile.ZipFile(zpath) as z:
                z.extractall(ex)
            root = None
            for dp, dn, fn in os.walk(ex):
                if "am" in dn and ("conf" in dn or "graph" in dn):
                    root = dp
                    break
            if not root:
                raise RuntimeError("model root not found")
            if MODEL_DIR.exists():
                shutil.rmtree(MODEL_DIR)
            shutil.copytree(root, MODEL_DIR)
            (MODEL_DIR / "model-version.txt").write_text(os.path.basename(url), encoding="utf-8")
            try:
                CACHE_DIR.parent.mkdir(parents=True, exist_ok=True)
                if CACHE_DIR.exists():
                    shutil.rmtree(CACHE_DIR)
                shutil.copytree(MODEL_DIR, CACHE_DIR)
            except Exception as ce:
                print("model: cache skipped ->", ce)
            print("model: installed from", url)
            return
        except Exception as e:
            print("model: failed ->", e)
    print("model: not installed (app will use the phone's own speech recognizer)")


if __name__ == "__main__":
    if os.environ.get("JEXI_SKIP_FETCH"):
        print("fetch skipped (JEXI_SKIP_FETCH)")
        sys.exit(0)
    get_font()
    get_model()
    sys.exit(0)
