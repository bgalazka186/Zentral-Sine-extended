"use strict";
// Parser for "Zentral diagnostic report v1" (docs/DIAGNOSTICS.md). Throws on the first line that breaks the format.
function parseReport(text) {
  const lines = String(text).split("\n");
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (lines[0] !== "Zentral diagnostic report v1") throw new Error("not a v1 report: " + lines[0]);
  if (!/^\[zentral build\] \S/.test(lines[1] || "")) throw new Error("line 2 does not name the build");
  const last = /^RESULT: (.+)$/.exec(lines[lines.length - 1]);
  if (!last) throw new Error("no final RESULT line");
  const sections = [];
  for (const line of lines.slice(2, -1)) {
    const title = /^== (.+) ==$/.exec(line);
    if (title) sections.push({ title: title[1], entries: [] });
    else if (line) {
      const entry = /^([^:]+): (.*)$/.exec(line);
      if (!entry || !sections.length) throw new Error("not `key: value` inside a section: " + line);
      sections[sections.length - 1].entries.push([entry[1], entry[2]]);
    }
  }
  if (!sections.length) throw new Error("no sections");
  return { build: lines[1], sections, result: last[1] };
}
// The text a tool printed, keys stripped, from the `Output` section (or any one-section report).
function reportOutput(text) {
  const { sections } = parseReport(text);
  const section = sections.find((s) => s.title === "Output") || sections[0];
  // Blank lines of the original are `out: ` entries, so nothing is lost.
  return section.entries.map(([, value]) => value).join("\n");
}
module.exports = { parseReport, reportOutput };
