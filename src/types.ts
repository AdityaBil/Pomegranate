export type Stage = 'whole' | 'sliced' | 'bloom' | 'empty' | 'exploded';

export type InteractionMode = 'orbit' | 'pick' | 'knife';

export interface UiState {
  stage: Stage;
  mode: InteractionMode;
  busy: boolean;
  slicing: boolean;
  disintegrating: boolean;
  reducedMotion: boolean;
  arilsRemaining: number;
  arilsTotal: number;
  seedsPicked: number;
  cutsMade: number;
  chunkCount: number;
  maxChunks: number;
  customSliced: boolean;
  knifeAngleDeg: number;
  holdingSeed: boolean;
  soundOn: boolean;
}

export const DEFAULT_UI: UiState = {
  stage: 'whole',
  mode: 'orbit',
  busy: false,
  slicing: false,
  disintegrating: false,
  reducedMotion: false,
  arilsRemaining: 0,
  arilsTotal: 0,
  seedsPicked: 0,
  cutsMade: 0,
  chunkCount: 0,
  maxChunks: 6,
  customSliced: false,
  knifeAngleDeg: 0,
  holdingSeed: false,
  soundOn: true,
};

export type ActionLabel = 'Slice' | 'Peel' | 'Shake' | 'Wipe';
