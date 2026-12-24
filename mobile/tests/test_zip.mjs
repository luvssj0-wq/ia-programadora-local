import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectZip, readProjectZip } from "../zip.js";
import { createAndroidProjectZip } from "../android-project.js";

function makeZip(entries, compression = "ZIP_DEFLATED") {
  const script = [
    "import base64, io, json, sys, zipfile",
    "buffer = io.BytesIO()",
    "method = getattr(zipfile, sys.argv[1])",
    "entries = json.load(sys.stdin)",
    "with zipfile.ZipFile(buffer, 'w', compression=method) as archive:",
    "  for name, value in entries.items(): archive.writestr(name, base64.b64decode(value['base64']) if isinstance(value, dict) else value)",
    "print(base64.b64encode(buffer.getvalue()).decode())",
  ].join("\n");
  return new Uint8Array(
    Buffer.from(
      execFileSync("python", ["-c", script, compression], {
        encoding: "utf8",
        input: JSON.stringify(entries),
      }).trim(),
      "base64",
    ),
  );
}

test("creates a valid ZIP containing UTF-8 project files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "devia-zip-"));
  const zipPath = join(directory, "project.zip");
  try {
    const blob = createProjectZip({
      "index.html": "<h1>Hola</h1>",
      "juego/índice.js": "const saludo = '¡Hola!';",
    });
    await writeFile(zipPath, Buffer.from(await blob.arrayBuffer()));
    const output = execFileSync(
      "python",
      [
        "-c",
        "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; assert z.namelist() == ['index.html', 'juego/índice.js']; assert z.read('juego/índice.js').decode() == \"const saludo = '¡Hola!';\"; print('ZIP válido')",
        zipPath,
      ],
      { encoding: "utf8" },
    );
    assert.match(output, /ZIP válido/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("exports and re-imports text and binary files", async () => {
  const original = {
    "src/app.js": "const app = 'DevIA';",
    "assets/icon.bin": new Uint8Array([0, 7, 128, 255]),
  };
  const archive = createProjectZip(original);
  const imported = await readProjectZip(await archive.arrayBuffer());
  assert.equal(new TextDecoder().decode(imported["src/app.js"]), original["src/app.js"]);
  assert.deepEqual(imported["assets/icon.bin"], original["assets/icon.bin"]);
});

test("rejects unsafe ZIP paths", () => {
  assert.throws(() => createProjectZip({ "../fuera.txt": "no" }), /ruta de archivo no válida/);
});

test("imports deflated project ZIPs and preserves binary assets", async () => {
  const archive = makeZip({
    "src/index.js": "console.log('hola');",
    "assets/icon.bin": { base64: Buffer.from([0, 1, 2, 255]).toString("base64") },
  });
  const result = await readProjectZip(archive);
  assert.equal(new TextDecoder().decode(result["src/index.js"]), "console.log('hola');");
  assert.deepEqual(result["assets/icon.bin"], new Uint8Array([0, 1, 2, 255]));
});

test("rejects path traversal, nested APKs, and oversized archives", async () => {
  await assert.rejects(() => readProjectZip(makeZip({ "../outside.txt": "unsafe" })), /intenta salir/);
  await assert.rejects(() => readProjectZip(makeZip({ "app/release.apk": "compiled" })), /APK compilado/);
  await assert.rejects(
    () => readProjectZip(makeZip({ "file.txt": "12345" }), { maxArchiveBytes: 10, maxEntries: 10, maxFileBytes: 100, maxUncompressedBytes: 100 }),
    /supera el límite/,
  );
});

test("stops a deflate bomb when output exceeds the ZIP-declared size", async () => {
  const archive = makeZip({ "src/app.js": "A".repeat(200_000) });
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  let centralOffset = -1;
  for (let offset = 0; offset < archive.length - 4; offset += 1) {
    if (view.getUint32(offset, true) === 0x02014b50) {
      centralOffset = offset;
      break;
    }
  }
  assert.notEqual(centralOffset, -1);
  view.setUint32(centralOffset + 24, 16, true);
  await assert.rejects(() => readProjectZip(archive), /más allá del tamaño declarado/);
});

test("packages a web project as an Android Studio WebView project", async () => {
  const project = await createAndroidProjectZip({
    "index.html": "<h1>Hola</h1>",
    "css/app.css": "body { color: green; }",
    "assets/logo.bin": new Uint8Array([0, 1, 255]),
  });
  const files = await readProjectZip(await project.arrayBuffer());
  assert.match(new TextDecoder().decode(files["android-app/app/src/main/assets/site/index.html"]), /Hola/);
  assert.match(new TextDecoder().decode(files["android-app/app/src/main/java/com/devia/generatedapp/MainActivity.java"]), /WebView/);
  assert.match(new TextDecoder().decode(files["android-app/app/src/main/AndroidManifest.xml"]), /android.permission.INTERNET/);
  assert.deepEqual(files["android-app/app/src/main/assets/site/assets/logo.bin"], new Uint8Array([0, 1, 255]));
  assert.match(new TextDecoder().decode(files["README-ANDROID.txt"]), /Build APK/);
});

test("packages a ZIP with one common top-level project directory", async () => {
  const project = await createAndroidProjectZip({
    "mi-app/index.html": "<h1>Dentro</h1>",
    "mi-app/app.js": "console.log('dentro');",
  });
  const files = await readProjectZip(await project.arrayBuffer());
  assert.ok(files["android-app/app/src/main/assets/site/index.html"]);
  assert.ok(files["android-app/app/src/main/assets/site/app.js"]);
});

test("requires a web entry point for APK project export", async () => {
  await assert.rejects(
    () => createAndroidProjectZip({ "MainActivity.java": "class MainActivity {}" }),
    /debe incluir index\.html/,
  );
});
