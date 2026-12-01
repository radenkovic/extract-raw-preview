/**
 * Public types (SPEC §3).
 *
 * The v0.1 `FormatId` union is closed on purpose: `ERR_UNSUPPORTED_FORMAT`
 * remains reachable at runtime for untyped callers, but typed callers cannot
 * name a format that has no registered extractor.
 */

/** Supported formats. Union grows as roadmap formats ship. */
export type FormatId =
  | "tiff"
  | "dng"
  | "cr2"
  | "jpeg"
  | "nef"
  | "arw"
  | "raf"
  | "orf"
  | "rw2"
  | "pef"
  | "cr3"
  | "psd"
  | "psb";

/** MIME type of returned preview bytes. */
export type PreviewMimeType = "image/jpeg" | "image/png";

/** How the preview bytes were produced: copied JPEG or copied PNG. */
export type ThumbnailOrigin = "embedded-jpeg" | "embedded-png";

/**
 * EXIF orientation (tag 0x0112): how a viewer must transform the stored pixels
 * for display. `1` is "already upright"; `6` is "rotate 90° clockwise".
 */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/**
 * Where `orientation` came from: the preview's own EXIF APP1 segment, or the
 * enclosing file (IFD0 of a TIFF-family RAW, the primary image's EXIF, ...).
 */
export type OrientationSource = "preview-exif" | "container";

interface ThumbnailShape {
  /** Preview bytes: a copy of stored JPEG/PNG. */
  data: Uint8Array;
  mimeType: PreviewMimeType;
  width: number;
  height: number;
  /** Byte length of `data`. Redundant but convenient for ranking/logging. */
  byteLength: number;
  /** Where the bytes came from: copied JPEG or copied PNG. */
  origin: ThumbnailOrigin;
  /**
   * True when a standard image decoder can open these bytes.
   * False for e.g. lossless JPEG (SOF3) previews.
   */
  decodable: boolean;
  /**
   * Orientation a viewer should apply to `data`, or `undefined` when unknown.
   * The preview's own EXIF wins; otherwise the container's is used.
   */
  orientation: Orientation | undefined;
  /** Where `orientation` came from; `undefined` exactly when it is. */
  orientationSource: OrientationSource | undefined;
}

export type Thumbnail = ThumbnailShape;

export type ExtractResult =
  | ({ found: true; format: FormatId } & Thumbnail)
  | { found: false; format: FormatId; reason: string };

export interface ExtractOptions {
  /** Skip sniffing; force a specific extractor. */
  format?: FormatId;
  /** Per-candidate byte cap. See SPEC §4.2. Default 8 MiB. */
  maxBytes?: number;
  /** Selection strategy across candidates. Default "largest". */
  prefer?: "largest" | "smallest";
}

/** Accepted input forms (SPEC §4.4). */
export type ExtractInput = string | URL | Uint8Array;

/**
 * JPEG flavour of a candidate. Not part of the public `Thumbnail`: it exists so
 * failure reasons can distinguish "only lossless previews" from the generic
 * "nothing decodable" case (SPEC §3.2).
 */
export type EmbeddedImageKind =
  | "baseline-jpeg"
  | "progressive-jpeg"
  | "lossless-jpeg"
  | "other-jpeg"
  | "png";

/**
 * Internal type (SPEC §5.1): a `Thumbnail` plus the provenance ranking and
 * reason-reporting need. Stripped to `Thumbnail` before leaving the library.
 */
export interface ThumbnailCandidate extends Omit<Thumbnail, "orientation" | "orientationSource"> {
  kind: EmbeddedImageKind;
}

/**
 * Effective orientation for a candidate: the preview's own EXIF orientation
 * when it has one, else the container's.
 */
export interface ResolvedOrientation {
  orientation: Orientation | undefined;
  orientationSource: OrientationSource | undefined;
}

/** Drops internal provenance, leaving exactly the public shape. */
export function toThumbnail(
  candidate: ThumbnailCandidate,
  resolved: ResolvedOrientation,
): Thumbnail {
  return {
    data: candidate.data,
    mimeType: candidate.mimeType,
    width: candidate.width,
    height: candidate.height,
    byteLength: candidate.byteLength,
    origin: candidate.origin,
    decodable: candidate.decodable,
    orientation: resolved.orientation,
    orientationSource: resolved.orientationSource,
  };
}
