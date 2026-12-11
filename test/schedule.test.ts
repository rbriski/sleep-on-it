import assert from "node:assert/strict";
import { test } from "node:test";
import { schedule } from "../src/host/schedule.ts";

const at = (text: string) => new Date(text).getTime();

test("a nap is fifteen minutes", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).deadlineMs, at("2026-12-10T22:15:00"));
});

test("overnight in the evening means seven the next morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-10T22:30:00")).deadlineMs,
    at("2026-12-11T07:00:00"),
  );
});

test("overnight after midnight means seven the same morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-11T01:00:00")).deadlineMs,
    at("2026-12-11T07:00:00"),
  );
});

test("overnight with under an hour to seven means the following morning", () => {
  assert.equal(
    schedule("overnight", at("2026-12-11T06:30:00")).deadlineMs,
    at("2026-12-12T07:00:00"),
  );
});

test("a nap reads one round; a night goes back for what is missing", () => {
  const now = at("2026-12-10T22:00:00");
  assert.equal(schedule("nap", now).rounds, 1);
  assert.equal(schedule("overnight", now).rounds, 3);
});
