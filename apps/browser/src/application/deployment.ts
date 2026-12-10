/** Provides runtime deployment facts: the GitHub Pages mode and the build identity. */

export function isGitHubPagesRuntime(): boolean {
  return import.meta.env.MODE === "github-pages";
}

/** Version and commit baked in at build time (see vite.config.ts); "dev" when run without Vite. */
export function buildIdentity(): string {
  const version = (import.meta.env.VITE_OTHERLIGHT_VERSION as string | undefined) ?? "dev";
  const commit = import.meta.env.VITE_OTHERLIGHT_COMMIT as string | undefined;
  return commit ? `${version} · build ${commit}` : version;
}
