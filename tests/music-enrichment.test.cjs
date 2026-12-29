/* eslint-disable @typescript-eslint/no-require-imports -- isolated CommonJS sandbox for the transpiled service */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const vm = require("node:vm");

// Exercise the service against an isolated fake database and resolver. No
// production data, network or MusicBrainz quota is used by these tests.
function makeService({ pending, cached = [], resolve, update = async () => ({ count: 1 }) }) {
  class RateLimit extends Error {
    constructor(retryAfterMs) { super("RATE_LIMIT"); this.retryAfterMs = retryAfterMs; }
  }
  const calls = { metadataReads: 0, updates: [], external: 0 };
  const prisma = {
    listenBrainzListen: {
      findMany: async ({ where }) => { assert.equal(where.userId, "user-1"); return pending; },
      updateMany: async (args) => { calls.updates.push(args); return update(args); },
      count: async () => 10,
    },
    musicMetadata: {
      findMany: async () => { calls.metadataReads += 1; return cached; },
      findUnique: async () => null,
      findFirst: async () => null,
      create: async ({ data }) => ({ id: `created-${data.lookupKey}`, lookupKey: data.lookupKey, canonicalKey: data.canonicalKey, status: data.status }),
    },
  };
  const musicbrainz = {
    createMusicLookupKey: (value) => `key:${value.trackName}`,
    MusicBrainzRateLimitError: RateLimit,
    resolveMusicMetadata: async (value) => { calls.external += 1; return resolve(value, RateLimit); },
  };
  const normalizer = { createCanonicalMusicKey: (value) => `canonical:${value.trackName}` };
  const code = fs.readFileSync(path.join(__dirname, "../src/lib/services/music-metadata.ts"), "utf8");
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mockModule = { exports: {} };
  const dependencies = {
    "server-only": {},
    "@/lib/prisma": { default: prisma, __esModule: true },
    "@/lib/services/musicbrainz": musicbrainz,
    "@/lib/services/music-normalization": normalizer,
  };
  const sandbox = { module: mockModule, exports: mockModule.exports, require: (id) => dependencies[id] ?? require(id), console, Date, Map, Set };
  vm.runInNewContext(js, sandbox, { filename: "music-metadata.js" });
  return { service: mockModule.exports.enrichPendingMusicMetadata, calls };
}

function listen(trackName, releaseName = null) {
  return { trackName, artistName: "Artist", releaseName, recordingMbid: null };
}

test("reuses cached metadata for different source variants without external calls", async () => {
  const cached = [{ id: "m1", lookupKey: "key:Track", canonicalKey: "canonical:Track", status: "RESOLVED" }];
  const { service, calls } = makeService({ pending: [listen("Track", "Album A"), listen("Track", "Album B")], cached, resolve: () => { throw new Error("unexpected lookup"); } });
  const result = await service("user-1");
  assert.equal(calls.metadataReads, 1);
  assert.equal(calls.external, 0);
  assert.equal(calls.updates.length, 2);
  assert.equal(result.linked, 2);
  assert.ok(calls.updates.every((entry) => entry.where.userId === "user-1" && entry.where.musicMetadataId === null));
});

test("stops on rate limiting and leaves pending listens untouched", async () => {
  const { service, calls } = makeService({ pending: [listen("A"), listen("B")], resolve: (_, RateLimit) => { throw new RateLimit(30_000); } });
  const result = await service("user-1");
  assert.equal(calls.external, 1);
  assert.equal(calls.updates.length, 0);
  assert.equal(result.rateLimited, true);
  assert.equal(result.retryAfterMs, 30_000);
  assert.equal(result.remaining, 10);
});

test("bounds new lookups while keeping unmatched tracks distinct from confirmed ones", async () => {
  const { service, calls } = makeService({ pending: [listen("A"), listen("B"), listen("C"), listen("D")], resolve: () => null });
  const result = await service("user-1");
  assert.equal(calls.external, 3);
  assert.equal(result.noMatch, 3);
  assert.equal(result.resolved, 0);
  assert.equal(result.remaining, 10);
});
