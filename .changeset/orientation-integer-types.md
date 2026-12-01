---
"extract-raw-preview": patch
---

Accept an EXIF Orientation tag stored as any single integer type (BYTE, LONG, SSHORT, SLONG), not only SHORT, since some writers don't follow the spec. Values outside 1–8 are still reported as `undefined`.
