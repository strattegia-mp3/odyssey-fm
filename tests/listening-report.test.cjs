/* eslint-disable @typescript-eslint/no-require-imports -- isolated service test */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");

function transpile(file, dependencies) {
  const code = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: (id) => dependencies[id] ?? require(id), Date, Map, Set, console });
  return mod.exports;
}

const discoveries = transpile("src/lib/services/listening-discoveries.ts", {});
const row = (date, artist) => ({ listenedAt: new Date(date), trackName: "Track", artistName: artist, releaseName: null, recordingMbid: null, durationMs: null, musicMetadata: null });

test("reports imported coverage and compares adjacent complete-duration windows", async () => {
  const events = [row("2026-12-31T12:00:00Z", "New"), row("2026-12-01T12:00:00Z", "Old"), row("2026-11-01T12:00:00Z", "Outside")];
  const dependencies = {
    "server-only": {},
    "@/lib/prisma": { __esModule: true, default: { listenBrainzSource: { findMany: async ({ where }) => { assert.equal(where.userId, "u1"); return [{ historyImportComplete: false }]; } } } },
    "@/lib/services/listening-events": { getListeningEvents: async (userId) => { assert.equal(userId, "u1"); return events; } },
    "@/lib/services/listening-discoveries": discoveries,
  };
  const { buildListeningReport } = transpile("src/lib/services/listening-report.ts", dependencies);
  const result = await buildListeningReport("u1", "30d");
  assert.equal(result.listens, 1);
  assert.equal(result.previousPeriodListens, 1);
  assert.equal(result.importComplete, false);
  assert.equal(result.discoveries.discoveredArtists[0].name, "New");
  assert.equal(result.knownDurationListens, 0);
});
