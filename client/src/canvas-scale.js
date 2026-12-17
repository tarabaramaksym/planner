import { createContext, useContext } from 'react';

export const CanvasScaleContext = createContext({ current: 1 });

export function useCanvasScale() {
  return useContext(CanvasScaleContext);
}
