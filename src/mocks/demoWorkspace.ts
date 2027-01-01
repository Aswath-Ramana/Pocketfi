import { PocketFiState } from '../types';
import { INITIAL_STATE } from './seedData';

export function buildAdminDemoWorkspace(baseProfile?: Partial<PocketFiState['profile']>): PocketFiState {
  return {
    ...INITIAL_STATE,
    authenticated: true,
    onboardingComplete: true,
    profile: {
      ...INITIAL_STATE.profile,
      ...baseProfile,
      role: 'admin',
    },
  };
}
