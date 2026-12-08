// The sidebar creates and moves collections on its own, on every page that
// shows it. Pages that keep their own copy of the list subscribe here.

const listeners = new Set<() => void>();

export const subscribeCollectionsChanged = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifyCollectionsChanged = () => {
  for (const listener of [...listeners]) listener();
};
