import { useSyncExternalStore } from 'react';

// Whether a change counts for the device on the canvas or for all screens. One
// choice, made in the toolbar or in the side panel, that holds for the next layer too.
let everywhere = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const setEverywhere = (value: boolean) => { everywhere = value; listeners.forEach(listener => listener()); };
export const useEverywhere = () => useSyncExternalStore(subscribe, () => everywhere);
