import assert from "node:assert/strict";
import test from "node:test";
import { ListenBrainzTemporaryError, readListenBrainzJson } from "../src/lib/listenbrainz-response.ts";

test("accepts a valid ListenBrainz JSON response", async () => {
  const data = { payload: { listens: [] } };
  const response = new Response(JSON.stringify(data), { headers: { "content-type": "application/json; charset=utf-8" } });
  assert.deepEqual(await readListenBrainzJson(response), data);
});

test("treats a HTTP 200 browser challenge as temporary, not an empty history", async () => {
  const response = new Response("<!DOCTYPE html><title>Verifying your browser</title>", { headers: { "content-type": "text/html" } });
  await assert.rejects(readListenBrainzJson(response), ListenBrainzTemporaryError);
});

test("treats malformed JSON as temporary", async () => {
  const response = new Response("{", { headers: { "content-type": "application/json" } });
  await assert.rejects(readListenBrainzJson(response), ListenBrainzTemporaryError);
});

test("honors a bounded Retry-After for rate limiting", async () => {
  const response = new Response("", { status: 429, headers: { "retry-after": "45" } });
  await assert.rejects(readListenBrainzJson(response), (error) => error instanceof ListenBrainzTemporaryError && error.retryAfterMs === 45_000);
});

test("does not retry a missing user as a transient error", async () => {
  const response = new Response("", { status: 404 });
  await assert.rejects(readListenBrainzJson(response), (error) => error instanceof Error && !(error instanceof ListenBrainzTemporaryError));
});
