/**
 * EXIF orientation (tag 0x0112).
 *
 * Every reader here is a probe of an *optional* structure: malformed, missing,
 * or out-of-range values resolve to `undefined` and never throw, so a broken
 * orientation tag can never hide a good preview.
 */

import {
  findEntry,
  type Ifd,
  readIfd,
  readTiffHeader,
  readUintValues,
  Tag,
  TiffMagic,
} from "./ifd.js";
import { findExifTiff } from "./jpeg.js";
import { Reader } from "./reader.js";
import type { Orientation } from "./types.js";

/**
 * Integer TIFF types accepted for Orientation. EXIF mandates SHORT (3), but
 * some writers store BYTE (1), LONG (4) or their signed forms (8 SSHORT,
 * 9 SLONG); the value range check below still rejects anything outside 1-8.
 */
const INTEGER_TYPES: ReadonlySet<number> = new Set([1, 3, 4, 8, 9]);

/** Narrows a raw tag value to a valid EXIF orientation. */
export function toOrientation(value: number | undefined): Orientation | undefined {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= 8
    ? (value as Orientation)
    : undefined;
}

/**
 * Orientation from an already-parsed IFD. Requires exactly one integer value
 * (SHORT per EXIF, or a tolerated BYTE/LONG/signed variant); ASCII, rational,
 * or multi-value entries are treated as absent rather than guessed at.
 */
export function readIfdOrientation(
  reader: Reader,
  ifd: Ifd,
  littleEndian: boolean,
): Orientation | undefined {
  const entry = findEntry(ifd, Tag.Orientation);
  if (!entry || !INTEGER_TYPES.has(entry.type) || entry.count !== 1) return undefined;
  return toOrientation(readUintValues(reader, entry, littleEndian)[0]);
}

/** IFD0 orientation of a TIFF (or TIFF-like) stream starting at offset 0. */
export function readTiffOrientation(
  reader: Reader,
  magics: readonly number[] = [TiffMagic.classic],
): Orientation | undefined {
  try {
    const header = readTiffHeader(reader, { magics });
    const ifd0 = readIfd(reader, header.firstIfdOffset, header.littleEndian);
    return readIfdOrientation(reader, ifd0, header.littleEndian);
  } catch {
    return undefined;
  }
}

/** Orientation from a JPEG's own APP1 `Exif` segment (its IFD0), if any. */
export function readJpegOrientation(jpeg: Uint8Array): Orientation | undefined {
  const tiff = findExifTiff(jpeg);
  if (!tiff || tiff.length < 8) return undefined;
  return readTiffOrientation(new Reader(tiff));
}
