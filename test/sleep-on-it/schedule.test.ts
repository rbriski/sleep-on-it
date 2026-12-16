import assert from "node:assert/strict";
import { test } from "node:test";
import { schedule } from "../../apps/sleep-on-it/host/schedule.ts";

const at = (text: string) => new Date(text).getTime();

test("a nap is fifteen minutes of research, after up to five waiting for the owner", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).deadlineMs, at("2026-12-10T22:20:00"));
});

test("overnight in the evening means six the next morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-10T22:30:00")).deadlineMs,
    at("2026-12-11T06:00:00"),
  );
});

test("overnight after midnight means six the same morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-11T01:00:00")).deadlineMs,
    at("2026-12-11T06:00:00"),
  );
});

test("overnight with under an hour to six means the following morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-11T06:30:00")).deadlineMs,
    at("2026-12-12T06:00:00"),
  );
});

test("a nap reads one round; a night goes back for what is missing", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).rounds, 1);
  assert.equal(schedule("overnight", now).rounds, 3);
});

test("a nap writes its report once; a night keeps looking further and rewriting it", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).cycles, 1);
  assert.ok(schedule("overnight", now).cycles > 10);
});

test("a night waits ten minutes for the owner before it starts; a nap waits five", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).briefMs, 5 * 60_000);
  assert.equal(schedule("overnight", now).briefMs, 10 * 60_000);
});
