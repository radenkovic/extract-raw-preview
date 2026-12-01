/**
 * EXIF orientation (tag 0x0112).
 *
 * Every reader here is a probe of an *optional* structure: malformed, missing,
 * or out-of-range values resolve to `undefined` and never throw, so a broken
 * orientation tag can never hide a good preview.
 */

import { findEntry, type Ifd, readIfd, readTiffHeader, Tag, TiffMagic } from "./ifd.js";
import { findExifTiff } from "./jpeg.js";
import { Reader } from "./reader.js";
import type { Orientation } from "./types.js";

/** TIFF type SHORT, the only type EXIF allows for Orientation. */
const TYPE_SHORT = 3;

/** Narrows a raw tag value to a valid EXIF orientation. */
export function toOrientation(value: number | undefined): Orientation | undefined {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= 8
    ? (value as Orientation)
    : undefined;
}

/**
 * Orientation from an already-parsed IFD. EXIF requires exactly one SHORT; any
 * other type or count is treated as absent rather than guessed at.
 */
export function readIfdOrientation(
  reader: Reader,
  ifd: Ifd,
  littleEndian: boolean,
): Orientation | undefined {
  const entry = findEntry(ifd, Tag.Orientation);
  if (!entry || entry.type !== TYPE_SHORT || entry.count !== 1) return undefined;
  if (!reader.has(entry.valueOffset, 2)) return undefined;
  return toOrientation(reader.u16(entry.valueOffset, littleEndian));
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
