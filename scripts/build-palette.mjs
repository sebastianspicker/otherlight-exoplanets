/**
 * Writes the colours of design/palette.json into the Browser stylesheet, the canvas palette and
 * the Apple asset catalog. With --check it changes nothing and fails when a generated file differs
 * or a text or line colour falls below its contrast limit.
 */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const THEMES = ["dark", "projector"];
const COLOR_SETS = "apps/apple/App/Assets.xcassets/Palette";
const NOTICE = "Generated from design/palette.json by scripts/build-palette.mjs. Do not edit.";

const kebab = (name) => name.replace(/([A-Z0-9]+)/g, "-$1").toLowerCase();
const pascal = (name) => name[0].toUpperCase() + name.slice(1);

function channels(hex) {
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error(`Not a lower-case #rrggbb colour: ${hex}`);
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
}

/** WCAG 2.2 relative luminance. */
function luminance(hex) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(first, second) {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

function contrastFailures(palette) {
  return THEMES.flatMap((theme) =>
    palette.contrast.flatMap(([front, back, minimum]) => {
      const ratio = contrastRatio(palette.roles[front][theme], palette.roles[back][theme]);
      return ratio >= minimum
        ? []
        : [`${theme}: ${front} on ${back} is ${ratio.toFixed(2)}:1, below ${minimum}:1`];
    }),
  );
}

/** `#aabbcc` as `#abc` where possible, the form the stylesheet lint asks for. */
const shortHex = (hex) => hex.replace(/^#(.)\1(.)\2(.)\3$/, "#$1$2$3");

function stylesheet(roles) {
  const block = (selector, theme, scheme) => {
    const lines = Object.entries(roles).map(
      ([name, role]) => `  --${kebab(name)}: ${shortHex(role[theme])};`,
    );
    return `${selector} {\n${lines.join("\n")}\n\n  color-scheme: ${scheme};\n}\n`;
  };
  return `/* ${NOTICE} */\n\n${block(":root", "dark", "dark")}\n${block(':root[data-theme="projector"]', "projector", "light")}`;
}

function canvasPalette(roles) {
  const theme = (name) => {
    const lines = Object.entries(roles).map(([role, value]) => `    ${role}: "${value[name]}",`);
    return `  ${name}: {\n${lines.join("\n")}\n  },`;
  };
  return `/** ${NOTICE} */\nexport const PALETTE = {\n${THEMES.map(theme).join("\n")}\n} as const;\n`;
}

/** The projector value is the light appearance; the dark one is used wherever the app is dark. */
function colorSet(role) {
  const entry = (hex, appearances) => {
    const [red, green, blue] = channels(hex).map(
      (value) => `0x${value.toString(16).toUpperCase().padStart(2, "0")}`,
    );
    const color = { "color-space": "srgb", components: { red, green, blue, alpha: "1.000" } };
    return { ...(appearances && { appearances }), color, idiom: "universal" };
  };
  const dark = [{ appearance: "luminosity", value: "dark" }];
  const colors = [entry(role.projector), entry(role.dark, dark)];
  return `${JSON.stringify({ colors, info: { author: "xcode", version: 1 } }, null, 2)}\n`;
}

function generatedFiles(palette) {
  const files = new Map([
    ["apps/browser/src/presentation/styles/palette.css", stylesheet(palette.roles)],
    ["apps/browser/src/presentation/render/canvas/palette.ts", canvasPalette(palette.roles)],
    [
      `${COLOR_SETS}/Contents.json`,
      `${JSON.stringify({ info: { author: "xcode", version: 1 }, properties: { "provides-namespace": true } }, null, 2)}\n`,
    ],
  ]);
  for (const [name, role] of Object.entries(palette.roles)) {
    files.set(`${COLOR_SETS}/${pascal(name)}.colorset/Contents.json`, colorSet(role));
  }
  return files;
}

async function readOptional(file) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Colour sets for roles that no longer exist would stay usable in the Apple apps. */
async function strayColorSets(files) {
  const entries = await readdir(path.join(repositoryRoot, COLOR_SETS)).catch(() => []);
  return entries
    .filter((entry) => entry.endsWith(".colorset") && !files.has(`${COLOR_SETS}/${entry}/Contents.json`))
    .map((entry) => `${COLOR_SETS}/${entry} has no role in design/palette.json`);
}

async function main() {
  const check = process.argv.includes("--check");
  const palette = JSON.parse(await readFile(path.join(repositoryRoot, "design/palette.json"), "utf8"));
  const files = generatedFiles(palette);
  const problems = contrastFailures(palette);
  for (const [name, content] of files) {
    const target = path.join(repositoryRoot, name);
    if ((await readOptional(target)) === content) continue;
    if (check) {
      problems.push(`${name} differs from design/palette.json; run pnpm design:build`);
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
  }
  problems.push(...(await strayColorSets(files)));
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Palette ${check ? "check passed" : "written"} (${files.size} files).\n`);
}

await main();
