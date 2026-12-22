/**
 * Rejects schemas that use a keyword the contract validator does not implement. Such a keyword would
 * be ignored, and a document that breaks it would pass.
 */
const object = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const annotations = ["$schema", "$id", "$comment", "$defs", "title", "description"];
const single = ["items", "additionalProperties", "propertyNames", "not", "if", "then", "else"];
const lists = ["prefixItems", "allOf"];
const maps = ["properties", "$defs"];
const assertions = [
  "$ref",
  "const",
  "enum",
  "type",
  "required",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "pattern",
  "format",
];
const supported = new Set([...annotations, ...single, ...lists, ...maps, ...assertions]);

function assertSupportedKeywords(schema, location) {
  for (const keyword of Object.keys(schema)) {
    if (!supported.has(keyword)) throw new Error(`${location} uses unsupported keyword "${keyword}".`);
  }
  // Only the target of a $ref is evaluated, so anything beside it would be ignored.
  const beside = Object.keys(schema).filter(
    (keyword) => keyword !== "$ref" && !annotations.includes(keyword),
  );
  if (schema.$ref !== undefined && beside.length > 0)
    throw new Error(`${location} has "${beside[0]}" beside $ref, which is not evaluated.`);
  if (schema.format !== undefined && schema.format !== "date-time")
    throw new Error(`${location} uses unsupported format "${schema.format}".`);
  if (schema.type !== undefined && typeof schema.type !== "string")
    throw new Error(`${location} uses a list of types, which is not supported.`);
}

export function assertSupportedSchema(schema, location) {
  if (!object(schema)) return;
  assertSupportedKeywords(schema, location);
  for (const key of single) assertSupportedSchema(schema[key], `${location}/${key}`);
  for (const key of lists)
    (schema[key] ?? []).forEach((nested, index) =>
      assertSupportedSchema(nested, `${location}/${key}/${index}`),
    );
  for (const key of maps)
    for (const [name, nested] of Object.entries(schema[key] ?? {}))
      assertSupportedSchema(nested, `${location}/${key}/${name}`);
}
