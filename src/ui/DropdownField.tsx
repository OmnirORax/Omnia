import {useLayoutEffect, useRef, type ComponentPropsWithoutRef} from 'react';
import {bindDropdown} from './dropdown.ts';

/** React owns the native select and its options. The shared binding owns only the presentation. */
export function Dropdown(props: Omit<ComponentPropsWithoutRef<'select'>, 'multiple' | 'size'>) {
  const root = useRef<HTMLSpanElement>(null), select = useRef<HTMLSelectElement>(null);
  const binding = useRef<ReturnType<typeof bindDropdown>>(null);
  useLayoutEffect(() => {
    const current = bindDropdown(root.current!, select.current!);
    binding.current = current;
    return () => { current.dispose(); binding.current = null; };
  }, []);
  useLayoutEffect(() => { binding.current?.sync(); }, [props.value]);
  return <span ref={root}><select {...props} ref={select} hidden /></span>;
}
