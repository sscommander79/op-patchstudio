/** Whether the props, state or refs of any mounted component still lead to this object. */
export function isHeld(wanted: unknown): boolean {
  const container = document.body.firstElementChild as unknown as Record<string, object>,
    key = Object.keys(container).find((name) => name.startsWith('__reactContainer$'))!,
    root = container[key] as { stateNode: { current: object } };
  const seen = new Set<unknown>(),
    open: unknown[] = [root.stateNode.current];
  while (open.length) {
    const value = open.pop();
    if (!value || typeof value !== 'object' || value instanceof Node || seen.has(value)) continue;
    if (value === wanted) return true;
    seen.add(value);
    if (value instanceof Map || value instanceof Set) open.push(...value.values());
    // The render before the current one is kept by React itself until the next one.
    for (const [name, next] of Object.entries(value))
      if (name !== 'alternate' && !name.startsWith('_debug')) open.push(next);
  }
  return false;
}
