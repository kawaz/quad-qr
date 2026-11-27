// Option checks shared by the renderers. A renderer has no failure that depends on the matrix, so an option out of
// range is a programming error and throws (generate / capacity return their failures as values instead).

export function checkCount(name: string, value: number, min: number): number {
  if (!Number.isInteger(value) || value < min) throw new RangeError(`${name} must be an integer of at least ${min}, got ${value}`);
  return value;
}
