/* eslint-disable @typescript-eslint/no-require-imports -- isolated TypeScript module */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../src/lib/library-navigation.ts"), "utf8");
const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleStub = { exports: {} };
vm.runInNewContext(js, { module: moduleStub, exports: moduleStub.exports, URLSearchParams });
const { libraryUrl, parseLibraryView, readSavedLibraryViews, emptyLibraryFilters } = moduleStub.exports;

test("round trips search, filters, sort and page without losing special characters", () => {
  const url = libraryUrl("  Dream & Theater ", "missing_duration", "oldest", 3, { ...emptyLibraryFilters, artist: "Álbum & Co", from: "2026-01-01", minPlays: "5" });
  const view = parseLibraryView(url);
  assert.equal(view.query, "Dream & Theater");
  assert.equal(view.filters.artist, "Álbum & Co");
  assert.equal(view.filters.from, "2026-01-01");
  assert.equal(view.scope, "missing_duration");
  assert.equal(view.sort, "oldest");
  assert.equal(view.page, 3);
});

test("refuses external and unrelated URLs and safely normalizes invalid options", () => {
  for (const url of ["https://evil.test/library", "//evil.test/library", "/library/track", "/library#x", "/library?" + "x".repeat(2048)]) assert.equal(parseLibraryView(url), null);
  const view = parseLibraryView("/library?scope=bad&sort=bad&page=-2&q=ok");
  assert.equal(view.scope, "all"); assert.equal(view.sort, "plays"); assert.equal(view.page, 1);
});

test("ignores corrupt storage and rejects unsafe saved views", () => {
  assert.equal(readSavedLibraryViews("{").length, 0);
  const views = readSavedLibraryViews(JSON.stringify([{ id: "one", name: "Épicas", url: "/library?scope=epic" }, { id: "bad", name: "Invalid", url: "https://evil.test" }, { id: "empty", name: " ", url: "/library" }]));
  assert.equal(views.length, 1); assert.equal(views[0].name, "Épicas");
});
