// Validate the written calendar day before applying the offset. Date.parse
// can roll February 30 into March, hiding a valid secondary timestamp.
function timestamp(value: string) {
  const parts = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!parts) return;
  const local = Date.parse(value.slice(0, -parts[2].length) + "Z");
  if (!Number.isFinite(local) || !new Date(local).toISOString().startsWith(parts[1])) return;
  const time = Date.parse(value);
  if (Number.isFinite(time)) return new Date(time).toISOString();
}

export function joplinDates(get: (name: string) => string) {
  let invalid = false;
  function firstValid(field: string) {
    for (const key of ["user_" + field, field]) {
      const raw = get(key);
      if (!raw) continue;
      const iso = timestamp(raw);
      if (iso) return iso;
      invalid = true;
    }
  }
  const createdAt = firstValid("created_time");
  const updatedAt = firstValid("updated_time");
  return { createdAt, updatedAt, invalid };
}
