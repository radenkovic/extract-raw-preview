/**
 * Canon CR3 extractor (SPEC §6).
 *
 * CR3 is an ISO BMFF (`ftyp` brand `crx `) file. Preview JPEGs live in a `THMB`
 * box, a Canon `uuid` preview box, and often at the start of `mdat`. Each JPEG
 * is copied as stored; nested EXIF thumbnails are collected too.
 */

import { walkBmff } from "../bmff.js";
import { extractJpegAt } from "../jpeg.js";
import { readTiffOrientation } from "../orientation.js";
import { Reader } from "../reader.js";
import { sniffFormat } from "../sniff.js";
import type { Orientation, ThumbnailCandidate } from "../types.js";
import { candidateFromImageBytes, extractJpegExifPreviews, uniqueCandidates } from "./shared.js";

/** How far into a box payload we look for a JPEG SOI. */
const JPEG_SCAN = 64;

function jpegInPayload(bytes: Uint8Array, start: number, length: number): Uint8Array | undefined {
  const limit = Math.min(start + JPEG_SCAN, start + length, bytes.length - 2);
  for (let i = start; i < limit; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      const jpeg = extractJpegAt(bytes, i);
      if (jpeg) return jpeg;
    }
  }
  return undefined;
}

export function matches(bytes: Uint8Array): boolean {
  return sniffFormat(bytes) === "cr3";
}

export async function extract(reader: Reader): Promise<ThumbnailCandidate[]> {
  const found: ThumbnailCandidate[] = [];
  for (const box of walkBmff(reader)) {
    if (box.payloadLength < 3) continue;
    const jpeg = jpegInPayload(reader.bytes, box.payloadOffset, box.payloadLength);
    if (!jpeg) continue;
    const candidate = candidateFromImageBytes(jpeg);
    if (candidate) found.push(candidate);
    found.push(...extractJpegExifPreviews(jpeg));
  }
  return uniqueCandidates(found);
}

/** Boxes Canon uses for previews; in HDR PQ / HEIF mode they hold HEVC. */
const PREVIEW_BOXES = new Set(["THMB", "PRVW"]);

/**
 * True when a preview box's header (first 64 bytes) declares an HEVC decoder
 * configuration (`hvcC`) instead of carrying a JPEG.
 */
function isHevcPreview(bytes: Uint8Array, start: number, length: number): boolean {
  const limit = Math.min(start + JPEG_SCAN, start + length, bytes.length) - 4;
  for (let i = start; i <= limit; i++) {
    // "hvcC"
    if (
      bytes[i] === 0x68 &&
      bytes[i + 1] === 0x76 &&
      bytes[i + 2] === 0x63 &&
      bytes[i + 3] === 0x43
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Explains an empty result for CR3s shot in HDR PQ / HEIF mode, whose
 * `THMB` and `PRVW` previews are HEVC: they exist, but cannot be returned as
 * JPEG or PNG.
 */
export function noPreviewReason(reader: Reader): string | undefined {
  const hevc = walkBmff(reader).some(
    (box) =>
      PREVIEW_BOXES.has(box.type) &&
      isHevcPreview(reader.bytes, box.payloadOffset, box.payloadLength),
  );
  return hevc ? "only hevc preview present" : undefined;
}

/**
 * `CMT1` (inside Canon's metadata `uuid` box) holds a complete TIFF stream
 * whose IFD0 is the file's IFD0, including `Orientation`.
 */
export function orientation(reader: Reader): Orientation | undefined {
  const box = walkBmff(reader).find((candidate) => candidate.type === "CMT1");
  if (!box || box.payloadLength < 8) return undefined;
  const end = box.payloadOffset + box.payloadLength;
  return readTiffOrientation(new Reader(reader.bytes.subarray(box.payloadOffset, end)));
}
