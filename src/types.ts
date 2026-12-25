export type Stage = 'whole' | 'sliced' | 'bloom' | 'empty' | 'exploded';

export interface UiState {
  stage: Stage;
  busy: boolean;
  slicing: boolean;
  disintegrating: boolean;
  reducedMotion: boolean;
  arilsRemaining: number;
  arilsTotal: number;
  soundOn: boolean;
}

export const DEFAULT_UI: UiState = {
  stage: 'whole',
  busy: false,
  slicing: false,
  disintegrating: false,
  reducedMotion: false,
  arilsRemaining: 0,
  arilsTotal: 0,
  soundOn: true,
};

export type ActionLabel = 'Slice' | 'Peel' | 'Shake' | 'Wipe';
