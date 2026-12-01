# extract-raw-preview — camera RAW thumbnail extractor

[![npm version](https://img.shields.io/npm/v/extract-raw-preview)](https://www.npmjs.com/package/extract-raw-preview)
[![npm downloads](https://img.shields.io/npm/dm/extract-raw-preview)](https://www.npmjs.com/package/extract-raw-preview)
[![CI](https://github.com/radenkovic/extract-raw-preview/actions/workflows/ci.yml/badge.svg)](https://github.com/radenkovic/extract-raw-preview/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE.md)
[![Node.js](https://img.shields.io/node/v/extract-raw-preview)](https://nodejs.org)

A zero-dependency JavaScript and TypeScript library for extracting embedded JPEG and PNG thumbnails from camera RAW images. It supports Canon CR2/CR3, Nikon NEF, Sony ARW, Fujifilm RAF, Adobe DNG, Olympus ORF, Panasonic RW2, Pentax PEF, TIFF, JPEG EXIF thumbnails, and Photoshop PSD/PSB files in **Node.js 20+, the browser, and edge runtimes** (Cloudflare Workers, Vercel Edge).

```bash
npm install extract-raw-preview
```

## Why use it?

- **Fast previews without RAW decoding** — copies the camera's embedded preview instead of demosaicing sensor data.
- **Node.js, browser, and edge support** — process a local upload client-side, bytes in a Cloudflare Worker or Vercel Edge function, or a path, `file:` URL, or bytes on a Node server.
- **No native addons, WASM, binaries, or runtime dependencies** — pure ESM JavaScript with TypeScript declarations.
- **Library and CLI** — use the async API or run `npx extract-raw-preview photo.cr3`.
- **Multiple candidates** — select the largest or smallest decodable preview, enforce a byte limit, or inspect every embedded thumbnail.

Use it to create photo-upload previews, RAW contact sheets, gallery and digital asset management thumbnails, file-manager previews, or fast ingestion pipelines. The image is returned exactly as stored: there is no pixel decode, re-encode, or resize, and the API does not extract or expose general EXIF metadata.

Unlike ExifTool- or LibRaw-based tools, `extract-raw-preview` walks each container itself (TIFF IFDs, CR3 BMFF, RAF headers, and PSD image resources). This keeps it portable enough for client-side browser apps, edge runtimes, and serverless functions.

Supported containers:

- **TIFF-family RAW** — Adobe DNG, Canon CR2, Nikon NEF, Sony ARW, Olympus ORF, Panasonic RW2, Pentax PEF, and generic TIFF
- **Other containers** — Fujifilm RAF, Canon CR3, JPEG (EXIF thumbnail), Photoshop PSD and PSB

> Need decoded pixels, white balance, resizing, or support for every camera format? Use a full RAW decoder such as LibRaw instead. This package is intentionally focused on quickly extracting an existing JPEG or PNG preview.

## Quick start

### Node.js

```ts
import { writeFile } from "node:fs/promises";
import { extractThumbnail, listThumbnails } from "extract-raw-preview";

const result = await extractThumbnail("IMG_1234.CR2");

if (result.found) {
  await writeFile("thumb.jpg", result.data); // 1936×1288 JPEG, as stored
} else {
  console.log(result.reason); // e.g. "only lossless-jpeg preview present"
}

const candidates = await listThumbnails("photo.dng");
// 5760×3840 image/jpeg 1235564B decodable=true
// 3888×2592 image/jpeg 9578955B decodable=false
```

### Browser

Pass the file bytes from an `<input type="file">` or drag-and-drop event. Bundlers pick the browser build automatically, with no `node:fs` or native addons:

```ts
import { extractThumbnail } from "extract-raw-preview";

const bytes = new Uint8Array(await file.arrayBuffer());
const result = await extractThumbnail(bytes);

if (result.found) {
  const image = document.querySelector("img");

  if (image) {
    const blob = new Blob([Uint8Array.from(result.data)], { type: result.mimeType });
    const previewUrl = URL.createObjectURL(blob);
    image.addEventListener("load", () => URL.revokeObjectURL(previewUrl), { once: true });
    image.src = previewUrl;
  }
}
```

### Edge runtimes

Cloudflare Workers (`workerd`), Vercel Edge and Next.js edge routes (`edge-light`), and other `worker` bundlers resolve the same bytes-only build as the browser, with no `node:fs`. Pass the request or object bytes:

```ts
import { extractThumbnail } from "extract-raw-preview";

export default {
  async fetch(request: Request): Promise<Response> {
    const bytes = new Uint8Array(await request.arrayBuffer());
    const result = await extractThumbnail(bytes);

    if (!result.found) {
      return new Response(result.reason, { status: 404 });
    }

    return new Response(Uint8Array.from(result.data), {
      headers: { "content-type": result.mimeType },
    });
  },
};
```

### Command line

```bash
npx extract-raw-preview photo.cr2                 # writes photo.thumb.jpg
npx extract-raw-preview photo.dng -o thumb.jpg --json
npx extract-raw-preview photo.tiff --list         # inspect, write nothing
```

Input can be a path, a `file:` URL, or a `Uint8Array`. Format is sniffed from magic bytes. Paths and `file:` URLs are Node-only; the browser and edge builds take bytes. ESM only.

## Recipes

These examples use other packages (`@aws-sdk/client-s3`, `sharp`, `electron`). They are your app's dependencies, not this package's; `extract-raw-preview` itself stays zero-dependency.

### Serverless thumbnail pipeline (S3 + sharp)

A Lambda that runs on S3 `ObjectCreated` events, pulls the embedded preview out of each RAW file, and writes a 512 px WebP to a derived bucket. No RAW decoding happens, so it fits in a small function:

```ts
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { S3Event } from "aws-lambda";
import { ExtractError, extractThumbnail } from "extract-raw-preview";
import sharp from "sharp";
import { applyOrientation } from "./orientation.js"; // the helper from "Orientation" below

// Wasabi, Cloudflare R2, MinIO, and other S3-compatible stores work the same:
// new S3Client({ endpoint: "https://s3.wasabisys.com", region: "us-east-1", forcePathStyle: true })
const s3 = new S3Client({});

const THUMB_BUCKET = "my-photos-thumbs";
const MAX_SOURCE_BYTES = 150 * 1024 * 1024; // the whole object is read into memory
const MIN_PREVIEW_BYTES = 32 * 1024; // skip tiny EXIF thumbnails

export async function handler(event: S3Event): Promise<void> {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = decodeURIComponent(record.s3.object.key.replace(/\+/g, " "));
    if (record.s3.object.size > MAX_SOURCE_BYTES) continue;

    const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const bytes = await object.Body?.transformToByteArray();
    if (!bytes) continue;

    const result = await extractThumbnail(bytes, { maxBytes: 16 * 1024 * 1024 }).catch(
      (error: unknown) => {
        // Corrupt or unrecognized file: retrying won't help, so skip it.
        if (error instanceof ExtractError) {
          console.warn(`skip ${key}: ${error.code}`);
          return undefined;
        }
        throw error; // anything else is unexpected: fail so the event is retried
      },
    );

    if (!result?.found || result.byteLength < MIN_PREVIEW_BYTES) {
      console.info(`no usable preview for ${key}: ${result?.found ? "too small" : result?.reason}`);
      continue;
    }

    // RAW previews often carry no EXIF of their own, so apply the resolved
    // orientation explicitly; see applyOrientation under "Orientation" below.
    const webp = await applyOrientation(sharp(result.data), result.orientation)
      .resize(512, 512, { fit: "inside" })
      .webp({ quality: 80 })
      .toBuffer();

    await s3.send(
      new PutObjectCommand({
        Bucket: THUMB_BUCKET,
        Key: key.replace(/\.[^./]+$/, ".webp"),
        Body: webp,
        ContentType: "image/webp",
      }),
    );
  }
}
```

- `{ found: false }` is a normal outcome (no preview, lossless-only, or everything over `maxBytes`): log it and move on. `ExtractError` means the bytes themselves are bad, so retrying is pointless. S3 and sharp errors are rethrown so Lambda retries the event.
- Memory: the RAW file and its preview are both held in memory. Size the function or container for your largest source file and keep a source size limit like `MAX_SOURCE_BYTES`.
- The same body works for a one-off backfill: page through `ListObjectsV2Command` and process each key.

### Electron (replacing FFmpeg / `sips`)

Extract previews in the main process and hand the bytes to the renderer over IPC. There are no FFmpeg, `sips`, or other native binaries to ship, and it behaves the same on macOS, Windows, and Linux.

```ts
// main.ts
import { extname, isAbsolute } from "node:path";
import { ipcMain } from "electron";
import { ExtractError, extractThumbnail } from "extract-raw-preview";

const RAW_EXTENSIONS = new Set([".cr2", ".cr3", ".nef", ".arw", ".raf", ".dng", ".orf", ".rw2"]);

ipcMain.handle("raw-preview", async (_event, filePath: unknown) => {
  // The renderer is untrusted: only accept absolute paths to RAW files.
  // Also check the path is inside a folder the user opened, if you track that.
  if (
    typeof filePath !== "string" ||
    !isAbsolute(filePath) ||
    !RAW_EXTENSIONS.has(extname(filePath).toLowerCase())
  ) {
    throw new Error("invalid path");
  }

  try {
    const result = await extractThumbnail(filePath);
    if (!result.found) return null;
    const { data, mimeType, width, height, orientation } = result;
    return { data, mimeType, width, height, orientation }; // structured-cloned to the renderer
  } catch (error) {
    if (error instanceof ExtractError) return null; // unreadable, truncated, or not a RAW file
    throw error;
  }
});
```

```ts
// preload.ts
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("rawPreview", {
  get: (filePath: string) => ipcRenderer.invoke("raw-preview", filePath),
});
```

```ts
// renderer.ts
import type { Orientation } from "extract-raw-preview";

declare global {
  interface Window {
    rawPreview: {
      get(
        filePath: string,
      ): Promise<{ data: Uint8Array; mimeType: string; orientation?: Orientation } | null>;
    };
  }
}

// From the table under "Orientation" below.
const ORIENTATION_CSS = ["none", "none", "scaleX(-1)", "rotate(180deg)", "scaleY(-1)",
  "rotate(270deg) scaleX(-1)", "rotate(90deg)", "rotate(90deg) scaleX(-1)", "rotate(270deg)"];

export async function showPreview(image: HTMLImageElement, filePath: string): Promise<void> {
  const preview = await window.rawPreview.get(filePath);
  if (!preview) return;

  const blob = new Blob([Uint8Array.from(preview.data)], { type: preview.mimeType });
  const url = URL.createObjectURL(blob);
  image.addEventListener("load", () => URL.revokeObjectURL(url), { once: true });
  image.style.imageOrientation = "none"; // apply orientation once, from the RAW file
  image.style.transform = ORIENTATION_CSS[preview.orientation ?? 1] ?? "none";
  image.src = url;
}
```

To keep a disk cache instead (for example, so a camera card is read only once), write the bytes under `app.getPath("userData")` in the handler and return the cache path:

```ts
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app } from "electron";

async function cachePreview(filePath: string, data: Uint8Array, mimeType: string) {
  const dir = join(app.getPath("userData"), "raw-previews");
  await mkdir(dir, { recursive: true });
  const name = createHash("sha256").update(filePath).digest("hex");
  const cachePath = join(dir, `${name}${mimeType === "image/png" ? ".png" : ".jpg"}`);
  await writeFile(cachePath, data);
  return cachePath;
}
```

If files arrive by drag-and-drop or `<input type="file">`, you can skip IPC entirely: a renderer bundled for the browser resolves the browser build, so pass `new Uint8Array(await file.arrayBuffer())` to `extractThumbnail` as in the [browser example](#browser).

## RAW preview extraction vs. RAW conversion

Most camera RAW files contain one or more ready-made JPEG previews for camera playback and cataloging. This package extracts those embedded bytes, which is much faster and lighter than decoding the sensor data. It does **not** demosaic, color-correct, resize, or convert a RAW image to JPEG. For full RAW-to-JPEG conversion, use a native or WebAssembly RAW decoder.

## API

All functions are async.

| Function | Returns |
| --- | --- |
| `extractThumbnail(input, options?)` | The best **decodable** preview, or `{ found: false, reason }` |
| `listThumbnails(input)` | Every candidate, largest first — including non-decodable ones. No `maxBytes` filter. |
| `detectFormat(input)` | A `FormatId` from the table below, or `undefined`. Reads at most 64 KiB. |

`extractThumbnail` options:

| Option | Default | Notes |
| --- | --- | --- |
| `format` | sniffed | Skip sniffing. |
| `prefer` | `"largest"` | Or `"smallest"`. Ranked by pixel count, then byte length. |
| `maxBytes` | `8 MiB` | Drops oversized candidates; never throws. |

```ts
type Thumbnail = {
  data: Uint8Array;       // stored JPEG/PNG copy
  mimeType: "image/jpeg" | "image/png";
  width: number;
  height: number;
  byteLength: number;
  origin: "embedded-jpeg" | "embedded-png";
  decodable: boolean;     // false for lossless JPEG (SOF3)
  orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | undefined; // EXIF Orientation to apply
  orientationSource: "preview-exif" | "container" | undefined;
};

type ExtractResult =
  | ({ found: true; format: FormatId } & Thumbnail)
  | { found: false; format: FormatId; reason: string };
```

### Orientation

Embedded previews are usually stored as the sensor saw them, not upright. `orientation` is the EXIF Orientation value (`1` = upright, `6` = rotate 90° clockwise, ...) a viewer should apply to `data`:

- `"preview-exif"` — the preview JPEG carries its own EXIF Orientation; it wins.
- `"container"` — otherwise, the file's: IFD0 for TIFF-family RAWs (DNG, CR2, NEF, ARW, ORF, RW2, PEF, TIFF), the primary image's EXIF for JPEG, the header JPEG's EXIF for RAF, and the `CMT1` TIFF block for CR3.
- `undefined` — unknown (no tag, an invalid value, or PSD/PSB). `1` is reported as `1`.

The tag should be a single SHORT, but a single BYTE, LONG, or signed integer is accepted too; anything else is treated as unknown.

The bytes are never rotated. Apply `orientation` yourself when resizing or rendering. Don't rely on `sharp().rotate()` with no angle or on the browser's automatic EXIF handling: they only see the preview's own EXIF, and most RAW previews have none (`"container"`).

Each value is an optional mirror followed by a clockwise rotation:

| `orientation` | Mirror | Then rotate | CSS `transform` |
| --- | --- | --- | --- |
| `1` / `undefined` | — | — | `none` |
| `2` | horizontal | — | `scaleX(-1)` |
| `3` | — | 180° | `rotate(180deg)` |
| `4` | vertical | — | `scaleY(-1)` |
| `5` | horizontal | 270° | `rotate(270deg) scaleX(-1)` |
| `6` | — | 90° | `rotate(90deg)` |
| `7` | horizontal | 90° | `rotate(90deg) scaleX(-1)` |
| `8` | — | 270° | `rotate(270deg)` |

With [sharp](https://sharp.pixelplumbing.com), in one pass (sharp mirrors before it rotates):

```ts
import type { Orientation } from "extract-raw-preview";
import sharp, { type Sharp } from "sharp";

export function applyOrientation(image: Sharp, orientation: Orientation | undefined): Sharp {
  const o = orientation ?? 1;
  if (o === 2 || o === 5 || o === 7) image.flop(); // mirror horizontally
  if (o === 4) image.flip(); // mirror vertically
  const angle = { 3: 180, 5: 270, 6: 90, 7: 90, 8: 270 }[o as 3 | 5 | 6 | 7 | 8];
  return angle ? image.rotate(angle) : image;
}

const result = await extractThumbnail("IMG_1234.CR2");
if (result.found) {
  const upright = await applyOrientation(sharp(result.data), result.orientation)
    .resize(512, 512, { fit: "inside" })
    .webp()
    .toBuffer();
}
```

In a browser, set `image.style.imageOrientation = "none"` and the CSS `transform` from the table, so the preview's own EXIF isn't applied a second time. For `5`–`8` the image's layout box keeps its unrotated size; wrap it or swap `width` and `height` if that matters.

### Missing preview vs. error

A file with no usable preview **resolves**:

| `reason` | Meaning |
| --- | --- |
| `no embedded preview` | Nothing embedded. |
| `only lossless-jpeg preview present` | Previews exist but are SOF3. |
| `only hevc preview present` | CR3 shot in HDR PQ / HEIF mode: previews are HEVC, not JPEG. |
| `no decodable preview present` | Previews exist but none open. |
| `all candidates exceed maxBytes` | Everything was over the cap. |

Broken input **rejects** with `ExtractError`:

| `code` | When |
| --- | --- |
| `ERR_UNRECOGNIZED_FORMAT` | Unknown signature and no `options.format`. |
| `ERR_UNSUPPORTED_FORMAT` | `options.format` has no extractor. |
| `ERR_TRUNCATED` | File ends before a required structure. |
| `ERR_IO` | Path/URL could not be read. |

```ts
import { ExtractError } from "extract-raw-preview";

try {
  await extractThumbnail("photo.cr2");
} catch (error) {
  if (error instanceof ExtractError) console.error(error.code, error.message);
}
```

## Formats

Format is sniffed from magic bytes (first 64 KiB), not the filename. Pass `format` / `--format` with the **id** below to skip sniffing.

| Id | Format | Extensions | Where the preview lives |
| --- | --- | --- | --- |
| `tiff` | TIFF | `.tif`, `.tiff` | JPEG-compressed IFDs and SubIFDs |
| `dng` | Adobe DNG | `.dng` | Reduced-resolution JPEG SubIFDs |
| `cr2` | Canon RAW 2 | `.cr2` | IFD JPEG strips plus a `JPEGInterchangeFormat` thumbnail |
| `nef` | Nikon NEF | `.nef` | SubIFDs or `JPEGInterchangeFormat` |
| `arw` | Sony ARW | `.arw` | `JPEGInterchangeFormat` on IFD0 / IFD1 |
| `orf` | Olympus ORF | `.orf` | IFD1 `JPEGInterchangeFormat` |
| `rw2` | Panasonic RW2 | `.rw2` | Panasonic `JpgFromRaw`, plus its nested EXIF thumbnail |
| `pef` | Pentax PEF | `.pef` | `JPEGInterchangeFormat` on later IFDs |
| `jpeg` | JPEG | `.jpg`, `.jpeg` | EXIF IFD1 thumbnail (the primary image is not a preview) |
| `raf` | Fujifilm RAF | `.raf` | Header JPEG, plus any nested EXIF thumbnail |
| `cr3` | Canon RAW 3 | `.cr3` | BMFF `THMB`, Canon `uuid`, and `mdat` JPEGs |
| `psd` | Photoshop | `.psd` | Image resource 1036 (JPEG thumbnail) |
| `psb` | Photoshop Large | `.psb` | Same resource layout as PSD |

TIFF-container RAWs (DNG, CR2, NEF, ARW, PEF, ORF, RW2) share one IFD walker. JPEG reads EXIF IFD1; RAF, CR3, and PSD/PSB have their own parsers. Lossless JPEG (SOF3) previews are listed with `decodable: false` and are never returned by `extractThumbnail`. CR3 files shot in HDR PQ / HEIF mode (for example on the EOS R8 or R5 Mark II) store HEVC previews only; they aren't listed and resolve with `only hevc preview present`.

## CLI

```
extract-raw-preview <file> [options]

  -o, --output <path>   Write here (default: <name>.thumb.<ext> next to the source)
  --list                Print all candidates; write nothing
  --json                JSON on stdout (`data` omitted)
  --format <id>         Force a format id from the table above
  --prefer <strategy>   largest (default) | smallest
  --max-bytes <n>       Per-candidate cap (default 8388608)
  -h, --help
```

Human mode prints `path  WxH  mimeType  byteLength`. Diagnostics go to stderr, so `--json` stdout stays parseable.

| Exit | Meaning |
| --- | --- |
| `0` | Success, including `{ found: false }` and `--list` with no candidates |
| `1` | Operational error (unreadable, unrecognized, truncated, write failure) |
| `2` | Bad flags or missing arguments |

## Development

```bash
npm install
npm run fixtures     # download real samples into test/fixtures/ (gitignored)
npm run fixtures:thumbs  # extract previews into test/fixtures/thumbs/
npm run lint         # biome format + lint
npm run typecheck
npm test             # fixtures:check + build + tests
```

Fixtures are pinned by URL, size, and SHA-256 in [`scripts/fixtures.yaml`](scripts/fixtures.yaml). `npm run fixtures:check` (run as `pretest`) fails unless every supported format has a verified on-disk sample with a decodable preview.

To add a format: one file in `src/formats/`, one line in `src/registry.ts`, and a redistributable fixture (CC0 / public domain / permissive test-suite license) under a new key in the YAML catalog. The preview must be stored JPEG or PNG bytes — this library copies them and does not decode pixels. To add a sample to an existing format, append an entry under that format's list.

## Releasing

Versioning uses [Changesets](https://changesets.dev). See [RELEASING.md](RELEASING.md) for the PR flow, the first `1.0.0` publish, and npm trusted publishing.

## License

[MIT](LICENSE.md) © [Dan Radenkovic](https://radenkovic.org)
