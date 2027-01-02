import { UserProfile } from '../../types';
import { apiRequest } from './client';
import {
  AuthEnvelopeDTO,
  BackendProfileDTO,
  OnboardingStateDTO,
  PrivacyPreferencesDTO,
  PrivacyResponseDTO,
} from './contracts';

export interface SsoCallbackResult {
  ok: boolean;
  provider: 'google';
  email: string;
  name?: string;
  userId?: string;
  isAdmin?: boolean;
  onboardingCompleted?: boolean;
  suspendedOtpRequired?: boolean;
  otpRequired?: boolean;
  purpose?: 'signup' | 'reactivate';
  message?: string;
  error?: string;
}

export const authApi = {
  async signInWithPassword(
    email: string,
    password: string,
  ): Promise<{
    authenticated: boolean;
    suspendedOtpRequired?: boolean;
    email: string;
    message?: string;
    userId?: string;
    name?: string;
    currency?: string;
    isAdmin: boolean;
    onboardingCompleted?: boolean;
  }> {
    const res = await apiRequest<AuthEnvelopeDTO>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.status === 'suspended_otp_required') {
      return {
        authenticated: false,
        suspendedOtpRequired: true,
        email: res.email ?? email,
        message: res.message,
        isAdmin: false,
      };
    }
    const p = res.profile;
    return {
      authenticated: true,
      email: p?.email ?? email,
      userId: p?.user_id,
      name: p?.name,
      currency: p?.currency,
      isAdmin: Boolean(p?.is_admin),
      onboardingCompleted: p?.onboarding_completed,
    };
  },

  async signUpWithEmail(payload: {
    username: string;
    email: string;
    password: string;
    confirmPassword: string;
    acceptPrivacyPolicy: boolean;
    acceptDataSharing: boolean;
  }): Promise<AuthEnvelopeDTO> {
    return apiRequest<AuthEnvelopeDTO>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        username: payload.username,
        email: payload.email,
        password: payload.password,
        confirm_password: payload.confirmPassword,
        accept_privacy_policy: payload.acceptPrivacyPolicy,
        accept_data_sharing: payload.acceptDataSharing,
      }),
    });
  },

  async verifySignupOtp(email: string, otpCode: string): Promise<AuthEnvelopeDTO> {
    return apiRequest<AuthEnvelopeDTO>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp_code: otpCode }),
    });
  },

  async resendOtp(email: string, purpose: 'signup' | 'reset' | 'reactivate'): Promise<AuthEnvelopeDTO> {
    return apiRequest<AuthEnvelopeDTO>('/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ email, purpose }),
    });
  },

  async forgotPassword(email: string): Promise<AuthEnvelopeDTO> {
    return apiRequest<AuthEnvelopeDTO>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  async resetPassword(payload: {
    email: string;
    otpCode: string;
    password: string;
    confirmPassword: string;
  }): Promise<AuthEnvelopeDTO> {
    return apiRequest<AuthEnvelopeDTO>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: payload.email,
        otp_code: payload.otpCode,
        password: payload.password,
        confirm_password: payload.confirmPassword,
      }),
    });
  },

  async fetchMe(): Promise<BackendProfileDTO> {
    return apiRequest<BackendProfileDTO>('/auth/me');
  },

  async refreshSession(): Promise<boolean> {
    try {
      await apiRequest('/auth/session/refresh', { method: 'POST', skipAuthRefresh: true });
      return true;
    } catch {
      return false;
    }
  },

  async signOut(): Promise<void> {
    try {
      await apiRequest('/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      // Ignore if session cookie is already absent
    }
  },

  async completeSsoCallback(params: { clerkToken?: string }): Promise<SsoCallbackResult> {
    if (!params.clerkToken) {
      return {
        ok: false,
        provider: 'google',
        email: '',
        error: 'No Clerk SSO token received. Please sign in again with Google.',
      };
    }

    try {
      const res = await apiRequest<AuthEnvelopeDTO>('/auth/sso-login', {
        method: 'POST',
        body: JSON.stringify({ clerk_token: params.clerkToken }),
      });
      if (res.status === 'suspended_otp_required') {
        return {
          ok: false,
          provider: 'google',
          email: res.email ?? '',
          suspendedOtpRequired: true,
          purpose: 'reactivate',
          message: res.message,
        };
      }
      if (res.status === 'otp_required') {
        return {
          ok: false,
          provider: 'google',
          email: res.email ?? '',
          otpRequired: true,
          purpose: 'signup',
          message: res.message,
        };
      }
      const p = res.profile;
      if (!p?.email) {
        return {
          ok: false,
          provider: 'google',
          email: '',
          error: 'Backend did not return a verified user profile.',
        };
      }
      return {
        ok: true,
        provider: 'google',
        email: p.email,
        name: p.name,
        userId: p.user_id,
        isAdmin: Boolean(p.is_admin),
        onboardingCompleted: p.onboarding_completed,
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'google',
        email: '',
        error: err instanceof Error ? err.message : 'Google SSO verification failed.',
      };
    }
  },

  async fetchOnboardingState(): Promise<OnboardingStateDTO> {
    return apiRequest<OnboardingStateDTO>('/auth/onboarding-state');
  },

  async patchOnboardingState(patch: Partial<OnboardingStateDTO>): Promise<OnboardingStateDTO> {
    return apiRequest<OnboardingStateDTO>('/auth/onboarding-state', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async updateProfile(patch: Partial<UserProfile>): Promise<Partial<UserProfile>> {
    await apiRequest('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify({
        name: patch.name,
        currency: patch.currency,
        place: patch.city,
      }),
    });
    return patch;
  },

  async fetchPrivacyPreferences(): Promise<PrivacyResponseDTO> {
    return apiRequest<PrivacyResponseDTO>('/auth/privacy');
  },

  async updatePrivacyPreferences(patch: Partial<PrivacyPreferencesDTO>): Promise<PrivacyResponseDTO> {
    return apiRequest<PrivacyResponseDTO>('/auth/privacy', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async updateConsents(consents: UserProfile['consents']): Promise<UserProfile['consents']> {
    await apiRequest('/auth/privacy', {
      method: 'PATCH',
      body: JSON.stringify({
        personalized_insights: consents.analyticsOptIn,
      }),
    });
    return consents;
  },

  async exportDpdpSnapshot(): Promise<{ fileName: string; json: string }> {
    const serverData = await apiRequest('/account/export');
    return {
      fileName: `pocketfi_dpdp_export_${new Date().toISOString().slice(0, 10)}.json`,
      json: JSON.stringify(serverData, null, 2),
    };
  },

  async eraseAllData(): Promise<{ erased: boolean; at: string }> {
    await apiRequest('/auth/delete-account', { method: 'DELETE' });
    return { erased: true, at: new Date().toISOString() };
  },
};
