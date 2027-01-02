// What the site editors write: validation of each command. Text only, never markup or script.
import { z } from 'zod';
import { listingCommands } from './agenda.ts';
import { blockCommands, blockList } from './blocks.ts';
import { pageTemplateIds } from './page-templates.ts';

const id = z.uuid();
const line = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).optional();
const body = z.string().trim().min(1).max(12_000);
const colour = z.string().regex(/^#[\da-f]{6}$/i);
const link = z.url({ protocol: /^https$/ }).max(200);

export const fonts = ['system', 'serif', 'rounded'] as const;
export const socialNetworks = ['facebook', 'instagram', 'youtube', 'website'] as const;
// A few fixed presentations of the same content, and the home page blocks that can be ordered or left out.
export const templates = ['classic', 'banner', 'columns'] as const;
export const homeBlocks = ['about', 'news', 'events', 'offers', 'sections', 'contact'] as const;

export const corners = ['soft', 'square', 'round'] as const;
export const densities = ['normal', 'compact', 'airy'] as const;

// White text is drawn on this colour: WCAG 2.2 AA asks for a contrast of at least 4.5.
export function contrastWithWhite(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05);
}

export const heroTargets = ['offers', 'contact', 'events', 'news'] as const;

export const siteSettings = z.strictObject({
  enabled: z.boolean().default(false),
  // Arabic comes first unless the association chooses otherwise (porteur decision, 2 January 2027).
  defaultLang: z.enum(['ar', 'fr']).default('ar'),
  ctaTarget: z.enum(heroTargets).default('offers'), ctaLabelFr: optional(40), ctaLabelAr: optional(40),
  heroTitleFr: optional(100), heroTitleAr: optional(100), secondTarget: z.enum(heroTargets).optional(),
  taglineFr: optional(160), taglineAr: optional(160),
  aboutFr: optional(4000), aboutAr: optional(4000),
  newsLabelFr: optional(40), newsLabelAr: optional(40),
  accent: colour.optional(), font: z.enum(fonts).default('system'),
  logoId: id.optional(), logoArId: id.optional(), heroId: id.optional(),
  secondary: colour.optional(), headingFont: z.enum(fonts).optional(), template: z.enum(templates).default('classic'),
  corners: z.enum(corners).optional(), density: z.enum(densities).optional(),
  home: z.array(z.enum(homeBlocks)).max(homeBlocks.length).refine((list) => new Set(list).size === list.length).optional(),
  hideNewsMenu: z.boolean().default(false), hideEventsMenu: z.boolean().default(false), hideOffersMenu: z.boolean().default(false),
  address: optional(240), email: z.email().max(254).optional(), phone: optional(30),
  facebook: link.optional(), instagram: link.optional(), youtube: link.optional(), website: link.optional(),
  footerFr: optional(300), footerAr: optional(300), hideNassijSignature: z.boolean().optional(),
  blocks: blockList.optional(),
});


const pageSlug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60);
const state = z.enum(['draft', 'published', 'archived']);
export const siteCommands = z.discriminatedUnion('action', [
  siteSettings.omit({ blocks: true }).extend({ action: z.literal('settings.save') }),
  siteSettings.omit({ blocks: true }).extend({ action: z.literal('settings.draft') }),
  z.strictObject({ action: z.literal('settings.publish') }),
  z.strictObject({ action: z.literal('settings.discard') }),
  ...blockCommands,
  ...listingCommands,
  z.strictObject({ action: z.literal('page.save'), pageId: id.optional(),
    slug: pageSlug,
    titleFr: line(160), titleAr: optional(160), bodyFr: body, bodyAr: body.optional(),
    position: z.number().int().min(0).max(999).default(0), inMenu: z.boolean().default(false) }),
  z.strictObject({ action: z.literal('page.template'), slug: pageSlug, templateId: z.enum(pageTemplateIds) }),
  z.strictObject({ action: z.literal('page.state'), pageId: id, state }),
  z.strictObject({ action: z.literal('post.save'), postId: id.optional(), titleFr: line(160), titleAr: optional(160),
    summaryFr: optional(300), summaryAr: optional(300), bodyFr: body, bodyAr: body.optional(), category: optional(60),
    audience: z.enum(['public', 'members']).default('public'), mediaId: id.optional(), pinned: z.boolean().default(false),
    publishAt: z.iso.datetime().optional(),
    eventStart: z.iso.datetime().optional(), eventEnd: z.iso.datetime().optional(),
    placeFr: optional(160), placeAr: optional(160) }),
  z.strictObject({ action: z.literal('post.state'), postId: id, state }),
  z.strictObject({ action: z.literal('section.present'), sectionId: id, summaryFr: line(600), summaryAr: optional(600),
    visible: z.boolean().default(false) }),
  z.strictObject({ action: z.literal('media.remove'), mediaId: id }),
]);
export const mediaDetails = z.strictObject({
  altFr: line(200), altAr: optional(200), consentReference: line(120),
});
