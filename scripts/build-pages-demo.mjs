/** Builds the self-contained static screenshot tour without running the product. */

import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { assertNoSymlinkBelowRoot, resolveDisposableOutput } from "./lib/disposable-output.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// The directory is deleted recursively below, so only allowlisted build outputs are accepted.
const outputDirectory = resolveDisposableOutput(repositoryRoot, process.argv[2] ?? "pages-dist");
const assetDirectory = path.join(outputDirectory, "assets");

await assertNoSymlinkBelowRoot(repositoryRoot, outputDirectory);
await rm(outputDirectory, { recursive: true, force: true });
await mkdir(assetDirectory, { recursive: true });

const demo = path.join("apps", "demo");
const brand = path.join("apps", "browser", "public", "brand");
const styles = path.join("apps", "browser", "src", "presentation", "styles");
const screenshots = path.join("docs", "screenshots", "web");

/** The page itself, then everything it shares with the Browser or takes from the tracked captures. */
const pageFiles = ["index.html", "styles.css", "app.js"].map((name) => path.join(demo, name));
const assetFiles = [
  path.join(brand, "otherlight-mark.svg"),
  path.join(brand, "otherlight-wordmark.svg"),
  path.join(styles, "palette.css"),
  path.join(styles, "fonts", "atkinson-hyperlegible-next.woff2"),
  path.join(styles, "fonts", "OFL-atkinson-hyperlegible-next.txt"),
  path.join(screenshots, "01-education-simulation.png"),
  path.join(screenshots, "02-guided-lab.png"),
  path.join(screenshots, "03-scientific-replay.png"),
];
const copyInto = (directory) => (file) =>
  cp(path.join(repositoryRoot, file), path.join(directory, path.basename(file)));

await Promise.all([...pageFiles.map(copyInto(outputDirectory)), ...assetFiles.map(copyInto(assetDirectory))]);

await writeFile(path.join(outputDirectory, ".nojekyll"), "", "utf8");
