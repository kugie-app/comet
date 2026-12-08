import { useCallback, useMemo, useState } from "react";

/**
 * Keyboard selection over a list that changes under it (archive, sync). The selection sticks to
 * the same item by key; when that item leaves, it stays at the same index.
 */
export function useSelection<T>(items: T[], keyOf: (t: T) => string, initialKey: string | null = null) {
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = useMemo(() => {
    if (items.length === 0) return -1;
    const byKey = selectedKey ? items.findIndex((i) => keyOf(i) === selectedKey) : -1;
    if (byKey >= 0) return byKey;
    return Math.min(selectedIndex, items.length - 1);
    // keyOf is stable by convention
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, selectedKey, selectedIndex]);
  const select = useCallback(
    (i: number) => {
      const item = items[i];
      if (item === undefined) return;
      setSelectedIndex(i);
      setSelectedKey(keyOf(item));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items],
  );
  /** The selected item is about to disappear: hold the cursor at its index. */
  const release = useCallback(() => {
    setSelectedKey(null);
    setSelectedIndex(selected);
  }, [selected]);
  const reset = useCallback(() => {
    setSelectedKey(null);
    setSelectedIndex(0);
  }, []);
  return {
    selected,
    current: selected >= 0 ? items[selected] : undefined,
    select,
    release,
    reset,
    next: () => select(Math.min(selected + 1, items.length - 1)),
    prev: () => select(Math.max(selected - 1, 0)),
  };
}
