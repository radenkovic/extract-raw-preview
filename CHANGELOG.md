# Changelog

## 1.2.0

### Minor Changes

- [#11](https://github.com/radenkovic/extract-raw-preview/pull/11) [`8bc24d1`](https://github.com/radenkovic/extract-raw-preview/commit/8bc24d1615e94ab0de25672314b8f4eb96101875) Thanks [@radenkovic](https://github.com/radenkovic)! - Support edge runtimes: the `workerd` (Cloudflare Workers), `edge-light` (Vercel Edge, Next.js edge routes), and `worker` export conditions now resolve to the bytes-only browser build instead of the Node entry that imports `node:fs`.

- [#15](https://github.com/radenkovic/extract-raw-preview/pull/15) [`72bb118`](https://github.com/radenkovic/extract-raw-preview/commit/72bb1182f770481966726487ec36186956738f98) Thanks [@radenkovic](https://github.com/radenkovic)! - Report EXIF orientation on every extracted preview. `Thumbnail` gains `orientation` (`1`–`8`, or `undefined` when unknown) and `orientationSource` (`"preview-exif"` when the preview JPEG carries its own EXIF Orientation, otherwise `"container"`). Container orientation comes from IFD0 for TIFF-family RAWs (DNG, CR2, NEF, ARW, ORF, RW2, PEF, TIFF), the primary image's EXIF for JPEG, the header JPEG's EXIF for RAF, and the `CMT1` block for CR3. Invalid or malformed values resolve to `undefined` and never throw. The CLI's `--json` output (including `--list --json`) includes both fields, using `null` for unknown. New `Orientation` and `OrientationSource` types are exported.

### Patch Changes

- [#17](https://github.com/radenkovic/extract-raw-preview/pull/17) [`fbec97e`](https://github.com/radenkovic/extract-raw-preview/commit/fbec97e689a135eff9d7dc8ba196c771f4ed3f52) Thanks [@radenkovic](https://github.com/radenkovic)! - CR3 files shot in HDR PQ / HEIF mode, whose `THMB` and `PRVW` previews are HEVC rather than JPEG, now resolve with `reason: "only hevc preview present"` instead of the generic `"no embedded preview"`. Extractors can supply a format-specific reason for an empty result through a new internal `noPreviewReason` hook.

- [#16](https://github.com/radenkovic/extract-raw-preview/pull/16) [`b399fbc`](https://github.com/radenkovic/extract-raw-preview/commit/b399fbcb562db0140cfe06325ac1a4acb4f9e5b5) Thanks [@radenkovic](https://github.com/radenkovic)! - Accept an EXIF Orientation tag stored as any single integer type (BYTE, LONG, SSHORT, SLONG), not only SHORT, since some writers don't follow the spec. Values outside 1–8 are still reported as `undefined`.

## 1.1.0

### Minor Changes

- Improved package discoverability with search-focused npm metadata and a clearer README covering use cases, supported formats, browser usage, and the difference between preview extraction and RAW conversion.

## 1.0.1

### Patch Changes

- [#6](https://github.com/radenkovic/extract-raw-preview/pull/6) [`0a12954`](https://github.com/radenkovic/extract-raw-preview/commit/0a12954c703dff58ea94f3db21e950d544e1ed5c) Thanks [@radenkovic](https://github.com/radenkovic)! - Point the README releasing note at the published 1.0.0 first release instead of unpublished 0.1.0.

## 1.0.0

First public release.

Copy stored JPEG and PNG previews from TIFF-family RAW (DNG, CR2, NEF, ARW, ORF, RW2, PEF), Fujifilm RAF, Canon CR3, JPEG EXIF thumbnails, and Photoshop PSD/PSB. Node.js 20+ CLI and path API; browser build from a `Uint8Array`. No runtime dependencies.
