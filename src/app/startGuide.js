// "Where to start": product-written suggestions for a learner's next drives. They
// describe exposure, not skill: nothing here judges whether a learner is safe or ready.
// Shared with the service, which checks stage IDs and focus labels against it.
// communityLevel > 0 means community routes are offered easiest first.
import { PRACTICE_CONDITIONS, PRACTICE_SKILLS } from "./practiceData.js";

export const START_STAGES = [
  {
    id: "new", answer: "Not yet", summary: "Hasn't driven yet",
    place: "An empty parking lot", minutes: "20–30 minutes", when: "Daylight, dry weather, few other cars",
    skills: ["Starting and stopping", "Turns", "Mirror and blind-spot checks"], conditions: ["Light traffic"], communityLevel: 1,
    tips: [
      "Before moving, set the seat, mirrors and steering wheel together and find the lights, wipers and hazard switch.",
      "Practice gentle braking to a stop at a chosen line, then smooth starts.",
      "Keep the first drive short and end on something that went well.",
    ],
  },
  {
    id: "lot", answer: "A few times in a parking lot", summary: "Has practiced in a parking lot",
    place: "Quiet residential streets", minutes: "About 30 minutes", when: "Daylight, light traffic",
    skills: ["Turns", "Intersections", "Speed control", "Parking"], conditions: ["Residential roads", "Light traffic"], communityLevel: 1,
    tips: [
      "Talk through stop signs and right-of-way before the drive.",
      "Agree on simple, early directions: \"At the next stop sign, turn right.\"",
      "Practice holding a steady speed below the limit.",
    ],
  },
  {
    id: "quiet", answer: "Comfortable on quiet streets", summary: "Comfortable on quiet streets",
    place: "Busier local roads", minutes: "30–45 minutes", when: "Moderate traffic, daylight",
    skills: ["Lane changes", "Intersections", "Following distance", "Backing up"], conditions: ["City traffic", "Light traffic"], communityLevel: 2,
    tips: [
      "Practice mirror, signal, blind-spot check before each lane change.",
      "Count a following gap of at least three seconds behind the car ahead.",
      "Pick a route with a few left turns at traffic lights.",
    ],
  },
  {
    id: "busy", answer: "Ready for busier roads", summary: "Ready for busier roads",
    place: "Highways, roundabouts and new conditions", minutes: "45–60 minutes", when: "Add traffic, rain and night driving gradually, one at a time",
    skills: ["Highway merging", "Roundabouts", "Following distance", "Lane changes"], conditions: ["Highway", "Heavy traffic", "Rural roads", "Rain", "Night driving"], communityLevel: 0,
    tips: [
      "Practice merging at a quieter time of day first.",
      "Try a familiar route at dusk before a first full night drive.",
      "Add one new condition at a time rather than several at once.",
    ],
  },
];

export const START_STAGE_IDS = START_STAGES.map((stage) => stage.id);
export const FOCUS_CHOICES = [...PRACTICE_SKILLS, ...PRACTICE_CONDITIONS];
export const MAX_FOCUS = 6;

export const stageById = (id) => START_STAGES.find((stage) => stage.id === id) ?? null;

/** Everything the learner has practiced so far, from logged drives.
 * @param {{ practicedSkills?: string[], practicedConditions?: string[] }[]} [drives] */
export function practiced(drives = []) {
  const skills = new Set(), conditions = new Set();
  for (const drive of drives) {
    for (const item of drive.practicedSkills ?? []) skills.add(item);
    for (const item of drive.practicedConditions ?? []) conditions.add(item);
  }
  return { skills, conditions };
}

const unique = (items) => [...new Set(items)];

/**
 * Ideas for the next drive. Focus choices come first, then the stage's own skills;
 * skills from this stage and earlier ones that haven't been logged yet are listed
 * separately. Without a stage, the first stage is used as a gentle default.
 * @param {{ stage?: string, focus?: string[], drives?: { practicedSkills?: string[], practicedConditions?: string[] }[] }} [options]
 */
export function nextDriveIdeas({ stage: stageId = "", focus = [], drives = [] } = {}) {
  const stage = stageById(stageId) ?? START_STAGES[0];
  const index = START_STAGES.indexOf(stage);
  const done = practiced(drives);
  const focusSkills = focus.filter((item) => PRACTICE_SKILLS.includes(item));
  const focusConditions = focus.filter((item) => PRACTICE_CONDITIONS.includes(item));
  const skills = unique([...focusSkills, ...stage.skills]).slice(0, 4);
  const conditions = unique([...focusConditions, ...stage.conditions]).slice(0, 4);
  const earlier = START_STAGES.slice(0, index + 1);
  const notYet = {
    skills: unique(earlier.flatMap((item) => item.skills)).filter((item) => !done.skills.has(item)),
    conditions: unique(earlier.flatMap((item) => item.conditions)).filter((item) => !done.conditions.has(item)),
  };
  return { stage, chosen: !!stageById(stageId), skills, conditions, notYet, driveCount: drives.length };
}

/** Parses and checks a focus list (a JSON string array) against the catalog. */
export function parseFocus(value) {
  if (value === undefined || value === "") return [];
  let parsed;
  try { parsed = typeof value === "string" && value.length <= 2000 ? JSON.parse(value) : null; } catch { parsed = null; }
  if (!Array.isArray(parsed) || parsed.length > MAX_FOCUS || new Set(parsed).size !== parsed.length || !parsed.every((item) => FOCUS_CHOICES.includes(item))) return null;
  return FOCUS_CHOICES.filter((item) => parsed.includes(item));
}
