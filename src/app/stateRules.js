// Supervised-practice rules for the states DriveReady covers, from official sources.
// Each learner space records where the learner will be licensed. Add a state only
// with sourced, reviewed information; anything else shows hours without a target.

export const STATE_RULES = {
  GA: {
    code: "GA", name: "Georgia", agency: "Georgia DDS", agencySite: "dds.georgia.gov",
    hours: 40, nightHours: 6, nightLabel: "at night",
    summary: "Georgia DDS describes 40 hours of supervised driving, including 6 at night, for applicants seeking a Class D license; other requirements also apply.",
    logNote: "Georgia DDS describes 40 hours of supervised driving, 6 of them at night, and asks a parent or guardian to affirm them; check the current requirements at dds.georgia.gov.",
    checked: "November 1, 2026",
    resources: [
      { title: "Learner’s permit (Class CP)", description: "Georgia DDS describes the learner’s permit, application steps, required documents, and who can supervise a permit holder.", link: "https://dds.georgia.gov/georgia-licenses-ids-and-permits/new-license-id-or-permit/how-do-i-learners-permit", linkLabel: "View learner’s permit guidance" },
      { title: "Practice and driver education", description: "Georgia’s teen driving resources explain supervised practice, driver education, and Joshua’s Law. DDS describes 40 hours of supervised driving, including 6 at night, for applicants seeking a Class D license; other requirements also apply.", link: "https://dds.georgia.gov/teen-driving-laws-faqs", linkLabel: "Read teen driving FAQs" },
      { title: "Provisional license (Class D)", description: "Review Georgia DDS’s application requirements, documents, testing, and restrictions for the provisional license. Some circumstances have different rules.", link: "https://dds.georgia.gov/georgia-licenses-ids-and-permits/new-license-id-or-permit/how-do-i-class-d", linkLabel: "View Class D guidance" },
    ],
    more: [
      { label: "Parent and teen driving guide", link: "https://dds.georgia.gov/parent-teen-driving-guide" },
      { label: "Georgia driver’s manual", link: "https://dds.georgia.gov/drivers-manual" },
      { label: "Teen drivers overview", link: "https://dds.georgia.gov/teen-drivers" },
    ],
  },
  SC: {
    code: "SC", name: "South Carolina", agency: "SCDMV", agencySite: "dmv.sc.gov",
    hours: 40, nightHours: 10, nightLabel: "during darkness",
    summary: "For a first license at 15 or 16, SCDMV describes at least 40 hours of practice with a qualified licensed adult, including 10 hours at night, recorded on Form PDLA; other requirements also apply.",
    logNote: "SCDMV describes at least 40 hours of supervised practice, 10 of them at night, certified on SCDMV Form PDLA; check the current requirements at dmv.sc.gov.",
    checked: "December 2, 2026",
    resources: [
      { title: "Beginner’s permit", description: "SCDMV’s teen guide explains the beginner’s permit: who can apply, the vision and knowledge tests, and when and with whom a permit holder may drive.", link: "https://www.dmv.sc.gov/sites/scdmv/files/2025-12/DMVB-35_0.pdf", linkLabel: "Read the SCDMV teen licensing guide (PDF)" },
      { title: "Practice, driver education and Form PDLA", description: "For a first license at 15 or 16, SCDMV describes at least 40 hours of practice with a qualified licensed adult, including 10 at night, a driver’s education course, and holding the permit for 180 days, certified on Form PDLA.", link: "https://dmv.sc.gov/driver-services/drivers-license/teenage-drivers", linkLabel: "View SCDMV’s first license steps" },
      { title: "Conditional and special restricted licenses", description: "SCDMV describes the driving-time and passenger restrictions that apply after the permit. Some circumstances have different rules.", link: "https://dmv.sc.gov/driver-services/drivers-license/teenage-drivers", linkLabel: "Review license restrictions" },
    ],
    more: [
      { label: "SCDMV supervised driving log (DL-008A, PDF)", link: "https://dmv.sc.gov/sites/scdmv/files/2026-01/DL-008A.pdf" },
      { label: "S.C. Code § 56-1-175 (conditional license)", link: "https://law.justia.com/codes/south-carolina/title-56/chapter-1/section-56-1-175/" },
    ],
  },
};

export const STATE_CODES = ["GA", "SC", "OTHER"];
export const STATE_CHOICES = [["GA", "Georgia"], ["SC", "South Carolina"], ["OTHER", "Another state"]];
// Spaces created before states were recorded belong to the Georgia pilot.
export const DEFAULT_STATE = "GA";

/** The space's state code, defaulting older spaces to Georgia. */
export const spaceState = (value) => STATE_CODES.includes(value) ? value : DEFAULT_STATE;
/** Rules for a state code, or null when DriveReady doesn't cover it. */
export const ruleFor = (value) => STATE_RULES[spaceState(value)] ?? null;
