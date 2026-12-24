import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProjectZip } from "../zip.js";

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

test("rejects unsafe ZIP paths", () => {
  assert.throws(() => createProjectZip({ "../fuera.txt": "no" }), /ruta de archivo no válida/);
});
