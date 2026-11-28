"""Build the offline Android application with JDK and Android SDK command-line tools."""
import argparse
import os
from pathlib import Path
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile


ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
OUTPUT = ROOT / "build"
ANDROID = "{http://schemas.android.com/apk/res/android}"


def run(*args):
    subprocess.run([str(arg) for arg in args], check=True)


def required(name):
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"Set {name} before building.")
    return value


def build(release):
    java = Path(required("JAVA_HOME")) / "bin"
    sdk = Path(required("ANDROID_HOME"))
    tools = sdk / "build-tools" / "36.0.0"
    platform = sdk / "platforms" / "android-36" / "android.jar"
    exe = ".exe" if os.name == "nt" else ""
    manifest = ET.parse(APP / "AndroidManifest.xml")
    version = manifest.getroot().attrib[ANDROID + "versionName"]
    keystore = Path(required("YANDU_KEYSTORE")) if release else OUTPUT / "debug.p12"
    alias = os.environ.get("YANDU_KEY_ALIAS", "reader") if release else "androiddebugkey"
    password = "file:" + required("YANDU_STORE_PASS_FILE") if release else "pass:android"
    OUTPUT.mkdir(exist_ok=True)
    if not release and not keystore.exists():
        run(java / ("keytool" + exe), "-genkeypair", "-alias", alias, "-keystore", keystore,
            "-storetype", "PKCS12", "-storepass", "android", "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10000", "-dname", "CN=Android Debug")
    with tempfile.TemporaryDirectory(dir=OUTPUT) as temp:
        temp = Path(temp)
        classes, dex = temp / "classes", temp / "dex"
        classes.mkdir()
        dex.mkdir()
        if not release:
            manifest.find("application").set(ANDROID + "debuggable", "true")
        manifest.write(temp / "AndroidManifest.xml", encoding="utf-8", xml_declaration=True)
        run(tools / ("aapt2" + exe), "compile", "--dir", APP / "res", "-o", temp / "res.zip")
        run(tools / ("aapt2" + exe), "link", "-I", platform, "--manifest", temp / "AndroidManifest.xml",
            "-A", APP / "assets", "-o", temp / "base.apk", temp / "res.zip")
        run(java / ("javac" + exe), "-encoding", "UTF-8", "--release", "8", "-classpath", platform,
            "-d", classes, *sorted(APP.glob("*.java")))
        run(java / ("java" + exe), "-cp", tools / "lib/d8.jar", "com.android.tools.r8.D8",
            "--min-api", "26", "--lib", platform, "--output", dex, *sorted(classes.rglob("*.class")))
        with zipfile.ZipFile(temp / "base.apk", "a") as apk:
            apk.write(dex / "classes.dex", "classes.dex", compress_type=zipfile.ZIP_DEFLATED)
        run(tools / ("zipalign" + exe), "-f", "-p", "4", temp / "base.apk", temp / "aligned.apk")
        suffix = "" if release else "-debug"
        target = OUTPUT / f"YanDu-{version}{suffix}.apk"
        signer = [java / ("java" + exe), "-jar", tools / "lib/apksigner.jar"]
        run(*signer, "sign", "--ks", keystore, "--ks-key-alias", alias, "--ks-pass", password,
            "--v4-signing-enabled", "false", "--out", target, temp / "aligned.apk")
        run(*signer, "verify", "--verbose", target)
        print(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", action="store_true", help="sign using your own release key")
    build(parser.parse_args().release)
