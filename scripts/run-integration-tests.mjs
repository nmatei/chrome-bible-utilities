#!/usr/bin/env node
/**
 * Runs all the integration tests: every .mjs file directly inside test/integration/
 * (a new test is picked up automatically, it only has to exit non-zero when it fails).
 *
 *   npm run test-integration
 *   npm run test-integration -- pin         # only the files with "pin" in the name
 *   SLOW=1 npm run test-integration -- pin  # env variables are passed to the tests
 *
 * One at a time: each test opens its own Chrome and needs its windows in front.
 * All of them run, also after a failure. Exits non-zero when any test failed.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../test/integration");
const filter = process.argv[2] || "";
// a test that can't run here (eg. needs 2 screens) exits with process.env.SKIPPED_EXIT_CODE
const SKIPPED_EXIT_CODE = 77;

const files = fs
  .readdirSync(DIR)
  .filter(file => file.endsWith(".mjs") && file.includes(filter))
  .sort();
if (!files.length) {
  console.error(`no integration tests found${filter ? ` for "${filter}"` : ""}`);
  process.exit(1);
}

const results = files.map(file => {
  console.log(`\n===== ${file} =====`);
  const start = Date.now();
  const { status, signal } = spawnSync(process.execPath, [path.join(DIR, file)], {
    stdio: "inherit",
    env: { ...process.env, SKIPPED_EXIT_CODE }
  });
  if (signal === "SIGINT") {
    process.exit(130);
  }
  const result = { 0: "PASS", [SKIPPED_EXIT_CODE]: "SKIPPED" }[status] || "FAIL";
  return { file, result, seconds: Math.round((Date.now() - start) / 1000) };
});

console.log("\n===== Integration tests =====");
results.forEach(({ file, result, seconds }) => console.log(`${result} - ${file} (${seconds}s)`));
process.exit(results.some(r => r.result === "FAIL") ? 1 : 0);
