/** EXIF orientation: preview-EXIF vs container precedence and malformed input. */

import assert from "node:assert/strict";
import test from "node:test";

import { extractThumbnail, listThumbnails } from "../dist/index.js";
import { FIXTURES, fixturePath, readFixture } from "./helpers.mjs";

const ORIENTATION = 0x0112;
const JPEG_IF = 0x0201;
const JPEG_IF_LENGTH = 0x0202;
const SHORT = 3;
const LONG = 4;

/** A tiny 8x4 baseline JPEG; with `exif`, its APP1 carries those IFD0 entries. */
function jpeg({ width = 8, height = 4, exif } = {}) {
  const parts = [Buffer.from([0xff, 0xd8])];
  if (exif) {
    const tiff = tiffBytes(exif);
    const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
    const header = Buffer.alloc(4);
    header.writeUInt16BE(0xffe1, 0);
    header.writeUInt16BE(payload.length + 2, 2);
    parts.push(header, payload);
  }
  const sof = Buffer.alloc(13);
  sof.writeUInt16BE(0xffc0, 0);
  sof.writeUInt16BE(11, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  sof[9] = 1; // one component
  sof[10] = 1;
  sof[11] = 0x11;
  sof[12] = 0;
  parts.push(sof, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

/**
 * Little-endian TIFF with one IFD0 holding `entries`
 * (`{ tag, type, count, value }`, value inline) and an optional trailing blob
 * referenced by `JPEGInterchangeFormat`.
 */
function tiffBytes(entries, blob) {
  const all = [...entries];
  const ifdLength = 2 + (all.length + (blob ? 2 : 0)) * 12 + 4;
  const blobOffset = 8 + ifdLength;
  if (blob) {
    all.push({ tag: JPEG_IF, type: LONG, count: 1, value: blobOffset });
    all.push({ tag: JPEG_IF_LENGTH, type: LONG, count: 1, value: blob.length });
  }
  all.sort((a, b) => a.tag - b.tag);

  const out = Buffer.alloc(blobOffset + (blob ? blob.length : 0));
  out.write("II", 0, "latin1");
  out.writeUInt16LE(42, 2);
  out.writeUInt32LE(8, 4);
  out.writeUInt16LE(all.length, 8);
  all.forEach((entry, i) => {
    const base = 10 + i * 12;
    out.writeUInt16LE(entry.tag, base);
    out.writeUInt16LE(entry.type, base + 2);
    out.writeUInt32LE(entry.count, base + 4);
    if (entry.type === SHORT) out.writeUInt16LE(entry.value, base + 8);
    else out.writeUInt32LE(entry.value, base + 8);
  });
  out.writeUInt32LE(0, 10 + all.length * 12);
  if (blob) blob.copy(out, blobOffset);
  return out;
}

const orientationEntry = (value, type = SHORT, count = 1) => ({
  tag: ORIENTATION,
  type,
  count,
  value,
});

/** A TIFF container whose single preview is a JPEGInterchangeFormat blob. */
function container({ containerEntries = [], previewExif } = {}) {
  return tiffBytes(containerEntries, jpeg({ exif: previewExif }));
}

test("the preview's own EXIF orientation wins over the container's", async () => {
  const bytes = container({
    containerEntries: [orientationEntry(8)],
    previewExif: [orientationEntry(6)],
  });
  const result = await extractThumbnail(bytes);
  assert.equal(result.found, true);
  assert.equal(result.orientation, 6);
  assert.equal(result.orientationSource, "preview-exif");
});

test("falls back to the container when the preview has no EXIF", async () => {
  const result = await extractThumbnail(container({ containerEntries: [orientationEntry(6)] }));
  assert.equal(result.orientation, 6);
  assert.equal(result.orientationSource, "container");
});

test("falls back to the container when the preview EXIF lacks Orientation", async () => {
  const result = await extractThumbnail(
    container({ containerEntries: [orientationEntry(3)], previewExif: [] }),
  );
  assert.equal(result.orientation, 3);
  assert.equal(result.orientationSource, "container");
});

test("an invalid preview orientation falls back to a valid container one", async () => {
  const result = await extractThumbnail(
    container({ containerEntries: [orientationEntry(5)], previewExif: [orientationEntry(9)] }),
  );
  assert.equal(result.orientation, 5);
  assert.equal(result.orientationSource, "container");
});

test("orientation 1 is reported as 1, not as unknown", async () => {
  const result = await extractThumbnail(container({ containerEntries: [orientationEntry(1)] }));
  assert.equal(result.orientation, 1);
  assert.equal(result.orientationSource, "container");
});

test("no orientation anywhere is undefined with an undefined source", async () => {
  const result = await extractThumbnail(container());
  assert.equal(result.found, true);
  assert.equal(result.orientation, undefined);
  assert.equal(result.orientationSource, undefined);
  assert.ok("orientation" in result && "orientationSource" in result);
});

for (const [label, entry] of [
  ["zero", orientationEntry(0)],
  ["nine", orientationEntry(9)],
  ["0xffff", orientationEntry(0xffff)],
  ["LONG 0x10006", orientationEntry(0x10006, LONG)],
  ["count 2", orientationEntry(6, SHORT, 2)],
  ["count 0", orientationEntry(6, SHORT, 0)],
  ["ASCII type", orientationEntry(6, 2)],
  ["RATIONAL type", orientationEntry(6, 5)],
  ["UNDEFINED type", orientationEntry(6, 7)],
]) {
  test(`malformed container orientation (${label}) is undefined and never throws`, async () => {
    const result = await extractThumbnail(container({ containerEntries: [entry] }));
    assert.equal(result.found, true);
    assert.equal(result.orientation, undefined);
    assert.equal(result.orientationSource, undefined);
  });
}

// EXIF mandates SHORT, but some writers use another single integer type.
for (const [label, type] of [
  ["BYTE", 1],
  ["LONG", LONG],
  ["SSHORT", 8],
  ["SLONG", 9],
]) {
  test(`a non-SHORT integer orientation (${label}) is accepted`, async () => {
    const container6 = await extractThumbnail(
      container({ containerEntries: [orientationEntry(6, type)] }),
    );
    assert.equal(container6.orientation, 6);
    assert.equal(container6.orientationSource, "container");

    const preview8 = await extractThumbnail(
      container({ previewExif: [orientationEntry(8, type)] }),
    );
    assert.equal(preview8.orientation, 8);
    assert.equal(preview8.orientationSource, "preview-exif");
  });
}

for (const value of [1, 2, 3, 4, 5, 6, 7, 8]) {
  test(`orientation ${value} round-trips from both the container and the preview EXIF`, async () => {
    const fromContainer = await extractThumbnail(
      container({ containerEntries: [orientationEntry(value)] }),
    );
    assert.equal(fromContainer.orientation, value);
    const fromPreview = await extractThumbnail(
      container({ previewExif: [orientationEntry(value)] }),
    );
    assert.equal(fromPreview.orientation, value);
  });
}

test("a corrupt preview APP1 segment does not break extraction", async () => {
  const preview = jpeg({ exif: [orientationEntry(6)] });
  // Point IFD0 far past the end of the EXIF payload.
  const tiffStart = preview.indexOf(Buffer.from("Exif\0\0", "latin1")) + 6;
  preview.writeUInt32LE(0xfffffff0, tiffStart + 4);
  const bytes = tiffBytes([orientationEntry(7)], preview);
  const result = await extractThumbnail(bytes);
  assert.equal(result.found, true);
  assert.equal(result.orientation, 7);
  assert.equal(result.orientationSource, "container");
});

test("listThumbnails resolves orientation per candidate", async () => {
  const [candidate] = await listThumbnails(
    container({ containerEntries: [orientationEntry(2)], previewExif: [orientationEntry(4)] }),
  );
  assert.equal(candidate.orientation, 4);
  assert.equal(candidate.orientationSource, "preview-exif");
});

test("a JPEG reports its primary image's orientation for the IFD1 thumbnail", async () => {
  // A 64x48 primary JPEG whose APP1 TIFF has Orientation=6 and an 8x4
  // JPEGInterchangeFormat thumbnail without EXIF of its own.
  const exifTiff = tiffBytes([orientationEntry(6)], jpeg());
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), exifTiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);
  const primary = jpeg({ width: 64, height: 48 });
  const bytes = Buffer.concat([primary.subarray(0, 2), app1, payload, primary.subarray(2)]);

  const result = await extractThumbnail(bytes);
  assert.equal(result.found, true);
  assert.equal(result.format, "jpeg");
  assert.equal(result.width, 8);
  assert.equal(result.orientation, 6);
  assert.equal(result.orientationSource, "container");
});

// ---------------------------------------------------------------------------
// Fixtures

/** Absolute offset of IFD0's Orientation value in a little/big-endian TIFF. */
function ifd0OrientationValueOffset(bytes) {
  const le = bytes[0] === 0x49;
  const u16 = (o) => (le ? bytes.readUInt16LE(o) : bytes.readUInt16BE(o));
  const u32 = (o) => (le ? bytes.readUInt32LE(o) : bytes.readUInt32BE(o));
  const ifd = u32(4);
  const count = u16(ifd);
  for (let i = 0; i < count; i++) {
    const base = ifd + 2 + i * 12;
    if (u16(base) === ORIENTATION) return { offset: base + 8, le };
  }
  return undefined;
}

const EXPECTED = {
  "cr2-canon-40d": [1, "container"],
  "cr3-canon-eos-r6": [1, "container"],
  "dng-canon-5d3-lossy": [1, "container"],
  "nef-nikon-d70s": [1, "container"],
  "arw-sony-a7s": [1, "container"],
  "orf-olympus-e10": [1, "container"],
  "pef-pentax-k10d": [1, "container"],
  "jpeg-flower": [1, "container"],
  "raf-finepix-s5000": [1, "preview-exif"],
  "rw2-panasonic-lx7": [1, "preview-exif"],
  "tiff-old-style-jpeg": [1, "container"],
  "tiff-child-ifd": [undefined, undefined],
  "psd-hopper": [undefined, undefined],
  // Real portrait shots, straight from the camera.
  "cr2-canon-350d-rotated": [8, "container"],
  "nef-nikon-df-rotated": [6, "container"],
  "arw-sony-a450-rotated": [6, "container"],
  "cr3-canon-eos-r10-rotated": [8, "container"],
  "rw2-panasonic-tz60-rotated": [6, "preview-exif"],
};

for (const id of [
  "cr2-canon-350d-rotated",
  "nef-nikon-df-rotated",
  "arw-sony-a450-rotated",
  "cr3-canon-eos-r10-rotated",
  "rw2-panasonic-tz60-rotated",
]) {
  test(`${id}: every candidate carries the camera's orientation`, async () => {
    const [expected] = EXPECTED[id];
    const candidates = await listThumbnails(fixturePath(id));
    assert.ok(candidates.length > 0);
    for (const candidate of candidates) assert.equal(candidate.orientation, expected);
  });
}

for (const [id, [orientation, source]] of Object.entries(EXPECTED)) {
  assert.ok(
    FIXTURES.some((entry) => entry.id === id),
    `unknown fixture ${id}`,
  );
  test(`${id}: extractThumbnail reports orientation ${orientation} (${source})`, async () => {
    const result = await extractThumbnail(fixturePath(id));
    assert.equal(result.found, true);
    assert.equal(result.orientation, orientation);
    assert.equal(result.orientationSource, source);
  });
}

test("raf-finepix-s5000: the nested EXIF thumbnail inherits the header JPEG's orientation", async () => {
  const candidates = await listThumbnails(fixturePath("raf-finepix-s5000"));
  const small = candidates.find((candidate) => candidate.width === 160);
  assert.equal(small.orientation, 1);
  assert.equal(small.orientationSource, "container");
});

test("cr2-canon-40d: a rotated IFD0 orientation propagates to every candidate", async () => {
  const bytes = Buffer.from(await readFixture("cr2-canon-40d"));
  const found = ifd0OrientationValueOffset(bytes);
  assert.ok(found, "CR2 IFD0 must carry Orientation");
  if (found.le) bytes.writeUInt16LE(6, found.offset);
  else bytes.writeUInt16BE(6, found.offset);

  const result = await extractThumbnail(bytes);
  assert.equal(result.orientation, 6);
  assert.equal(result.orientationSource, "container");
  for (const candidate of await listThumbnails(bytes)) {
    assert.equal(candidate.orientation, 6);
  }
});

test("cr2-canon-40d: an out-of-range IFD0 orientation is undefined, extraction unaffected", async () => {
  const bytes = Buffer.from(await readFixture("cr2-canon-40d"));
  const found = ifd0OrientationValueOffset(bytes);
  if (found.le) bytes.writeUInt16LE(42, found.offset);
  else bytes.writeUInt16BE(42, found.offset);

  const result = await extractThumbnail(bytes);
  assert.equal(result.found, true);
  assert.equal(result.width, 1936);
  assert.equal(result.orientation, undefined);
  assert.equal(result.orientationSource, undefined);
});
