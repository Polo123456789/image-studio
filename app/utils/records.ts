export function filterRecord<T>(record: Record<string, T>, predicate: (entry: [string, T]) => boolean) {
  return Object.fromEntries(Object.entries(record).filter(predicate))
}
