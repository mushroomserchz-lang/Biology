import { createContext, useContext } from 'react';
import type { DockPanelId } from '../contracts';

export interface WorkbenchUiActions {
  openNewWorld: () => void;
  maximizedPanel: DockPanelId | null;
  setMaximizedPanel: (id: DockPanelId | null) => void;
  restartTutorial: () => void;
}

export const WorkbenchUiContext = createContext<WorkbenchUiActions>({
  openNewWorld: () => undefined,
  maximizedPanel: null,
  setMaximizedPanel: () => undefined,
  restartTutorial: () => undefined
});

export function useUiActions(): WorkbenchUiActions {
  return useContext(WorkbenchUiContext);
}
