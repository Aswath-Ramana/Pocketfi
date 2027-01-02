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

export interface PublicLearnLessonDetail {
  slug: string;
  title: string;
  topic: string;
  summary: string;
  readMinutes: number;
  publishedAt: string;
  body: string[];
  keyPoints: string[];
  example?: string;
}

export async function fetchPublicLearnLesson(slug: string): Promise<PublicLearnLessonDetail | null> {
  try {
    const res = await apiRequest<Record<string, unknown>>(
      `/public/learn/lessons/${encodeURIComponent(slug)}`
    );
    if (!res || !res.slug) return null;
    const rawBody = res.body ?? res.content ?? res.sections;
    const body: string[] = Array.isArray(rawBody)
      ? rawBody.map((item) =>
          typeof item === 'string'
            ? item
            : String((item as Record<string, unknown>).body ?? (item as Record<string, unknown>).text ?? '')
        ).filter(Boolean)
      : typeof rawBody === 'string' && rawBody.trim()
        ? rawBody.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
        : [];
    const rawPoints = res.key_points ?? res.keyPoints ?? res.takeaways;
    const keyPoints: string[] = Array.isArray(rawPoints)
      ? rawPoints.map((p) => String(p)).filter(Boolean)
      : [];
    const rawDate = String(res.published_at ?? res.publishedAt ?? '').slice(0, 10);
    const publishedAt = rawDate || new Date().toISOString().slice(0, 10);
    const fallbackArticle = PUBLIC_ARTICLES.find((a) => a.slug === String(res.slug));
    return {
      slug: String(res.slug),
      title: String(res.title ?? fallbackArticle?.title ?? slug),
      topic: String(res.category ?? res.topic ?? fallbackArticle?.topic ?? 'Personal Finance'),
      summary: String(res.summary ?? fallbackArticle?.summary ?? ''),
      readMinutes: Number(res.read_minutes ?? res.readMinutes ?? fallbackArticle?.readMinutes ?? 5),
      publishedAt,
      body: body.length > 0 ? body : (fallbackArticle?.body ?? []),
      keyPoints: keyPoints.length > 0 ? keyPoints : (fallbackArticle?.keyPoints ?? []),
      example: res.example ? String(res.example) : fallbackArticle?.example,
    };
  } catch {
    return null;
  }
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
