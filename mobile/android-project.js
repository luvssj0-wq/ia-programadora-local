import { createProjectZip, ZIP_LIMITS } from "./zip.js";

const ANDROID_TEMPLATE = {
  "README-ANDROID.txt": `Proyecto Android generado por DevIA.

Esta carpeta contiene una app Android sencilla que empaqueta el proyecto web
en un WebView. No incluye el SDK ni genera el APK dentro del navegador.

Para compilar:
1. Instala Android Studio en Windows, macOS o Linux y acepta instalar Android SDK.
2. Descomprime este ZIP y abre la carpeta "android-app" desde Android Studio.
3. Espera a que termine Gradle Sync.
4. Elige Build > Build Bundle(s) / APK(s) > Build APK(s).
5. Instala el APK de depuración desde app/build/outputs/apk/debug/app-debug.apk.

Ese APK sirve para probar e instalarlo manualmente. Para distribuir por Google
Play debes generar y proteger tu propia clave de firma de lanzamiento.
No compartas ni subas claves de firma al repositorio.

Revisa el código fuente antes de compilar. El WebView permite JavaScript para que
funcione la app web; la aplicación también tiene permiso de Internet porque el
proyecto podría usar recursos o APIs remotos. El contenido local está dentro de
app/src/main/assets/site.
`,
  "android-app/settings.gradle": `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "DevIAWebApp"
include(":app")
`,
  "android-app/build.gradle": `plugins {
    id "com.android.application" version "8.7.3" apply false
}
`,
  "android-app/gradle.properties": `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
org.gradle.parallel=true
android.useAndroidX=true
`,
  "android-app/app/build.gradle": `plugins {
    id "com.android.application"
}

android {
    namespace "com.devia.generatedapp"
    compileSdk 35

    defaultConfig {
        applicationId "com.devia.generatedapp"
        minSdk 23
        targetSdk 28
        versionCode 1
        versionName "1.0"
    }
}
`,
  "android-app/app/src/main/AndroidManifest.xml": `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />

    <application
        android:allowBackup="false"
        android:label="Mi app DevIA"
        android:theme="@android:style/Theme.Material.Light.NoActionBar"
        android:usesCleartextTraffic="false">
        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|screenSize|keyboardHidden"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
  "android-app/app/src/main/java/com/devia/generatedapp/MainActivity.java": `package com.devia.generatedapp;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());
        setContentView(webView);
        webView.loadUrl("file:///android_asset/site/index.html");
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
`,
};

function isSafeRelativePath(path) {
  return (
    typeof path === "string" &&
    !path.startsWith("/") &&
    !/^[a-zA-Z]:/.test(path) &&
    !path.replaceAll("\\", "/").split("/").some((part) => !part || part === "." || part === "..")
  );
}

function locateWebRoot(files) {
  if (typeof files["index.html"] === "string") return "";
  const candidates = Object.keys(files)
    .filter((path) => path.endsWith("/index.html"))
    .map((path) => path.slice(0, -"index.html".length));
  const roots = [...new Set(candidates)].filter((root) =>
    Object.keys(files).every((path) => path.startsWith(root)),
  );
  if (roots.length === 1) return roots[0];
  throw new Error("Para preparar un APK web, el ZIP debe incluir index.html en la raíz del proyecto (o una sola carpeta raíz con todos los archivos dentro).");
}

export async function createAndroidProjectZip(files) {
  const sourceFiles = Object.entries(files);
  if (!sourceFiles.length) throw new Error("No hay archivos fuente para convertir en app Android.");
  const root = locateWebRoot(files);
  const result = { ...ANDROID_TEMPLATE };
  for (const [path, content] of sourceFiles) {
    if (!isSafeRelativePath(path) || path.endsWith("/")) {
      throw new Error(`Ruta insegura en el proyecto: ${path}`);
    }
    const relativePath = root ? path.slice(root.length) : path;
    if (!relativePath || !isSafeRelativePath(relativePath)) continue;
    const destination = `android-app/app/src/main/assets/site/${relativePath}`;
    if (destination in result) throw new Error(`El proyecto contiene una ruta reservada de Android: ${relativePath}`);
    result[destination] = content;
  }
  return createProjectZip(result, {
    ...ZIP_LIMITS,
    maxArchiveBytes: Math.min(ZIP_LIMITS.maxArchiveBytes, 20 * 1024 * 1024),
    maxEntries: ZIP_LIMITS.maxEntries,
    maxFileBytes: Math.max(ZIP_LIMITS.maxFileBytes, 8 * 1024 * 1024),
    maxUncompressedBytes: ZIP_LIMITS.maxUncompressedBytes,
  });
}
