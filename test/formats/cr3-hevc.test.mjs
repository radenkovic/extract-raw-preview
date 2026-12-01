/**
 * CR3s shot in HDR PQ / HEIF mode store their THMB and PRVW previews as HEVC.
 * They must resolve with a specific reason instead of the generic one.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { extractThumbnail, listThumbnails } from "../../dist/index.js";

const CLI = fileURLToPath(new URL("../../dist/cli.js", import.meta.url));
const CANON_UUID = "85c0b687820f11e08111f4ce462b6a48";
const PRVW_UUID = "eaf42b5e1c984b88b9fbb7dc406e4d16";

function box(type, ...payload) {
  const body = Buffer.concat(payload);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, body]);
}

const uuidBox = (uuid, ...payload) => box("uuid", Buffer.from(uuid, "hex"), ...payload);

/** Canon-style preview header followed by a `CISZ` and an `hvcC` record. */
function hevcPreview(type, width, height) {
  const head = Buffer.alloc(16);
  head.writeUInt16BE(width, 4);
  head.writeUInt16BE(height, 6);
  const cisz = box("CISZ", Buffer.alloc(12));
  const hvcc = box("hvcC", Buffer.from([1, 4, 8, 0, 0, 0]));
  return box(type, head, cisz, hvcc, Buffer.alloc(64, 0x5a));
}

/** A minimal CR3: ftyp, moov > Canon uuid > THMB, then a PRVW uuid. */
function cr3({ thumb = hevcPreview("THMB", 320, 214), preview } = {}) {
  const ftyp = box("ftyp", Buffer.from("crx \0\0\0\x01crx isom", "latin1"));
  const moov = box("moov", uuidBox(CANON_UUID, thumb));
  const parts = [ftyp, moov];
  if (preview) parts.push(uuidBox(PRVW_UUID, Buffer.alloc(8), preview));
  parts.push(box("mdat", Buffer.alloc(32)));
  return new Uint8Array(Buffer.concat(parts));
}

test("a CR3 with only HEVC previews reports 'only hevc preview present'", async () => {
  const bytes = cr3({ preview: hevcPreview("PRVW", 1620, 1080) });
  const result = await extractThumbnail(bytes);
  assert.deepEqual(result, {
    found: false,
    format: "cr3",
    reason: "only hevc preview present",
  });
  assert.deepEqual(await listThumbnails(bytes), []);
});

test("an HEVC THMB alone is enough to explain the empty result", async () => {
  const result = await extractThumbnail(cr3());
  assert.equal(result.found, false);
  assert.equal(result.reason, "only hevc preview present");
});

test("a CR3 with no previews at all keeps the generic reason", async () => {
  const result = await extractThumbnail(cr3({ thumb: box("free", Buffer.alloc(16)) }));
  assert.equal(result.found, false);
  assert.equal(result.reason, "no embedded preview");
});

test("an hvcC beyond the preview header is not mistaken for an HEVC preview", async () => {
  const late = box("THMB", Buffer.alloc(80), box("hvcC", Buffer.alloc(6)));
  const result = await extractThumbnail(cr3({ thumb: late }));
  assert.equal(result.reason, "no embedded preview");
});

test("the CLI resolves an HEVC-only CR3 with exit 0 and the reason in --json", async () => {
  const dir = await mkdtemp(join(tmpdir(), "erp-hevc-"));
  try {
    const file = join(dir, "hdr.cr3");
    await writeFile(file, cr3());
    const run = spawnSync(process.execPath, [CLI, file, "--json"]);
    assert.equal(run.status, 0);
    assert.equal(JSON.parse(run.stdout.toString()).reason, "only hevc preview present");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
