/* eslint-disable @typescript-eslint/no-require-imports -- isolated TypeScript module */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");
const code = fs.readFileSync(path.join(__dirname, "../src/lib/dashboard-news.ts"), "utf8");
const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleStub = { exports: {} };
vm.runInNewContext(js, { module: moduleStub, exports: moduleStub.exports, Date, URLSearchParams });
const { buildDashboardNews, parseNewsSnapshot, createNewsSnapshot } = moduleStub.exports;

const snapshot = (overrides = {}) => ({ version: 1, observedAt: "2026-12-01T00:00:00.000Z", totalListens: 99, artists: [{ name: "Artist & Co", count: 20 }], tracks: [{ title: "Song", artist: "Artist & Co", count: 5, lastPlayedAt: "2026-01-01T00:00:00.000Z" }], ...overrides });

test("compares observations and describes imported totals without claiming new plays", () => {
  const previous = snapshot();
  const current = snapshot({ observedAt: "2026-12-20T00:00:00.000Z", totalListens: 102, artists: [{ name: "Artist & Co", count: 22 }], tracks: [{ title: "Song", artist: "Artist & Co", count: 6, lastPlayedAt: "2026-12-10T00:00:00.000Z" }] });
  const result = buildDashboardNews(previous, current);
  assert.deepEqual(Array.from(result, (item) => item.category), ["listens", "artists", "tracks", "milestones"]);
  assert.match(result[0].detail, /antigas importadas/);
  assert.match(result[1].href, /%26/);
  assert.match(result[3].title, /Cem ecos/);
});

test("ignores first visits, decreasing totals, unobserved artists and ambiguous tracks", () => {
  const old = snapshot();
  const current = snapshot({ observedAt: "2026-12-20T00:00:00.000Z", totalListens: 50, artists: [{ name: "New", count: 40 }], tracks: [old.tracks[0], { ...old.tracks[0], count: 20, lastPlayedAt: "2026-12-10T00:00:00.000Z" }] });
  assert.equal(buildDashboardNews(null, current).length, 0);
  assert.equal(buildDashboardNews(old, current).length, 0);
  assert.equal(buildDashboardNews(current, old).length, 0);
});

test("does not announce an old or future listen as a revisit", () => {
  const old = snapshot();
  for (const lastPlayedAt of ["2026-11-20T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]) {
    const current = snapshot({ observedAt: "2026-12-20T00:00:00.000Z", tracks: [{ ...old.tracks[0], count: 6, lastPlayedAt }] });
    assert.equal(buildDashboardNews(old, current).some((item) => item.category === "tracks"), false);
  }
});

test("validates local snapshots and only captures ListenBrainz data", () => {
  assert.equal(parseNewsSnapshot("{"), null);
  assert.equal(parseNewsSnapshot(JSON.stringify(snapshot({ totalListens: -1 }))), null);
  assert.equal(parseNewsSnapshot(JSON.stringify(snapshot())).totalListens, 99);
  assert.equal(createNewsSnapshot({ dataSource: "legacy", stats: {} }, new Date()), null);
});
