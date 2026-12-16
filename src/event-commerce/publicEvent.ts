import { validateEventPage } from './eventPage';
import type { EventPageBlock, EventPageDocument, EventPageImage } from './eventPage';
export interface PublicEventPayload {
  organization_id: string; event_id: string; organization_name: string; organization_slug?: string;
  event: { title: string; description: string; start_date: string; end_date?: string; location: string; image_url?: string; video_url?: string; timezone?: string };
  document: EventPageDocument; features: { checkout: boolean; caravans: boolean; hero_carousel?: boolean; caravan_individual_signup?: boolean }; public_url?: string; revision: number;
}
const string = (value: unknown, max = 2000) => typeof value === 'string' ? value.slice(0, max) : '';
export function safeHttps(value: unknown): string {
  try { const url = new URL(string(value)); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
/** Explicit allowlist prevents private fields from leaking into SSR/bootstrap HTML. */
export function publicEventPayload(value: unknown): PublicEventPayload {
  const raw = value as PublicEventPayload;
  if (!raw || !string(raw.organization_id) || !string(raw.event_id) || !raw.event) throw new Error('Página de evento indisponível.');
  return {
    organization_id: string(raw.organization_id, 100), event_id: string(raw.event_id, 100), organization_name: string(raw.organization_name, 200), organization_slug: string(raw.organization_slug, 100),
    event: { title: string(raw.event.title, 240), description: string(raw.event.description, 8000), start_date: string(raw.event.start_date, 60), end_date: string(raw.event.end_date, 60), location: string(raw.event.location, 1000), image_url: safeHttps(raw.event.image_url), video_url: safeHttps(raw.event.video_url), timezone: string(raw.event.timezone, 100) },
    document: validateEventPage(raw.document), features: { checkout: raw.features?.checkout === true, caravans: raw.features?.caravans === true, hero_carousel: raw.features?.hero_carousel === true, caravan_individual_signup: raw.features?.caravan_individual_signup === true }, public_url: safeHttps(raw.public_url), revision: Number(raw.revision) || 0,
  };
}
export function heroImages(content: EventPageBlock['content'], eventImage?: string): EventPageImage[] {
  if (content.images?.length) return content.images;
  const url = content.image_url || eventImage;
  return url ? [{ image_url: url, alt: '' }] : [];
}
export function eventHeroCover(payload: PublicEventPayload): string {
  const hero = payload.document.blocks.find(block => block.type === 'hero' && block.visible);
  return hero ? heroImages(hero.content, payload.event.image_url)[0]?.image_url || '' : payload.event.image_url || '';
}
export function eventPath(path: string): { church: string; event: string } | null {
  const match = path.match(/^\/e\/([a-z0-9][a-z0-9-]{0,99})\/([a-z0-9][a-z0-9-]{0,119})\/?$/);
  return match ? { church: match[1], event: match[2] } : null;
}
