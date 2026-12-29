/* eslint-disable @typescript-eslint/no-require-imports -- isolated route test */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function makeRoute(authenticated = true) {
  const reads = [];
  const grouped = Array.from({ length: 30 }, (_, i) => ({
    musicMetadataId: `id-${i}`, recordingMbid: null, trackName: `Track ${i}`, artistName: "Artist", releaseName: "Album",
    _count: { _all: 30 - i }, _sum: { durationMs: 180000 }, _max: { durationMs: 180000, listenedAt: new Date("2026-01-01") },
  }));
  const prisma = {
    listenBrainzListen: { groupBy: async (args) => { assert.equal(args.where.userId, "user-1"); return grouped; } },
    musicMetadata: { findMany: async (args) => {
      reads.push(args);
      return args.where.id.in.map((id) => args.select.coverArtUrl
        ? { id, releaseDate: "2020", coverArtUrl: `https://example.org/${id}`, qualityFlags: [], source: "TEXT_SEARCH" }
        : { id, title: `Title ${id}`, artistName: "Artist", albumName: "Album", durationMs: 180000, status: "RESOLVED", confidence: 95, qualityScore: 95, recordingMbid: null, tags: ["rock"] });
    } },
  };
  const source = fs.readFileSync(path.join(__dirname, "../src/app/api/library/route.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mockModule = { exports: {} };
  const dependencies = {
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    "@/lib/auth": { auth: async () => authenticated ? { user: { id: "user-1" } } : null },
    "@/lib/prisma": { __esModule: true, default: prisma },
  };
  vm.runInNewContext(js, { module: mockModule, exports: mockModule.exports, require: (id) => dependencies[id] ?? require(id), console, Date, Map, Set });
  return { get: mockModule.exports.GET, reads };
}

test("loads cover details only for the requested page while retaining filters and totals", async () => {
  const { get, reads } = makeRoute();
  const result = await get({ nextUrl: new URL("https://example.org/api/library?page=2&scope=enriched") });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.total, 30);
  assert.equal(result.body.data.items.length, 5);
  assert.equal(result.body.data.items[0].metadata.coverArtUrl, "https://example.org/id-25");
  assert.equal(result.body.data.items[0].metadata.quality, "verified");
  assert.equal(reads[0].where.id.in.length, 30);
  assert.equal(reads[0].select.coverArtUrl, undefined);
  assert.equal(reads[1].where.id.in.length, 5);
});

test("does not query a library without authentication", async () => {
  const { get, reads } = makeRoute(false);
  const result = await get({ nextUrl: new URL("https://example.org/api/library") });
  assert.equal(result.status, 401);
  assert.equal(reads.length, 0);
});
