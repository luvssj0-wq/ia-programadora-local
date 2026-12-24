const encoder = new TextEncoder();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function createProjectZip(files) {
  const entries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) throw new Error("No hay archivos para exportar.");
  if (entries.length > 65535) throw new Error("El proyecto tiene demasiados archivos para exportar.");

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [path, content] of entries) {
    const parts = path.replaceAll("\\", "/").split("/");
    if (
      typeof path !== "string" ||
      typeof content !== "string" ||
      path.startsWith("/") ||
      /^[a-zA-Z]:/.test(path) ||
      parts.some((part) => !part || part === "." || part === "..")
    ) {
      throw new Error("El proyecto contiene una ruta de archivo no válida.");
    }
    const name = encoder.encode(path);
    if (name.length > 65535) throw new Error("El nombre de un archivo es demasiado largo.");
    const data = encoder.encode(content);
    const crc = crc32(data);
    if (data.length > 0xffffffff || offset > 0xffffffff) {
      throw new Error("El proyecto es demasiado grande para descargarlo como ZIP.");
    }
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  if (offset > 0xffffffff || centralSize > 0xffffffff) {
    throw new Error("El proyecto es demasiado grande para descargarlo como ZIP.");
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}
