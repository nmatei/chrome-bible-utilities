#!/usr/bin/env node
// Runs one CI check and records its outcome for the PR summary comment (report.cjs).
//
//   node .github/scripts/ci/run-check.cjs "<title>" -- <shell command>
//
// The command's output is passed through unchanged, and the exit code is preserved, so the
// step still fails when the check fails. One JSON line per check is appended to
// $REPORT_DIR/<job>.jsonl.
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function fail(msg) {
  process.stderr.write(`error: ${msg}\n`);
  process.exit(1);
}

const sep = process.argv.indexOf("--");
const title = process.argv[2];
const command = sep === -1 ? "" : process.argv.slice(sep + 1).join(" ");
if (!title || !command) fail('usage: run-check.cjs "<title>" -- <shell command>');

const res = spawnSync("bash", ["-o", "pipefail", "-c", command], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const output = `${res.stdout || ""}${res.stderr || ""}`;
process.stdout.write(output);
const code = res.status === null ? 1 : res.status;

// Pick out findings: workflow-command annotations, claude plugin validate's "❯" lines,
// and warnings PowerShell prints.
const clean = l => l.replace(/\x1b\[[0-9;]*m/g, "").trim();
const lines = output.split(/\r?\n/).map(clean).filter(Boolean);
const errors = [];
const warnings = [];
for (const l of lines) {
  let m;
  if ((m = /^::error[^:]*::(.*)$/.exec(l))) errors.push(m[1]);
  else if ((m = /^::warning[^:]*::(.*)$/.exec(l))) warnings.push(m[1]);
  else if ((m = /^❯\s*(.*)$/.exec(l))) (code ? errors : warnings).push(m[1]);
  else if (/^WARNING:/.test(l) && !/currently in use/.test(l)) warnings.push(l.replace(/^WARNING:\s*/, ""));
}
// A failure that printed no recognisable finding still needs explaining: keep its tail.
const tail = code && !errors.length ? lines.slice(-25).join("\n") : "";

const dir = process.env.REPORT_DIR || path.join(process.env.RUNNER_TEMP || ".", "report");
fs.mkdirSync(dir, { recursive: true });
const job = process.env.GITHUB_JOB || "local";
fs.appendFileSync(
  path.join(dir, `${job}.jsonl`),
  `${JSON.stringify({ job, title, passed: code === 0, errors, warnings, tail })}\n`
);
process.exit(code);
