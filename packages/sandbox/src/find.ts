// For `find`, which would read some letters as a pattern.
function exact(name: string): string {
  return name.replaceAll(/[\\*?[\]]/gu, String.raw`\$&`);
}

// The arguments with which `find` leaves out some names and all that is below them.
export function without(names: readonly string[]): readonly string[] {
  const list = names.flatMap((name) => ['-o', '-name', exact(name)]);
  return list.length === 0 ? [] : ['(', ...list.slice(1), ')', '-prune', '-o'];
}
