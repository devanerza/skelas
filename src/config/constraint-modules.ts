export const CONSTRAINT_MODULES: Record<string, { dependencies: string[] }> = {
  instructor: { dependencies: [] },
  group: { dependencies: [] },
  room: { dependencies: ["group"] },
  availability: { dependencies: ["instructor"] },
  calendar: { dependencies: [] },
  location: { dependencies: ["instructor", "room"] },
};

export function validateConstraintModules(enabled: string[]): string[] {
  const unique = Array.from(new Set(enabled));
  for (const name of unique) {
    if (!CONSTRAINT_MODULES[name]) {
      throw new Error(`Unknown constraint module: ${name}`);
    }
  }
  for (const name of unique) {
    for (const dep of CONSTRAINT_MODULES[name].dependencies) {
      if (!unique.includes(dep)) {
        throw new Error(`Constraint module '${name}' requires '${dep}'`);
      }
    }
  }
  return unique;
}
