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

function normalizeState(raw: Partial<DuoFoldState> | null | undefined): DuoFoldState {
  if (!raw) return FALLBACK_STATE;
  return {
    isSupported: Boolean(raw.isSupported),
    status: raw.status ?? 'unsupported',
    angle: typeof raw.angle === 'number' ? raw.angle : Math.PI,
    verticalBarEdge: raw.verticalBarEdge ?? 'unspecified',
    division: raw.division ?? null,
    occlusions: Array.isArray(raw.occlusions) ? raw.occlusions : [],
  };
}

export function getDuoFoldState(): DuoFoldState {
  if (!NativeDuoFold) return FALLBACK_STATE;
  try {
    return normalizeState(NativeDuoFold.getFoldState());
  } catch {
    return FALLBACK_STATE;
  }
}

export function subscribeDuoFold(listener: (state: DuoFoldState) => void): () => void {
  if (!NativeDuoFold) return () => {};
  const sub = NativeDuoFold.addListener('onFoldChange', (raw) => listener(normalizeState(raw)));
  return () => sub.remove();
}
