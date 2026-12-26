#!/usr/bin/env node
// Builds the PR summary comment from the records run-check.cjs wrote.
//
//   node .github/scripts/ci/report.cjs <records-dir> <job=result>... > comment.md
//
// Each <job=result> is a job name and its needs.<job>.result, so a job that died before
// recording anything (a setup step failing, say) still shows up as failed.
"use strict";

const fs = require("fs");
const path = require("path");

const MARKER = "<!-- pr-checks-report -->";
const dir = process.argv[2];
const jobs = Object.fromEntries(process.argv.slice(3).map(a => a.split("=")));
if (!dir) {
  process.stderr.write("error: usage: report.cjs <records-dir> <job=result>...\n");
  process.exit(1);
}

const records = [];
if (fs.existsSync(dir)) {
  for (const f of fs.readdirSync(dir, { recursive: true })) {
    if (!String(f).endsWith(".jsonl")) continue;
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n"))
      if (line.trim()) records.push(JSON.parse(line));
  }
}

const esc = s => s.replace(/\|/g, "\\|");
const errors = records.reduce((n, r) => n + r.errors.length + (!r.passed && !r.errors.length ? 1 : 0), 0);
const warnings = records.reduce((n, r) => n + r.warnings.length, 0);
const brokenJobs = Object.entries(jobs).filter(
  ([j, result]) => result !== "success" && !records.some(r => r.job === j && !r.passed)
);
const failed = records.some(r => !r.passed) || brokenJobs.length;

// Set by the PR_WARNINGS_AS_ERRORS repository variable: warnings then block the merge too.
const strict = /^(true|1|yes)$/i.test(process.env.WARNINGS_AS_ERRORS || "");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

const out = [MARKER];
if (!failed && !warnings) out.push("### ✅ PR checks passed", "", "Every check passed with no warnings.");
else if (!failed && !strict)
  out.push(
    `### ✅ PR checks passed, with ${plural(warnings, "warning")}`,
    "",
    "Warnings do not block the merge, but a reviewer should look at them."
  );
else if (!failed)
  out.push(
    `### ❌ PR checks failed: ${plural(warnings, "warning")}`,
    "",
    "Warnings are treated as errors in this repository (`PR_WARNINGS_AS_ERRORS`). Resolve them and push again."
  );
else
  out.push(
    "### ❌ PR checks failed",
    "",
    `${errors + brokenJobs.length} problem(s) and ${warnings} warning(s). Fix the problems below and push again.`
  );

const blocked = Boolean(failed || (strict && warnings));
if (process.env.GITHUB_OUTPUT)
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `blocked=${blocked}\nwarnings=${warnings}\n`);

out.push("", "| | Check | Findings |", "|---|---|---|");
for (const r of records) {
  const icon = !r.passed ? "❌" : r.warnings.length ? "⚠️" : "✅";
  const n = [r.errors.length && `${r.errors.length} error(s)`, r.warnings.length && `${r.warnings.length} warning(s)`]
    .filter(Boolean)
    .join(", ");
  out.push(`| ${icon} | ${esc(r.title)} | ${n || (r.passed ? "none" : "failed, see below")} |`);
}
for (const [j, result] of brokenJobs)
  out.push(`| ❌ | Job \`${j}\` | ${result} before its checks could report; see the run log |`);

const details = records.filter(r => r.errors.length || r.warnings.length || r.tail);
for (const r of details) {
  out.push("", `#### ${r.passed ? "⚠️" : "❌"} ${r.title}`);
  for (const e of r.errors) out.push(`- **Error:** ${e}`);
  for (const w of r.warnings) out.push(`- Warning: ${w}`);
  if (r.tail) out.push("", "<details><summary>Last lines of output</summary>", "", "```", r.tail, "```", "</details>");
}

const run =
  process.env.GITHUB_SERVER_URL &&
  `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
const sha = (process.env.HEAD_SHA || "").slice(0, 7);
out.push(
  "",
  `<sub>Updated for ${sha ? `\`${sha}\`` : "the latest push"}${run ? ` · [run log](${run})` : ""}. This comment is edited in place on every push.</sub>`
);
process.stdout.write(`${out.join("\n")}\n`);
