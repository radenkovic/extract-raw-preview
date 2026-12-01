/**
 * Pentax PEF extractor (SPEC §6).
 *
 * PEF is a TIFF container. Preview JPEGs are stored as
 * `JPEGInterchangeFormat` blobs on later IFDs.
 */

import { Tag } from "../ifd.js";
import { readTiffOrientation } from "../orientation.js";
import type { Reader } from "../reader.js";
import { sniffFormat } from "../sniff.js";
import type { Orientation, ThumbnailCandidate } from "../types.js";
import { extractTiffPreviews } from "./shared.js";

export function matches(bytes: Uint8Array): boolean {
  return sniffFormat(bytes) === "pef";
}

export async function extract(reader: Reader): Promise<ThumbnailCandidate[]> {
  return extractTiffPreviews(reader, { pointerTags: [Tag.SubIFDs] });
}

/** IFD0 `Orientation`. */
export function orientation(reader: Reader): Orientation | undefined {
  return readTiffOrientation(reader);
}
