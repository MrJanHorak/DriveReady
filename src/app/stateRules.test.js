import test from "node:test";
import assert from "node:assert/strict";
import { STATE_RULES, ruleFor, spaceState } from "./stateRules.js";

test("covered states carry hours, sources and a review date", () => {
  for (const rule of Object.values(STATE_RULES)) {
    assert.ok(rule.hours > rule.nightHours && rule.nightHours > 0, rule.code);
    assert.ok(rule.resources.length >= 2 && rule.resources.every((item) => item.link.startsWith("https://")));
    assert.match(rule.checked, /2026/);
  }
  assert.equal(STATE_RULES.SC.nightHours, 10);
  assert.equal(STATE_RULES.GA.nightHours, 6);
});

test("older spaces default to Georgia and other states have no target", () => {
  assert.equal(spaceState(undefined), "GA");
  assert.equal(spaceState("XX"), "GA");
  assert.equal(ruleFor("SC").name, "South Carolina");
  assert.equal(ruleFor("OTHER"), null);
});
