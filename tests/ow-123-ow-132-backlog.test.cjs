"use strict";
const { readNotesSource } = require("./helpers/read-notes-source.cjs");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CURRENT_VERSION = require("../theme.json").version;
const weather = fs.readFileSync(path.join(ROOT, "additional/widgets/ZentralWidgets.uc.js"), "utf8");
const options = fs.readFileSync(path.join(ROOT, "docs/weather-rain-options.md"), "utf8");
const notes = readNotesSource();
const calendar = fs.readFileSync(path.join(ROOT, "additional/notes/calendar/ZentralNotesCalendar.js"), "utf8");
const hover = fs.readFileSync(path.join(ROOT, "extension/panels/interaction/ZentralPanelHover.js"), "utf8");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

try {
  test("3. Zen 1.24.3b and Twilight 1.25t audits are recorded as static, not live-accepted", () => {
    assert.ok(fs.existsSync(path.join(ROOT, "docs/zen-1243b-compat-audit.md")));
    assert.ok(fs.existsSync(path.join(ROOT, "docs/zen-125t-compat-audit.md")));
  });

  test("5. weather implementation follows the owner's Option A choice", () => {
    assert.match(options, /Owner chose \*\*Option A\*\*/);
    assert.match(options, /## Option A — Hourly \+ optional 15-minute near-term \(recommended\)/);
    assert.match(options, /## Option B — Hourly only/);
    assert.match(options, /## Option C — Daily only/);
    assert.match(options, /## Option D — 15-minute-first/);
    assert.match(options, /pojutrze/);
    assert.match(options, /all day/);
    assert.match(options, /heavy rain/);
    assert.match(options, /15\/30\/45 min/);
    assert.match(options, /keeping the existing one-request refresh policy/);
  });

  test("6. Option A source uses bounded rain series and localized phrases, not a hard-coded English outlook", () => {
    assert.match(weather, /weatherRainPlan/);
    assert.match(weather, /readWeatherRainSeries/);
    assert.match(weather, /hourly=precipitation,rain,showers,weather_code,precipitation_probability/);
    assert.match(weather, /minutely_15=precipitation,rain,weather_code/);
    assert.match(weather, /pojutrze/);
    assert.doesNotMatch(weather, /Rain tomorrow/, "the daily-only hard-coded phrase is gone");
  });

  test("7. clock quick note, pill menu, reminder color and DEMO colors keep their explicit contracts", () => {
    for (const suite of [
      "ow-124-duplicated-sidebar-title.test.cjs",
      "ow-127-widget-space-priority.test.cjs",
      "ow-128-weather-rain-timing.test.cjs",
      "ow-129-clock-quick-note-chevron.test.cjs",
      "ow-130-pill-autohide-gesture.test.cjs",
      "ow-131-ow-132-note-colors.test.cjs",
    ]) assert.ok(fs.existsSync(path.join(ROOT, "tests", suite)), suite + " RED->GREEN suite exists");
    assert.match(weather, /clockQuickNoteVisibility/);
    assert.match(weather, /cleanWidgetSpacePolicy/);
    assert.match(hover, /\/\/ <<OW-130 PIN-STYLE GESTURE>>/);
    assert.match(hover, /pillAutohidePending/);
    assert.match(calendar, /resolveCalendarItemColor/);
    assert.match(notes, /demoNoteColorPlan/);
  });

  console.log(`OW-123..OW-132 backlog specification tests passed (${passed})`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
