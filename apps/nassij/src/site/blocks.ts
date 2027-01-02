// The home page as a list of blocks: what a block holds and how the list is changed. Text and choices only.
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';

// Blocks fed by the business records: one of each at most.
export const dataBlocks = ['about', 'news', 'events', 'offers', 'sections', 'contact'] as const;
// Blocks the association writes itself.
export const freeBlocks = ['text', 'steps', 'proof', 'team', 'partners', 'practical', 'faq', 'gallery', 'documents', 'cta'] as const;
const blockTypes = [...dataBlocks, ...freeBlocks] as const;
export const itemBlocks: readonly string[] = ['steps', 'proof', 'team', 'partners', 'practical', 'faq'];
export const variants = ['plain', 'framed', 'accent'] as const;
export const linkTargets = ['offers', 'contact', 'events', 'news'] as const;
export const maxItems = 6;
export const maxPictures = 6;
const maxBlocks = 20;

const optional = (max: number) => z.string().trim().max(max).optional();
const blockContent = {
  variant: z.enum(variants).optional(),
  titleFr: optional(80), titleAr: optional(80), textFr: optional(2000), textAr: optional(2000),
  items: z.array(z.strictObject({ titleFr: z.string().trim().min(1).max(120), titleAr: optional(120),
    textFr: optional(600), textAr: optional(600), mediaId: z.uuid().optional(),
    url: z.url({ protocol: /^https$/ }).max(200).optional() })).max(maxItems).optional(),
  target: z.enum(linkTargets).optional(), buttonFr: optional(40), buttonAr: optional(40), mediaId: z.uuid().optional(),
  images: z.array(z.uuid()).max(maxPictures).optional(), files: z.array(z.uuid()).max(maxItems).optional(),
};
const block = z.strictObject({ id: z.uuid(), type: z.enum(blockTypes), hidden: z.boolean().default(false), ...blockContent });
export const blockList = z.array(block).max(maxBlocks);
export type Block = z.infer<typeof block>;
export type BlockType = Block['type'];

const id = z.uuid();
export const blockCommands = [
  z.strictObject({ action: z.literal('layout.add'), type: z.enum(blockTypes) }),
  z.strictObject({ action: z.literal('layout.move'), blockId: id, direction: z.enum(['up', 'down']) }),
  z.strictObject({ action: z.literal('layout.toggle'), blockId: id }),
  z.strictObject({ action: z.literal('layout.duplicate'), blockId: id }),
  z.strictObject({ action: z.literal('layout.remove'), blockId: id }),
  z.strictObject({ action: z.literal('layout.edit'), blockId: id, ...blockContent }),
  z.strictObject({ action: z.literal('layout.publish') }),
  z.strictObject({ action: z.literal('layout.discard') }),
] as const;
export type BlockCommand = z.infer<(typeof blockCommands)[number]>;

// The same block keeps the same name until the list is first stored.
function stableId(organisation: string, type: string) {
  const hex = createHash('sha256').update(organisation + ':' + type).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// A site that never arranged its blocks keeps the order it already shows.
export const blocksFrom = (home: readonly string[] | undefined, organisation = ''): Block[] =>
  (home ?? dataBlocks).flatMap((type) => (dataBlocks as readonly string[]).includes(type)
    ? [{ id: stableId(organisation, type), type: type as BlockType, hidden: false }] : []);

// Returns the changed list, or undefined when the change does not apply to it.
export function changeBlocks(list: Block[], command: Exclude<BlockCommand, { action: 'layout.publish' | 'layout.discard' }>) {
  if (command.action === 'layout.add') {
    const single = (dataBlocks as readonly string[]).includes(command.type);
    if (list.length >= maxBlocks || single && list.some((item) => item.type === command.type)) return undefined;
    return [...list, { id: randomUUID(), type: command.type, hidden: false }];
  }
  const at = list.findIndex((item) => item.id === command.blockId);
  if (at < 0) return undefined;
  const next = [...list];
  const found = next[at]!;
  switch (command.action) {
    case 'layout.move': {
      const to = command.direction === 'up' ? at - 1 : at + 1;
      if (to < 0 || to >= next.length) return undefined;
      [next[at], next[to]] = [next[to]!, found];
      return next;
    }
    case 'layout.toggle':
      next[at] = { ...found, hidden: !found.hidden };
      return next;
    case 'layout.duplicate':
      if ((dataBlocks as readonly string[]).includes(found.type) || next.length >= maxBlocks) return undefined;
      next.splice(at + 1, 0, { ...found, id: randomUUID() });
      return next;
    case 'layout.remove':
      next.splice(at, 1);
      return next;
    case 'layout.edit': {
      const content: Partial<typeof command> = { ...command };
      delete content.action;
      delete content.blockId;
      next[at] = { id: found.id, type: found.type, hidden: found.hidden, ...content };
      return next;
    }
  }
}
