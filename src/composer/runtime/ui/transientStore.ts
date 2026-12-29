/** Pointer feedback is not saved UI state and must not rerender the workspace provider. */
export function createTransientStore<T>(initial: T) {
  let value = initial,preview:{value:T}|undefined;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => preview?preview.value:value,
    getCommittedSnapshot: () => value,
    setPreview: (next:T) => {if(preview&&Object.is(preview.value,next))return;preview={value:next};listeners.forEach(listener=>listener());},
    clearPreview: () => {if(!preview)return;preview=undefined;listeners.forEach(listener=>listener());},
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next: T) => {
      if (Object.is(value, next)) return;
      value = next;
      if(!preview)listeners.forEach((listener) => listener());
    },
  };
}
export type TransientStore<T> = ReturnType<typeof createTransientStore<T>>;
