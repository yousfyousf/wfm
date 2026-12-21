/**
 * Estimate XLSX XML workload from ZIP Central Directory metadata.
 *
 * This reads only the ZIP tail and central directory; it never inflates file
 * contents and never derives an expansion ratio from compressed bytes. The
 * result is the exact sum of uncompressed sizes recorded for .xml/.rels parts.
 * Return null for non-ZIP inputs, ZIP64, multi-disk archives, malformed or
 * unsupported layouts, or any read failure so callers can choose a safe path.
 */
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const EOCD_FIXED_BYTES = 22;
const MAX_ZIP_COMMENT_BYTES = 0xffff;
const MAX_EOCD_SEARCH_BYTES = EOCD_FIXED_BYTES + MAX_ZIP_COMMENT_BYTES;
// Avoid allocating an attacker-controlled or unusually large directory buffer.
const MAX_CENTRAL_DIRECTORY_BYTES = 16 * 1024 * 1024;
const ZIP32_SENTINEL = 0xffffffff;
const ZIP16_SENTINEL = 0xffff;

/**
 * Return exact XML/relationship-part uncompressed bytes from standard ZIP
 * metadata, or null when the central directory cannot be trusted safely.
 */
export async function estimateXlsxXmlUncompressedBytes(file: Blob): Promise<number | null> {
  try {
    if (!Number.isSafeInteger(file.size) || file.size < EOCD_FIXED_BYTES) return null;

    const tailStart = Math.max(0, file.size - MAX_EOCD_SEARCH_BYTES);
    const tailBuffer = await file.slice(tailStart, file.size).arrayBuffer();
    const tail = new DataView(tailBuffer);
    let eocdOffset = -1;

    // EOCD is followed by its declared comment and should end at EOF. This
    // rejects false signatures inside compressed content or ZIP comments.
    for (let offset = tail.byteLength - EOCD_FIXED_BYTES; offset >= 0; offset -= 1) {
      if (tail.getUint32(offset, true) !== EOCD_SIGNATURE) continue;
      const commentBytes = tail.getUint16(offset + 20, true);
      if (offset + EOCD_FIXED_BYTES + commentBytes === tail.byteLength) {
        eocdOffset = offset;
        break;
      }
    }
    if (eocdOffset < 0) return null;

    const diskNumber = tail.getUint16(eocdOffset + 4, true);
    const centralDirectoryDisk = tail.getUint16(eocdOffset + 6, true);
    const entriesOnDisk = tail.getUint16(eocdOffset + 8, true);
    const totalEntries = tail.getUint16(eocdOffset + 10, true);
    const centralDirectoryBytes = tail.getUint32(eocdOffset + 12, true);
    const centralDirectoryOffset = tail.getUint32(eocdOffset + 16, true);
    if (
      diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== totalEntries ||
      totalEntries === 0 || totalEntries === ZIP16_SENTINEL ||
      centralDirectoryBytes === ZIP32_SENTINEL || centralDirectoryOffset === ZIP32_SENTINEL ||
      centralDirectoryBytes > MAX_CENTRAL_DIRECTORY_BYTES ||
      centralDirectoryOffset + centralDirectoryBytes > file.size
    ) return null;

    const directoryBuffer = await file.slice(
      centralDirectoryOffset,
      centralDirectoryOffset + centralDirectoryBytes,
    ).arrayBuffer();
    if (directoryBuffer.byteLength !== centralDirectoryBytes) return null;
    const directory = new DataView(directoryBuffer);
    const names = new TextDecoder('utf-8', { fatal: false });
    let cursor = 0;
    let seenEntries = 0;
    let xmlBytes = 0;

    while (cursor < directory.byteLength) {
      if (cursor + 46 > directory.byteLength || directory.getUint32(cursor, true) !== CENTRAL_DIRECTORY_SIGNATURE) {
        return null;
      }
      const compressedBytes = directory.getUint32(cursor + 20, true);
      const uncompressedBytes = directory.getUint32(cursor + 24, true);
      const nameBytes = directory.getUint16(cursor + 28, true);
      const extraBytes = directory.getUint16(cursor + 30, true);
      const commentBytes = directory.getUint16(cursor + 32, true);
      const diskStart = directory.getUint16(cursor + 34, true);
      const entryBytes = 46 + nameBytes + extraBytes + commentBytes;
      if (cursor + entryBytes > directory.byteLength || diskStart !== 0) return null;

      // ZIP64 entries and split archives deliberately fall back to sequential
      // import instead of partially interpreting a metadata format we do not
      // support here.
      if (compressedBytes === ZIP32_SENTINEL || uncompressedBytes === ZIP32_SENTINEL) {
        return null;
      }

      const fileName = names.decode(new Uint8Array(directoryBuffer, cursor + 46, nameBytes));
      if (/\.(?:xml|rels)$/i.test(fileName)) {
        xmlBytes += uncompressedBytes;
        if (!Number.isSafeInteger(xmlBytes)) return null;
      }
      cursor += entryBytes;
      seenEntries += 1;
    }

    if (cursor !== directory.byteLength || seenEntries !== totalEntries || xmlBytes <= 0) return null;
    return xmlBytes;
  } catch {
    return null;
  }
}
