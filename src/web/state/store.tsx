/**
 * Preact binding for the wizard machine: a Context + provider + `useWizard`
 * hook over `useReducer`. Kept separate from machine.ts so the reducer stays
 * pure and framework-free; this is the only place the two meet. No signals, no
 * external state library — the flow is one linear reducer.
 */

import { type ComponentChildren, createContext } from "preact";
import { useContext, useReducer } from "preact/hooks";
import { initialState, reducer, type WizardEvent, type WizardState } from "./machine";

interface WizardStore {
  state: WizardState;
  dispatch: (event: WizardEvent) => void;
}

const WizardContext = createContext<WizardStore | null>(null);

export function WizardProvider({ children }: { children: ComponentChildren }) {
  const [state, dispatch] = useReducer(reducer, null, initialState);
  return <WizardContext.Provider value={{ state, dispatch }}>{children}</WizardContext.Provider>;
}

export function useWizard(): WizardStore {
  const store = useContext(WizardContext);
  if (!store) {
    throw new Error("useWizard must be used within <WizardProvider>");
  }
  return store;
}

/** Short, copyable id attached to a failure so a user can report it in one tap. */
export function newCorrelationId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  const raw = uuid ? uuid.replace(/-/g, "") : Math.random().toString(16).slice(2);
  return `E-${raw.slice(0, 6).toUpperCase()}`;
}
