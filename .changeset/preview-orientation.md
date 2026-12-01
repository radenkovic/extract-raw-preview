---
"extract-raw-preview": minor
---

Report EXIF orientation on every extracted preview. `Thumbnail` gains `orientation` (`1`–`8`, or `undefined` when unknown) and `orientationSource` (`"preview-exif"` when the preview JPEG carries its own EXIF Orientation, otherwise `"container"`). Container orientation comes from IFD0 for TIFF-family RAWs (DNG, CR2, NEF, ARW, ORF, RW2, PEF, TIFF), the primary image's EXIF for JPEG, the header JPEG's EXIF for RAF, and the `CMT1` block for CR3. Invalid or malformed values resolve to `undefined` and never throw. The CLI's `--json` output (including `--list --json`) includes both fields, using `null` for unknown. New `Orientation` and `OrientationSource` types are exported.
