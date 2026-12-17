export interface ValueTreeCycleEdge {
  readonly nodeIndex: number;
  readonly argIndex: number;
  readonly targetKey: string;
}

interface IndexedValueNode {
  readonly index: number;
  readonly argKeys: readonly string[];
}

interface TraversalFrame {
  readonly key: string;
  readonly node: IndexedValueNode;
  argIndex: number;
}

export const findValueTreeCycleEdges = <T extends { readonly key: string }>(
  nodes: readonly T[],
  getArgKeys: (node: T) => readonly string[],
  duplicateKeys?: ReadonlySet<string>,
): ValueTreeCycleEdge[] => {
  const duplicates = new Set<string>(duplicateKeys);
  const nodeByKey = new Map<string, IndexedValueNode>();

  for (const [index, node] of nodes.entries()) {
    if (nodeByKey.has(node.key)) {
      duplicates.add(node.key);
      continue;
    }
    nodeByKey.set(node.key, { index, argKeys: getArgKeys(node) });
  }

  // 1 = on the active DFS stack (visiting), 2 = fully explored (acyclic).
  const state = new Map<string, 1 | 2>();
  const cycleEdges: ValueTreeCycleEdge[] = [];

  for (const [startKey, startNode] of nodeByKey) {
    if (duplicates.has(startKey) || state.has(startKey)) {
      continue;
    }

    state.set(startKey, 1);
    const stack: TraversalFrame[] = [
      { key: startKey, node: startNode, argIndex: 0 },
    ];

    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (!frame) {
        break;
      }

      if (frame.argIndex >= frame.node.argKeys.length) {
        state.set(frame.key, 2);
        stack.pop();
        continue;
      }

      const argIndex = frame.argIndex;
      frame.argIndex += 1;
      const targetKey = frame.node.argKeys[argIndex];
      if (targetKey === undefined || duplicates.has(targetKey)) {
        continue;
      }

      const targetState = state.get(targetKey);
      if (targetState === 1) {
        cycleEdges.push({
          nodeIndex: frame.node.index,
          argIndex,
          targetKey,
        });
        continue;
      }

      if (targetState === 2) {
        continue;
      }

      const targetNode = nodeByKey.get(targetKey);
      if (!targetNode) {
        continue;
      }

      state.set(targetKey, 1);
      stack.push({ key: targetKey, node: targetNode, argIndex: 0 });
    }
  }

  return cycleEdges;
};
