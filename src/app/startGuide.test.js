import test from "node:test";
import assert from "node:assert/strict";
import { FOCUS_CHOICES, START_STAGES, nextDriveIdeas, parseFocus, stageById } from "./startGuide.js";
import { PRACTICE_CONDITIONS, PRACTICE_SKILLS } from "./practiceData.js";

test("every stage uses only catalog labels", () => {
  for (const stage of START_STAGES) {
    assert.ok(stage.skills.every((item) => PRACTICE_SKILLS.includes(item)), stage.id);
    assert.ok(stage.conditions.every((item) => PRACTICE_CONDITIONS.includes(item)), stage.id);
    assert.ok(stage.tips.length >= 2);
  }
});

test("without a stage the first stage is a default and is marked as not chosen", () => {
  const ideas = nextDriveIdeas();
  assert.equal(ideas.stage.id, "new");
  assert.equal(ideas.chosen, false);
  assert.ok(ideas.skills.includes("Starting and stopping"));
});

test("focus choices come first and the list stays short", () => {
  const ideas = nextDriveIdeas({ stage: "lot", focus: ["Parking", "Rain"] });
  assert.equal(ideas.skills[0], "Parking");
  assert.equal(ideas.conditions[0], "Rain");
  assert.ok(ideas.skills.length <= 4 && ideas.conditions.length <= 4);
  assert.equal(new Set(ideas.skills).size, ideas.skills.length);
});

test("not-yet lists cover this stage and earlier ones, minus what was logged", () => {
  const drives = [{ practicedSkills: ["Turns", "Starting and stopping"], practicedConditions: ["Light traffic"] }];
  const ideas = nextDriveIdeas({ stage: "lot", drives });
  assert.ok(!ideas.notYet.skills.includes("Turns"));
  assert.ok(ideas.notYet.skills.includes("Mirror and blind-spot checks"));
  assert.ok(ideas.notYet.skills.includes("Parking"));
  assert.ok(!ideas.notYet.skills.includes("Highway merging"));
  assert.ok(!ideas.notYet.conditions.includes("Light traffic"));
  assert.equal(ideas.driveCount, 1);
});

test("focus parsing keeps catalog labels in catalog order and refuses anything else", () => {
  assert.deepEqual(parseFocus(""), []);
  assert.deepEqual(parseFocus(JSON.stringify(["Rain", "Turns"])), ["Turns", "Rain"]);
  assert.equal(parseFocus(JSON.stringify(["Drifting"])), null);
  assert.equal(parseFocus(JSON.stringify(["Turns", "Turns"])), null);
  assert.equal(parseFocus(JSON.stringify(FOCUS_CHOICES.slice(0, 7))), null);
  assert.equal(parseFocus("not json"), null);
  assert.equal(stageById("nope"), null);
});
