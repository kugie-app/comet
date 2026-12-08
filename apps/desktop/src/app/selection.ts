import { useCallback, useMemo, useState } from "react";

/**
 * Keyboard selection over a list that changes under it (archive, sync). The cursor sticks to the
 * same item by key; when that item leaves, it stays at the same index.
 *
 * Holding Shift while moving (`extendNext` / `extendPrev`) selects a range from where the
 * movement started (the anchor) to the cursor. Any plain move or `clear` drops the range.
 */
export function useSelection<T>(items: T[], keyOf: (t: T) => string, initialKey: string | null = null) {
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const selected = useMemo(() => {
    if (items.length === 0) return -1;
    const byKey = selectedKey ? items.findIndex((i) => keyOf(i) === selectedKey) : -1;
    if (byKey >= 0) return byKey;
    return Math.min(selectedIndex, items.length - 1);
    // keyOf is stable by convention
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, selectedKey, selectedIndex]);
  const anchor = useMemo(
    () => (anchorKey ? items.findIndex((i) => keyOf(i) === anchorKey) : -1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, anchorKey],
  );
  /** Indexes in the range, top to bottom; just the cursor when there is no range. */
  const range = useMemo(() => {
    if (selected < 0) return [];
    if (anchor < 0) return [selected];
    const [a, b] = anchor < selected ? [anchor, selected] : [selected, anchor];
    return Array.from({ length: b - a + 1 }, (_, n) => a + n);
  }, [anchor, selected]);

  const moveTo = useCallback(
    (i: number) => {
      const item = items[i];
      if (item === undefined) return;
      setSelectedIndex(i);
      setSelectedKey(keyOf(item));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items],
  );
  /** Moves the cursor and drops any range. */
  const select = useCallback(
    (i: number) => {
      setAnchorKey(null);
      moveTo(i);
    },
    [moveTo],
  );
  const extend = (to: number) => {
    if (selected < 0) return;
    if (anchor < 0) setAnchorKey(keyOf(items[selected] as T));
    moveTo(Math.max(0, Math.min(to, items.length - 1)));
  };
  /** The selected items are about to disappear: hold the cursor where the range began. */
  const release = useCallback(() => {
    setSelectedKey(null);
    setSelectedIndex(range[0] ?? selected);
    setAnchorKey(null);
  }, [range, selected]);
  const reset = useCallback(() => {
    setSelectedKey(null);
    setSelectedIndex(0);
    setAnchorKey(null);
  }, []);
  return {
    selected,
    current: selected >= 0 ? items[selected] : undefined,
    range,
    /** The items in the range, or the one under the cursor. */
    marked: range.map((i) => items[i] as T),
    /** More than one item is selected. */
    bulk: range.length > 1,
    inRange: (i: number) => range.length > 1 && range.includes(i),
    select,
    release,
    reset,
    clear: () => setAnchorKey(null),
    next: () => select(Math.min(selected + 1, items.length - 1)),
    prev: () => select(Math.max(selected - 1, 0)),
    extendNext: () => extend(selected + 1),
    extendPrev: () => extend(selected - 1),
  };
}
