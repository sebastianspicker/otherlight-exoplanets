/** Writes facts about an export as comment lines above the column names. */
export const csvHeader = (facts: readonly string[]): string =>
  facts.map((fact) => `# ${fact.replace(/\s+/g, " ")}\n`).join("");
