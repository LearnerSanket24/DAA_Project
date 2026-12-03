import { validateEntryName } from './pathSafety.js';

const SVLT_MAGIC = Buffer.from('SVLT', 'ascii');
const SVFN_MAGIC = Buffer.from('SVFN', 'ascii');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let b = 0; b < 8; b++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buf: Buffer): number {
  if (buf.length === 0) return 0;
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Wraps raw STORE bytes in a valid v1 SVLT container (magic, version 1, codec 0 = STORE,
 * original byte length, CRC32) so Lab-downloaded .svlt files always round-trip via Decompress.
 */
export function wrapStoreSvltContainer(original: Buffer): Buffer {
  const header = Buffer.alloc(20);
  SVLT_MAGIC.copy(header, 0);
  header[4] = 1; // CONTAINER_VERSION = 1
  header[5] = 0; // CodecId::STORE = 0
  header[6] = 0;
  header[7] = 0;
  header.writeBigUInt64LE(BigInt(original.length), 8);
  header.writeUInt32LE(computeCrc32(original), 16);
  return Buffer.concat([header, original]);
}

/**
 * Appends a compact backward-compatible filename trailer ('SVFN') after an SVLT container
 * so decompressing restores the exact original filename and extension even if renamed.
 */
export function attachSvltFilename(svltBuffer: Buffer, originalFilename: string): Buffer {
  const safeName = validateEntryName(originalFilename, 'file');
  const nameBytes = Buffer.from(safeName, 'utf8');
  if (nameBytes.length === 0 || nameBytes.length > 512) {
    return svltBuffer;
  }
  const trailer = Buffer.alloc(nameBytes.length + 6);
  nameBytes.copy(trailer, 0);
  trailer.writeUInt16LE(nameBytes.length, nameBytes.length);
  SVFN_MAGIC.copy(trailer, nameBytes.length + 2);
  return Buffer.concat([svltBuffer, trailer]);
}

export function extractSvltFilename(input: Buffer): {
  containerBuffer: Buffer;
  filename: string | null;
} {
  if (input.length >= 26 && input.subarray(input.length - 4).equals(SVFN_MAGIC)) {
    const nameLen = input.readUInt16LE(input.length - 6);
    const metaStart = input.length - 6 - nameLen;
    if (nameLen > 0 && nameLen <= 512 && metaStart >= 20 && input.subarray(0, 4).equals(SVLT_MAGIC)) {
      const rawName = input.subarray(metaStart, metaStart + nameLen).toString('utf8');
      try {
        const clean = validateEntryName(rawName, 'file');
        return {
          containerBuffer: input.subarray(0, metaStart),
          filename: clean,
        };
      } catch {
        // Ignore malformed filename trailer and fall back to container bytes as-is
      }
    }
  }
  return { containerBuffer: input, filename: null };
}

export function inferExtensionFromBytes(buf: Buffer): string {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return '.pdf';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return '.png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const sample = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
    if (sample.includes('word/')) return '.docx';
    if (sample.includes('xl/')) return '.xlsx';
    if (sample.includes('ppt/')) return '.pptx';
    return '.zip';
  }
  return '';
}
