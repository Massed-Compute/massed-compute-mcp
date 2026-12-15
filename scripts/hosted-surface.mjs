/**
 * The hosted tool surface as the public GET server card shows it (MCDEV-650).
 *
 * The wrapper passes `tools/list` through verbatim, so a tool rename, a
 * reworded description or a flipped `destructiveHint` upstream reaches every
 * user with no release here. The nightly smoke test compares the live card
 * against `fixtures/hosted-surface.json` so such a change is noticed and
 * accepted on purpose (`npm run snapshot:update`), not by accident.
 *
 * Verified: each tool's name, title, description, requiredReadonly and
 * annotations. Not verified: inputSchema. The public card doesn't carry it,
 * and `tools/list` sits behind auth, which this job deliberately has none of.
 */

export const SURFACE_FIELDS = ["name", "title", "description", "requiredReadonly", "annotations"];

const sortKeys = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, sortKeys(value[k])]),
      )
    : value;

/** The verified fields of each tool on the card, sorted by name with stable key order. */
export const normalizeSurface = (card) =>
  (Array.isArray(card?.tools) ? card.tools : [])
    .map((tool) => {
      const out = {};
      for (const field of SURFACE_FIELDS) if (tool?.[field] !== undefined) out[field] = sortKeys(tool[field]);
      return out;
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

const show = (v) => (v === undefined ? "(absent)" : JSON.stringify(v));

/** One human-readable line per difference; empty when the surfaces match. */
export const diffSurface = (expected, actual) => {
  const changes = [];
  const before = new Map(expected.map((t) => [t.name, t]));
  const after = new Map(actual.map((t) => [t.name, t]));
  for (const name of before.keys()) if (!after.has(name)) changes.push(`removed tool ${name}`);
  for (const name of after.keys()) if (!before.has(name)) changes.push(`added tool ${name}`);
  for (const [name, a] of before) {
    const b = after.get(name);
    if (!b) continue;
    for (const field of SURFACE_FIELDS) {
      if (field === "annotations") {
        const keys = new Set([...Object.keys(a.annotations ?? {}), ...Object.keys(b.annotations ?? {})]);
        for (const k of [...keys].sort()) {
          const x = a.annotations?.[k];
          const y = b.annotations?.[k];
          if (JSON.stringify(x) !== JSON.stringify(y)) changes.push(`${name}: annotations.${k} ${show(x)} -> ${show(y)}`);
        }
      } else if (JSON.stringify(a[field]) !== JSON.stringify(b[field])) {
        changes.push(`${name}: ${field} ${show(a[field])} -> ${show(b[field])}`);
      }
    }
  }
  return changes;
};
