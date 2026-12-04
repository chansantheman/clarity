import { requireOptionalNativeModule } from 'expo-modules-core';

export type HingeStatus = 'unsupported' | 'closed' | 'partiallyOpen' | 'fullyOpen';
export type VerticalBarEdge = 'unspecified' | 'leading' | 'trailing';

export type ReservedRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  isActive: boolean;
};

export type DivisionRegion = ReservedRect;
export type OcclusionRegion = ReservedRect;

export type DuoFoldState = {
  isSupported: boolean;
  status: HingeStatus;
  angle: number;
  verticalBarEdge: VerticalBarEdge;
  division: DivisionRegion | null;
  occlusions: OcclusionRegion[];
};

type DuoFoldNativeModule = {
  getFoldState(): DuoFoldState;
  addListener(
    eventName: 'onFoldChange',
    listener: (state: DuoFoldState) => void,
  ): { remove(): void };
};

const NativeDuoFold = requireOptionalNativeModule<DuoFoldNativeModule>('DuoFold');

const FALLBACK_STATE: DuoFoldState = {
  isSupported: false,
  status: 'unsupported',
  angle: Math.PI,
  verticalBarEdge: 'unspecified',
  division: null,
  occlusions: [],
};

export function getDuoFoldState(): DuoFoldState {
  if (!NativeDuoFold) return FALLBACK_STATE;
  try {
    return NativeDuoFold.getFoldState();
  } catch {
    return FALLBACK_STATE;
  }
}

export function subscribeDuoFold(listener: (state: DuoFoldState) => void): () => void {
  if (!NativeDuoFold) return () => {};
  const sub = NativeDuoFold.addListener('onFoldChange', listener);
  return () => sub.remove();
}
