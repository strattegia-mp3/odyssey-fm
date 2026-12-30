/* eslint-disable @typescript-eslint/no-require-imports -- isolated route test */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

function makeRoute(authenticated = true, missingCover = false, missingDuration = false) {
  const reads = [];
  const groups = [];
  const grouped = Array.from({ length: 30 }, (_, i) => ({
    musicMetadataId: `id-${i}`, recordingMbid: null, trackName: `Track ${i}`, artistName: "Artist", releaseName: "Album",
    _count: { _all: 30 - i }, _sum: { durationMs: 180000 }, _max: { durationMs: missingDuration && i === 29 ? null : 180000, listenedAt: new Date("2026-01-01") },
  }));
  const prisma = {
    listenBrainzListen: { groupBy: async (args) => { assert.equal(args.where.userId, "user-1"); groups.push(args); return grouped; } },
    musicMetadata: { findMany: async (args) => {
      reads.push(args);
      if (args.select.id && Object.keys(args.select).length === 1) return args.where.id.in.filter((id) => !(missingCover && args.where.coverArtUrl && id === "id-0")).map((id) => ({ id }));
      return args.where.id.in.map((id) => args.select.coverArtUrl
        ? { id, releaseDate: "2020", coverArtUrl: `https://example.org/${id}`, qualityFlags: [], source: "TEXT_SEARCH" }
        : { id, title: `Title ${id}`, artistName: "Artist", albumName: "Album", durationMs: missingDuration && id === "id-29" ? null : 180000, status: "RESOLVED", confidence: 95, qualityScore: 95, recordingMbid: null, tags: ["rock"] });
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
  return { get: mockModule.exports.GET, reads, groups };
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
  assert.equal(reads.at(-1).where.id.in.length, 5);
  assert.equal(result.body.data.facets.missing_cover, 0);
  assert.equal(result.body.data.facets.missing_duration, 0);
});

test("filters by missing identifiers using imported and matched metadata", async () => {
  const { get } = makeRoute();
  const result = await get({ nextUrl: new URL("https://example.org/api/library?scope=missing_mbid") });
  assert.equal(result.body.data.total, 30);
  assert.equal(result.body.data.facets.missing_mbid, 30);
});

test("filters missing cover links across the whole library, not only the page", async () => {
  const { get } = makeRoute(true, true);
  const result = await get({ nextUrl: new URL("https://example.org/api/library?scope=missing_cover") });
  assert.equal(result.body.data.total, 1);
  assert.equal(result.body.data.facets.missing_cover, 1);
  assert.equal(result.body.data.items[0].identity.musicMetadataId, "id-0");
});

test("combines filters across the full aggregate and applies the UTC period to listens", async () => {
  const { get, groups } = makeRoute();
  const result = await get({ nextUrl: new URL("https://example.org/api/library?artist=artist&album=album&minMinutes=2&maxMinutes=4&minPlays=29&from=2026-01-01&to=2026-01-31") });
  assert.equal(result.body.data.total, 2);
  assert.equal(groups[0].where.listenedAt.gte.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.equal(groups[0].where.listenedAt.lt.toISOString(), "2026-02-01T00:00:00.000Z");
});

test("rejects malformed and inverted filters before querying the database", async () => {
  const { get, groups } = makeRoute();
  assert.equal((await get({ nextUrl: new URL("https://example.org/api/library?from=2026-02-30") })).status, 400);
  assert.equal((await get({ nextUrl: new URL("https://example.org/api/library?minMinutes=10&maxMinutes=5") })).status, 400);
  assert.equal(groups.length, 0);
});

test("sorts the full filtered set before pagination", async () => {
  const { get } = makeRoute();
  const first = await get({ nextUrl: new URL("https://example.org/api/library?sort=least_played&page=1") });
  const second = await get({ nextUrl: new URL("https://example.org/api/library?sort=least_played&page=2") });
  assert.equal(first.body.data.items[0].playCount, 1);
  assert.equal(first.body.data.items.at(-1).playCount, 25);
  assert.equal(second.body.data.items[0].playCount, 26);
});

test("duration filters exclude unknown durations, including a zero lower bound", async () => {
  const { get } = makeRoute(true, false, true);
  const result = await get({ nextUrl: new URL("https://example.org/api/library?minMinutes=0") });
  assert.equal(result.body.data.total, 29);
  assert.equal(result.body.data.facets.missing_duration, 1);
});

test("does not query a library without authentication", async () => {
  const { get, reads } = makeRoute(false);
  const result = await get({ nextUrl: new URL("https://example.org/api/library") });
  assert.equal(result.status, 401);
  assert.equal(reads.length, 0);
});
