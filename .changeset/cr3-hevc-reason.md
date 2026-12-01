---
"extract-raw-preview": patch
---

CR3 files shot in HDR PQ / HEIF mode, whose `THMB` and `PRVW` previews are HEVC rather than JPEG, now resolve with `reason: "only hevc preview present"` instead of the generic `"no embedded preview"`. Extractors can supply a format-specific reason for an empty result through a new internal `noPreviewReason` hook.
