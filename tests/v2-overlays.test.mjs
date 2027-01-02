import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  MAX_OVERLAY_BYTES,
  overlayDelete,
  overlayImport,
  overlayList,
  overlayPath
} from "../dist/services/local-api/src/v2/overlay-library.js";

function findBinary(name) {
  const res = spawnSync(name, ["-version"], { stdio: "ignore", windowsHide: true });
  return res.status === 0 ? name : null;
}

const FFMPEG_BIN = findBinary("ffmpeg");
const FFPROBE_BIN = findBinary("ffprobe");

// Minimal valid 1x1 PNG (base64)
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=";

function createMockStore(dir) {
  return {
    getDataDirectory: () => dir
  };
}

describe("v2 overlay-library", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  async function makeTempStore() {
    const dir = await mkdtemp(join(tmpdir(), "atris-overlay-test-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    return { dir, store: createMockStore(dir) };
  }

  it("overlayList returns empty array when no overlays exist", async () => {
    const { store } = await makeTempStore();
    const list = await overlayList(store);
    assert.deepEqual(list, []);
  });

  it("overlayImport rejects invalid extensions, path traversal names, and bad base64", async () => {
    const { store } = await makeTempStore();
    const ffmpeg = FFMPEG_BIN ?? "ffmpeg";

    await assert.rejects(() =>
      overlayImport(store, ffmpeg, { name: "evil.svg", data: TINY_PNG_BASE64 })
    );
    await assert.rejects(() =>
      overlayImport(store, ffmpeg, { name: "../evil.png", data: TINY_PNG_BASE64 })
    );
    await assert.rejects(() =>
      overlayImport(store, ffmpeg, { name: "ok.png", data: "not!valid!base64" })
    );
  });

  it("overlayImport rejects disguised non-image bytes and oversized payloads", async () => {
    const { store } = await makeTempStore();
    const ffmpeg = FFMPEG_BIN ?? "ffmpeg";

    const fakePng = Buffer.from("not actually a png file").toString("base64");
    await assert.rejects(
      () => overlayImport(store, ffmpeg, { name: "fake.png", data: fakePng }),
      (err) => err?.status === 400 || err?.statusCode === 400 || err?.message === "invalid_overlay"
    );

    const oversized = Buffer.alloc(MAX_OVERLAY_BYTES + 16, 0x41).toString("base64");
    await assert.rejects(() =>
      overlayImport(store, ffmpeg, { name: "big.png", data: oversized })
    );
  });

  it("overlayPath and overlayDelete reject unknown, preset, and traversal ids", async () => {
    const { store } = await makeTempStore();

    for (const badId of ["wow", "oops", "../secret", "00000000-0000-0000-0000-000000000000"]) {
      await assert.rejects(
        () => overlayPath(store, badId),
        (err) => err?.message === "overlay_not_found"
      );
      await assert.rejects(
        () => overlayDelete(store, badId),
        (err) => err?.message === "overlay_not_found"
      );
    }
  });

  it(
    "overlayImport transcodes PNG to bounded GIF, lists, resolves, and deletes it",
    { skip: !FFMPEG_BIN },
    async () => {
      const { dir, store } = await makeTempStore();
      const created = await overlayImport(store, FFMPEG_BIN, {
        name: "reaction.png",
        data: TINY_PNG_BASE64
      });

      assert.match(created.id, /^[a-f0-9-]{36}$/);
      assert.equal(created.name, "reaction.png");

      const list = await overlayList(store);
      assert.deepEqual(list, [created]);

      const filePath = await overlayPath(store, created.id);
      assert.ok(filePath.startsWith(join(dir, "overlay-library")));
      assert.ok(filePath.endsWith(".gif"));

      const info = await stat(filePath);
      assert.ok(info.size > 0);

      const header = (await readFile(filePath)).subarray(0, 6).toString("ascii");
      assert.ok(header === "GIF87a" || header === "GIF89a");

      await overlayDelete(store, created.id);
      assert.deepEqual(await overlayList(store), []);
      await assert.rejects(() => overlayPath(store, created.id));
    }
  );

  it(
    "overlayImport clamps large images to max 480px",
    { skip: !FFMPEG_BIN || !FFPROBE_BIN },
    async () => {
      const { store } = await makeTempStore();
      const gen = spawnSync(
        FFMPEG_BIN,
        [
          "-nostdin",
          "-v", "error",
          "-f", "lavfi",
          "-i", "color=c=red:s=800x600:d=0.1",
          "-frames:v", "1",
          "-f", "image2pipe",
          "-vcodec", "png",
          "pipe:1"
        ],
        { windowsHide: true }
      );
      assert.equal(gen.status, 0);

      const created = await overlayImport(store, FFMPEG_BIN, {
        name: "large.png",
        data: gen.stdout.toString("base64")
      });
      const filePath = await overlayPath(store, created.id);

      const probe = spawnSync(
        FFPROBE_BIN,
        [
          "-v", "error",
          "-select_streams", "v:0",
          "-show_entries", "stream=width,height",
          "-of", "csv=p=0:s=x",
          filePath
        ],
        { encoding: "utf8", windowsHide: true }
      );
      assert.equal(probe.status, 0);
      const [width, height] = probe.stdout.trim().split("x").map(Number);
      assert.ok(width > 0 && width <= 480, `unexpected width ${width}`);
      assert.ok(height > 0 && height <= 480, `unexpected height ${height}`);
    }
  );
});
