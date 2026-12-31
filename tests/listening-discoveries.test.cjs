/* eslint-disable @typescript-eslint/no-require-imports -- isolated TypeScript module */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../src/lib/services/listening-discoveries.ts"), "utf8");
const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleStub = { exports: {} };
vm.runInNewContext(js, { module: moduleStub, exports: moduleStub.exports, Date, Map, Set });
const { buildListeningDiscoveries } = moduleStub.exports;
const event = (date, artist, title = "Song", recordingMbid = null) => ({ listenedAt: new Date(date), artistName: artist, trackName: title, recordingMbid, musicMetadata: null });

test("identifies first imported appearances, growth and old favorites with defined boundaries", () => {
  const rows = [
    event("2026-12-31T12:00:00Z", "New"), event("2026-12-30T12:00:00Z", "New"),
    event("2026-12-31T12:00:00Z", "Growing"), event("2026-12-30T12:00:00Z", "Growing"), event("2026-12-29T12:00:00Z", "Growing"),
    event("2026-11-30T12:00:00Z", "Growing"), event("2026-11-29T12:00:00Z", "Growing"),
    event("2026-01-01T00:00:00Z", "Old", "Forgotten"), event("2026-01-02T00:00:00Z", "Old", "Forgotten"), event("2026-01-03T00:00:00Z", "Old", "Forgotten"),
  ];
  const result = buildListeningDiscoveries(rows, new Date("2026-12-02T12:00:00Z"), new Date("2026-12-31T12:00:00Z"));
  assert.equal(result.discoveredArtists[0].name, "New");
  assert.equal(result.risingArtists[0].name, "Growing");
  assert.equal(result.risingArtists[0].previousListens, 2);
  assert.equal(result.forgottenTracks[0].title, "Forgotten");
  assert.equal(result.topTracks[0].artist, "Growing");
});

test("does not claim new or rising artists without a comparable period", () => {
  const result = buildListeningDiscoveries([event("2026-12-31T12:00:00Z", "New")], null, new Date("2026-12-31T12:00:00Z"));
  assert.equal(result.discoveredArtists.length, 0);
  assert.equal(result.risingArtists.length, 0);
  assert.equal(result.topTracks.length, 1);
});

test("does not merge different identified recordings with the same title", () => {
  const result = buildListeningDiscoveries([event("2026-12-31T12:00:00Z", "Artist", "Song", "id-a"), event("2026-12-30T12:00:00Z", "Artist", "Song", "id-b")], null, new Date("2026-12-31T12:00:00Z"));
  assert.equal(result.topTracks.length, 2);
});

test("uses non-overlapping equal windows at the boundary", () => {
  const result = buildListeningDiscoveries([
    event("2026-12-31T12:00:00Z", "Artist"), event("2026-12-30T12:00:00Z", "Artist"), event("2026-12-29T12:00:00Z", "Artist"),
    event("2026-12-02T12:00:00Z", "Artist"), event("2026-12-01T12:00:00Z", "Artist"),
    event("2026-11-03T12:00:00Z", "Artist"),
  ], new Date("2026-12-02T12:00:00Z"), new Date("2026-12-31T12:00:00Z"));
  assert.equal(result.risingArtists[0].listens, 3);
  assert.equal(result.risingArtists[0].previousListens, 2);
  assert.equal(result.discoveredArtists.length, 0);
});
