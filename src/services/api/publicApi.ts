import { PUBLIC_ARTICLES } from '../../mocks/marketingData';
import { apiRequest } from './client';

export interface PublicContactPayload {
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
}

export interface PublicContactResponse {
  status: string;
  message: string;
  reference: string;
}

export interface PublicLearnLessonSummary {
  slug: string;
  title: string;
  category: string;
  summary: string;
  readMinutes: number;
}

export function trackPublicAnalyticsEvent(
  event: 'public_calculator_used' | 'tools_cta_clicked' | 'learn_article_viewed',
  properties?: Record<string, unknown>
): void {
  void apiRequest('/analytics/event', {
    method: 'POST',
    body: { event_name: event, properties: properties ?? {} },
  }).catch(() => {
    // Telemetry failures must never disrupt UX
  });
}

export async function submitPublicContact(
  payload: PublicContactPayload
): Promise<PublicContactResponse> {
  const res = await apiRequest<{ id?: number | string; status?: string; message?: string }>(
    '/feedback',
    {
      method: 'POST',
      body: {
        name: payload.name,
        email: payload.email,
        category: payload.category,
        subject: payload.subject,
        message: payload.message,
      },
    }
  );
  return {
    status: res.status || 'received',
    message: res.message || 'Thank you. Your message has been submitted to the PocketFi team.',
    reference: res.id ? `PF-${res.id}` : `PF-${Date.now().toString().slice(-6)}`,
  };
}

export async function fetchPublicLearnLessons(): Promise<{ lessons: PublicLearnLessonSummary[] }> {
  try {
    const res = await apiRequest<{ lessons: Array<Record<string, unknown>> }>('/public/learn/lessons');
    if (Array.isArray(res?.lessons) && res.lessons.length > 0) {
      return {
        lessons: res.lessons.map((l) => ({
          slug: String(l.slug ?? ''),
          title: String(l.title ?? ''),
          category: String(l.category ?? l.topic ?? 'Personal Finance'),
          summary: String(l.summary ?? ''),
          readMinutes: Number(l.read_minutes ?? l.readMinutes ?? 5),
        })),
      };
    }
  } catch {
    // Fallback to static articles if backend is unreachable
  }
  return {
    lessons: PUBLIC_ARTICLES.map((a) => ({
      slug: a.slug,
      title: a.title,
      category: a.topic,
      summary: a.summary,
      readMinutes: a.readMinutes,
    })),
  };
}

export async function calculatePublicTool(
  calcId: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  try {
    return await apiRequest<Record<string, unknown>>(
      `/public/calculators/${encodeURIComponent(calcId)}`,
      { method: 'POST', body: payload }
    );
  } catch {
    return null;
  }
}
