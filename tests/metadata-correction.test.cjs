/* eslint-disable @typescript-eslint/no-require-imports -- isolated route test */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function makeRoute(authenticated = true, useRemote = false) {
  const identity = { trackName: "Original", artistName: "Artist", releaseName: null, recordingMbid: null, musicMetadataId: null };
  const listen = { userId: "user-1", ...identity };
  const corrections = [];
  const matches = (row, where) => Object.entries(where).every(([key, value]) => row[key] === value);
  const db = {
    listenBrainzListen: {
      findFirst: async ({ where }) => matches(listen, where) ? { id: "listen" } : null,
      updateMany: async ({ where, data }) => { if (!matches(listen, where)) return { count: 0 }; Object.assign(listen, data); return { count: 1 }; },
    },
    musicMetadata: { findUnique: async () => useRemote ? null : ({ id: "new", title: "Correct", artistName: "Artist", recordingMbid: "valid", status: "RESOLVED" }), create: async () => ({ id: "new" }) },
    metadataCorrection: {
      create: async ({ data }) => { const record = { ...data, id: "correction", revertedAt: null }; corrections.push(record); return record; },
      findFirst: async ({ where }) => corrections.findLast((row) => matches(row, where)) ?? null,
      update: async ({ data }) => Object.assign(corrections[0], data),
    },
  };
  db.$transaction = async (fn) => fn(db);
  const source = fs.readFileSync(path.join(__dirname, "../src/app/api/library/correction/route.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mockModule = { exports: {} };
  const dependencies = {
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    "@/lib/auth": { auth: async () => authenticated ? { user: { id: "user-1" } } : null },
    "@/lib/prisma": { __esModule: true, default: db },
    "@/lib/services/music-normalization": { normalizeMusicBrainzId: (id) => id === "valid" ? id : null },
    "@/lib/services/musicbrainz": { MusicBrainzRateLimitError: class extends Error {}, resolveMusicMetadata: async () => useRemote ? { recordingMbid: "valid", title: "Correct", artistName: "Artist", albumName: null, durationMs: null, artistMbids: [], tags: [], qualityFlags: [], source: "RECORDING_MBID", confidence: 100, qualityScore: 100 } : null },
  };
  vm.runInNewContext(js, { module: mockModule, exports: mockModule.exports, require: (id) => dependencies[id] ?? require(id), console, Date });
  return { post: (body) => mockModule.exports.POST({ headers: { get: () => "application/json" }, json: async () => body }), identity, listen, corrections };
}

test("preview, apply and undo only update the owner's association", async () => {
  const { post, identity, listen, corrections } = makeRoute();
  const preview = await post({ action: "preview", identity, recordingMbid: "valid" });
  assert.equal(preview.body.data.title, "Correct");
  const applied = await post({ action: "apply", identity, recordingMbid: "valid", expected: preview.body.data });
  assert.equal(applied.body.data.updated, 1);
  assert.equal(listen.musicMetadataId, "new");
  assert.equal(listen.trackName, "Original");
  const status = await post({ action: "status", identity: { ...identity, musicMetadataId: "new" } });
  assert.equal(status.body.data.id, "correction");
  const undone = await post({ action: "undo", correctionId: "correction" });
  assert.equal(undone.status, 200);
  assert.equal(listen.musicMetadataId, null);
  assert.ok(corrections[0].revertedAt);
  assert.equal((await post({ action: "undo", correctionId: "correction" })).status, 409);
});

test("can preview and confirm a public recording not yet in the local catalog", async () => {
  const { post, identity, listen } = makeRoute(true, true);
  const preview = await post({ action: "preview", identity, recordingMbid: "valid" });
  assert.equal(preview.body.data.id, null);
  const result = await post({ action: "apply", identity, recordingMbid: "valid", expected: preview.body.data });
  assert.equal(result.status, 200);
  assert.equal(listen.musicMetadataId, "new");
});

test("rejects unauthorized and unowned corrections", async () => {
  assert.equal((await makeRoute(false).post({ action: "undo", correctionId: "correction" })).status, 401);
  const { post, identity, listen } = makeRoute();
  assert.equal((await post({ action: "apply", identity: { ...identity, trackName: "Other" }, recordingMbid: "valid" })).status, 404);
  assert.equal(listen.musicMetadataId, null);
  assert.equal((await post({ action: "preview", identity, recordingMbid: "invalid" })).status, 400);
  assert.equal((await post({ action: "apply", identity, recordingMbid: "valid", expected: { recordingMbid: "valid", title: "Altered" } })).status, 409);
  assert.equal(listen.musicMetadataId, null);
});
