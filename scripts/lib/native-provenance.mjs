/**
 * Compares the versions that the Mac app writes into a run manifest with the places that decide them.
 * They are literals in Swift, so an update of one side alone would publish a false provenance.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

const packageRoot = "apps/apple/Packages/OtherlightScience";
export const provenanceSources = {
  nativeRun: `${packageRoot}/Sources/TransitScience/NativeScientificRun.swift`,
  packageManifest: `${packageRoot}/Package.swift`,
  packageLock: `${packageRoot}/Package.resolved`,
  appLock: "apps/apple/OtherlightMac.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved",
  macRun: "apps/apple/MacApp/ScientificRunExecuting.swift",
  toolchain: "scripts/select-swift-toolchain.sh",
  serviceVersion: "services/science/science_backend/__about__.py",
  rootPackage: "package.json",
};

const pinsOf = (lock) =>
  new Map(JSON.parse(lock).pins.map((pin) => [pin.identity, pin.state.version ?? pin.state.revision]));

function lockProblems(sources) {
  const inPackage = pinsOf(sources.packageLock);
  const inApp = pinsOf(sources.appLock);
  return [...new Set([...inPackage.keys(), ...inApp.keys()])]
    .filter((identity) => inPackage.get(identity) !== inApp.get(identity))
    .map(
      (identity) =>
        `${identity} is ${inPackage.get(identity) ?? "missing"} in the science package's lockfile and ` +
        `${inApp.get(identity) ?? "missing"} in the Mac app's`,
    );
}

/** Returns one sentence for each version that two of the given source texts state differently. */
export function nativeProvenanceProblems(sources) {
  const read = (source, pattern) => sources[source].match(pattern)?.[1];
  const version = JSON.parse(sources.rootPackage).version;
  const pairs = [
    [
      "Arrow revision",
      read("nativeRun", /name: "Apache Arrow Swift",\s*version: "([^"]+)"/),
      read("packageManifest", /revision: "([0-9a-f]{40})"/),
    ],
    [
      "Swift version",
      read("macRun", /name: "Swift", version: "([^"]+)"/),
      read("toolchain", /transit_swift_version="([0-9.]+)"/),
    ],
    ["Mac capability version", read("macRun", /capabilityManifestVersion: "([^"]+)"/), version],
    ["science service version", read("serviceVersion", /__version__ = "([^"]+)"/), version],
  ];
  return [
    ...pairs
      .filter(([, stated, decided]) => !stated || stated !== decided)
      .map(([name, stated, decided]) => `${name} is stated as ${stated} but decided as ${decided}`),
    ...lockProblems(sources),
  ];
}

export async function checkNativeProvenance(root) {
  const entries = await Promise.all(
    Object.entries(provenanceSources).map(async ([name, file]) => [
      name,
      await readFile(path.join(root, file), "utf8"),
    ]),
  );
  const problems = nativeProvenanceProblems(Object.fromEntries(entries));
  if (problems.length > 0) throw new Error(`Provenance versions differ:\n- ${problems.join("\n- ")}`);
}
