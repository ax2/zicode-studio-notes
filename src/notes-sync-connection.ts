export type Connection = { endpoint: string; username: string; vaultId: string };

export function matchesDestination(actual: Connection, expected: Connection): boolean {
  // URL serialization accounts for host case, default ports and the root slash.
  return actual.username === expected.username && actual.vaultId === expected.vaultId &&
    validEndpoint(expected.endpoint) && new URL(actual.endpoint).href === new URL(expected.endpoint).href;
}

function validEndpoint(value: string) {
  if (!/^https:\/\//i.test(value) || /[?#\\\r\n\t]/.test(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
}

// Incomplete settings can be edited, but a restore target must be unambiguous.
// Never forward opaque host fields (e.g. credential references) on the next save.
export function readConnection(value: unknown, allowIncomplete = false): Connection {
  const { endpoint, username, vaultId } = (value ?? {}) as Partial<Connection>;
  if (typeof endpoint !== "string" || typeof username !== "string" || typeof vaultId !== "string" ||
    (endpoint && !validEndpoint(endpoint)) ||
    (!allowIncomplete && (!endpoint || !username.trim() || !vaultId.trim()))) {
    throw Error("Invalid sync connection");
  }
  return { endpoint, username, vaultId };
}
