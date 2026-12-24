const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export const ZIP_LIMITS = Object.freeze({
  maxArchiveBytes: 20 * 1024 * 1024,
  maxEntries: 500,
  maxFileBytes: 8 * 1024 * 1024,
  maxUncompressedBytes: 25 * 1024 * 1024,
});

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

function decodeZipPath(bytes) {
  let path;
  try {
    path = decoder.decode(bytes);
  } catch {
    throw new Error("El ZIP contiene un nombre de archivo que no es UTF-8.");
  }
  path = path.replaceAll("\\", "/");
  const parts = path.split("/");
  if (
    !path ||
    path.startsWith("/") ||
    /^[a-zA-Z]:/.test(path) ||
    parts.some((part, index) =>
      part === ".." ||
      part === "." ||
      (part === "" && index !== parts.length - 1)
    )
  ) {
    throw new Error("El ZIP contiene una ruta que intenta salir de la carpeta del proyecto.");
  }
  return path;
}

async function inflateRaw(bytes, expectedSize) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Este navegador no puede abrir ZIP comprimidos. Actualiza Chrome.");
  }
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const reader = stream.getReader();
    const chunks = [];
    let totalSize = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalSize += value.length;
      if (totalSize > expectedSize) {
        await reader.cancel();
        throw new Error("El ZIP intenta expandir un archivo más allá del tamaño declarado.");
      }
      chunks.push(value);
    }
    const output = new Uint8Array(totalSize);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  } catch (error) {
    throw new Error(`No se pudo descomprimir un archivo del ZIP: ${error.message || error}`);
  }
}

export async function readProjectZip(input, limits = ZIP_LIMITS) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > limits.maxArchiveBytes) {
    throw new Error(`El ZIP supera el límite de ${Math.floor(limits.maxArchiveBytes / 1024 / 1024)} MB. En móvil no es seguro procesar archivos ilimitados.`);
  }
  if (bytes.length < 22) throw new Error("El archivo no parece ser un ZIP válido.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEnd = Math.max(0, bytes.length - 22 - 65535);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= minEnd; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === bytes.length) {
        endOffset = offset;
        break;
      }
    }
  }
  if (endOffset < 0) throw new Error("El ZIP está incompleto o no tiene un directorio central válido.");

  const diskNumber = view.getUint16(endOffset + 4, true);
  const centralDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralOffset = view.getUint32(endOffset + 16, true);
  if (diskNumber || centralDisk || entriesOnDisk !== entryCount) {
    throw new Error("No se admiten ZIP divididos en varias partes.");
  }
  if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error("Este ZIP usa ZIP64, que no está soportado en el móvil.");
  }
  if (entryCount > limits.maxEntries) {
    throw new Error(`El ZIP tiene más de ${limits.maxEntries} archivos.`);
  }
  if (centralOffset + centralSize > endOffset) {
    throw new Error("El directorio del ZIP está dañado.");
  }

  let cursor = centralOffset;
  let totalSize = 0;
  const files = Object.create(null);
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralOffset + centralSize || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error("El directorio central del ZIP está dañado.");
    }
    const creator = view.getUint16(cursor + 4, true) >>> 8;
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const diskStart = view.getUint16(cursor + 34, true);
    const externalAttributes = view.getUint32(cursor + 38, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const entryEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (entryEnd > centralOffset + centralSize) throw new Error("Una entrada del ZIP está incompleta.");
    if (nameLength > 512) throw new Error("Un nombre de archivo del ZIP supera el límite de 512 bytes.");
    if (diskStart !== 0 || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error("El ZIP contiene un archivo ZIP64 o dividido, no compatible.");
    }
    const path = decodeZipPath(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    cursor = entryEnd;
    if (path.endsWith("/")) continue;
    if (path.toLowerCase().endsWith(".apk")) {
      throw new Error("El ZIP incluye un APK compilado. DevIA solo puede editar el proyecto fuente; no puede modificar, recompilar ni firmar APK ya compilados.");
    }
    if (creator === 3 && ((externalAttributes >>> 16) & 0xf000) === 0xa000) {
      throw new Error("No se admiten enlaces simbólicos dentro del ZIP.");
    }
    if (Object.hasOwn(files, path)) throw new Error(`El ZIP repite la ruta ${path}.`);
    if (flags & 1) throw new Error("El ZIP está cifrado. Sube un ZIP sin contraseña.");
    if (method !== 0 && method !== 8) throw new Error(`Compresión no compatible en ${path}.`);
    if (uncompressedSize > limits.maxFileBytes) {
      throw new Error(`${path} supera el límite de ${Math.floor(limits.maxFileBytes / 1024 / 1024)} MB por archivo.`);
    }
    totalSize += uncompressedSize;
    if (totalSize > limits.maxUncompressedBytes) {
      throw new Error(`El ZIP descomprimido supera el límite de ${Math.floor(limits.maxUncompressedBytes / 1024 / 1024)} MB.`);
    }
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`La cabecera local de ${path} está dañada.`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (dataOffset + compressedSize > centralOffset) throw new Error(`El contenido de ${path} está incompleto.`);
    const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
    const data = method === 0 ? compressed.slice() : await inflateRaw(compressed, uncompressedSize);
    if (data.length !== uncompressedSize) throw new Error(`El tamaño de ${path} no coincide con el directorio ZIP.`);
    if (crc32(data) !== expectedCrc) throw new Error(`${path} está dañado (falló la comprobación CRC).`);
    files[path] = data;
  }
  if (cursor !== centralOffset + centralSize) throw new Error("El directorio del ZIP contiene datos inesperados.");
  if (!Object.keys(files).length) throw new Error("El ZIP no contiene archivos.");
  return files;
}

export function createProjectZip(files, limits = ZIP_LIMITS) {
  const entries = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) throw new Error("No hay archivos para exportar.");
  if (entries.length > Math.min(65535, limits.maxEntries)) throw new Error(`El proyecto tiene más de ${limits.maxEntries} archivos.`);

  const localParts = [];
  const centralParts = [];
  let offset = 0;
  let totalBytes = 0;
  for (const [path, content] of entries) {
    if (
      typeof path !== "string" ||
      !(typeof content === "string" || content instanceof Uint8Array) ||
      path.startsWith("/") ||
      /^[a-zA-Z]:/.test(path) ||
      path.replaceAll("\\", "/").split("/").some((part) => !part || part === "." || part === "..")
    ) {
      throw new Error("El proyecto contiene una ruta de archivo no válida.");
    }
    const data = typeof content === "string" ? encoder.encode(content) : content;
    const name = encoder.encode(path);
    if (name.length > 65535) throw new Error("El nombre de un archivo es demasiado largo.");
    if (data.length > limits.maxFileBytes) throw new Error(`${path} supera el límite por archivo.`);
    totalBytes += data.length;
    if (totalBytes > limits.maxUncompressedBytes) throw new Error("El proyecto supera el límite de tamaño para móvil.");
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
  if (offset + centralSize + 22 > limits.maxArchiveBytes) {
    throw new Error(`El ZIP exportado supera el límite móvil de ${Math.floor(limits.maxArchiveBytes / 1024 / 1024)} MB.`);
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
