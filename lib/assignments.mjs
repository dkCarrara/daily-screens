// The script format deliberately supports a small, predictable subset of YAML.
export function scriptFields(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (front === undefined) return {};
  const fields = {};
  let key;
  const scalar = value => {
    if (value.startsWith('"')) {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
    return value.replace(/^'(.*)'$/, (_, s) => s.replaceAll("''", "'"));
  };
  for (const line of front.split(/\r?\n/)) {
    const field = line.match(/^(\w+):[ \t]*(.*)$/);
    if (field) {
      key = field[1];
      fields[key] = key === 'roles' ? [] : scalar(field[2].trim());
    } else if (key === 'roles') {
      const item = line.match(/^[ \t]*-\s+(.+?)\s*$/);
      if (item) fields.roles.push(scalar(item[1]));
    }
  }
  return fields;
}
export function validateAssignment(value, clients) {
  if (typeof value.client !== 'string' || !clients.some(c => c.name === value.client))
    throw new Error('Choose a client.');
  if (
    !Array.isArray(value.roles) ||
    !value.roles.length ||
    value.roles.some(r => typeof r !== 'string' || !r.trim() || r.length > 200)
  )
    throw new Error('Add at least one role.');
  if (new Set(value.roles.map(r => r.trim().toLowerCase())).size !== value.roles.length)
    throw new Error('Remove duplicate roles.');
}
export function validatePrompt(value, clients) {
  validateAssignment(value, clients);
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 200)
    throw new Error('Enter a prompt name.');
  if (typeof value.instructions !== 'string' || !value.instructions.trim())
    throw new Error('Enter instructions.');
  if (typeof value.reference !== 'string') throw new Error('Reference must be text.');
  return {
    name: value.name.trim(),
    client: value.client,
    roles: value.roles.map(r => r.trim()),
    instructions: value.instructions,
    reference: value.reference,
  };
}
