/**
 * Fujifilm RAF extractor (SPEC §6).
 *
 * RAF is a proprietary header followed by a JPEG preview. Offset 84 holds a
 * big-endian pointer to that JPEG; the JPEG itself often carries a smaller
 * EXIF IFD1 thumbnail.
 */

import { extractJpegAt } from "../jpeg.js";
import { readJpegOrientation } from "../orientation.js";
import type { Reader } from "../reader.js";
import { sniffFormat } from "../sniff.js";
import type { Orientation, ThumbnailCandidate } from "../types.js";
import { candidateFromImageBytes, extractJpegExifPreviews, uniqueCandidates } from "./shared.js";

/** Big-endian JPEG offset in the RAF header. */
const RAF_JPEG_OFFSET = 84;

export function matches(bytes: Uint8Array): boolean {
  return sniffFormat(bytes) === "raf";
}

function headerJpeg(reader: Reader): Uint8Array | undefined {
  if (!reader.has(RAF_JPEG_OFFSET, 4)) return undefined;
  return extractJpegAt(reader.bytes, reader.u32(RAF_JPEG_OFFSET, false));
}

export async function extract(reader: Reader): Promise<ThumbnailCandidate[]> {
  const jpeg = headerJpeg(reader);
  if (!jpeg) return [];
  const preview = candidateFromImageBytes(jpeg);
  const nested = extractJpegExifPreviews(jpeg);
  return uniqueCandidates(preview ? [preview, ...nested] : nested);
}

/**
 * RAF has no TIFF IFD0 of its own; the header JPEG's EXIF carries the camera's
 * orientation, which its nested IFD1 thumbnail inherits.
 */
export function orientation(reader: Reader): Orientation | undefined {
  const jpeg = headerJpeg(reader);
  return jpeg ? readJpegOrientation(jpeg) : undefined;
}
