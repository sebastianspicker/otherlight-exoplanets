/**
 * Opens the served Pages build in headless Chrome and checks that the app starts and computes a
 * curve. The HTTP smoke cannot see a script that loads and then fails.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { URL } from "node:url";

const CHROME_PATHS = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

function findChrome() {
  const configured = process.env.CHROME_BIN;
  if (configured) {
    assert.ok(existsSync(configured), `CHROME_BIN does not exist: ${configured}`);
    return configured;
  }
  return CHROME_PATHS.find((candidate) => existsSync(candidate));
}

/** Returns the document after the start, and everything the page wrote to the console. */
function renderPage(chrome, url) {
  // A fresh profile keeps the check away from the user's own; the system clears its temp folder.
  const profile = mkdtempSync(path.join(tmpdir(), "otherlight-pages-"));
  const result = spawnSync(
    chrome,
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--enable-logging=stderr",
      "--v=0",
      "--window-size=1440,900",
      "--virtual-time-budget=8000",
      `--user-data-dir=${profile}`,
      "--dump-dom",
      url,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 90_000 },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Chrome exited with ${result.status}:\n${result.stderr}`);
  const messages = result.stderr.split("\n").filter((line) => line.includes("CONSOLE"));
  return { html: result.stdout, messages };
}

function textOf(html, id) {
  const match = new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html);
  assert.ok(match, `The started page has no element #${id}`);
  return match[1].trim();
}

function assertStarted(name, { html, messages }) {
  assert.deepEqual(messages, [], `${name}: the page wrote to the console`);
  assert.match(html, /id="observatoryDepthA"/, `${name}: the app shell is missing`);
}

const chrome = findChrome();
if (!chrome) {
  // A missing browser must not look like a passed check on the machine that decides the deployment.
  assert.ok(!process.env.CI, "No Chrome found; set CHROME_BIN");
  process.stdout.write("Skipped the rendered Pages check: no Chrome found. Set CHROME_BIN to run it.\n");
  process.exit(0);
}

const base = new URL(process.argv[2]);

const simulation = renderPage(chrome, base.href);
assertStarted("Simulation", simulation);
assert.match(textOf(simulation.html, "observatoryDepthA"), /^\d+(?:\.\d+)?%$/, "Model A has no depth");
const summary = textOf(simulation.html, "lcSummary");
assert.match(summary, /\d/, `The light curve has no computed summary: ${summary}`);

const lab = renderPage(chrome, new URL("?mode=lab", base).href);
assertStarted("Guided Labs", lab);
assert.match(textOf(lab.html, "didProgress"), /^Step 1 of \d+/, "No lesson is open");

process.stdout.write(`Rendered Pages check passed at ${base.href}\n`);
