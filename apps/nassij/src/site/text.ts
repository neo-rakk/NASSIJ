// The only formatting of editors' text: paragraphs, "## " and "### " headings, "- " and "1. " lists, "> " quotes,
// "! " callouts, "---" separators, "=> Label | https://…" buttons and https links. Everything else is shown as
// written, so no markup or script can be published.
import { esc } from '../view.ts';

const address = /(https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/;
const inline = (value: string) => value.split(address).map((part, index) => index % 2
  ? `<a href="${esc(part)}" rel="noopener noreferrer"><bdi>${esc(part)}</bdi></a>` : esc(part)).join('');

const button = /^=> ([^|]+)\| *(https:\/\/[^\s<>"']+)$/;
const lists = [['ul', /^- /], ['ol', /^\d{1,3}\. /]] as const;

function renderBlock(lines: string[]): string {
  if (!lines.length) return '';
  if (lines.length === 1 && lines[0] === '---') return '<hr>';
  for (const [tag, mark] of lists) {
    if (lines.every((line) => mark.test(line))) {
      return '<' + tag + '>' + lines.map((line) => '<li>' + inline(line.replace(mark, '')) + '</li>').join('') + '</' + tag + '>';
    }
  }
  const joined = (mark: string) => lines.map((line) => inline(line.slice(mark.length))).join('<br>');
  if (lines.every((line) => line.startsWith('> '))) return '<blockquote><p>' + joined('> ') + '</p></blockquote>';
  if (lines.every((line) => line.startsWith('! '))) return '<div class="callout"><p>' + joined('! ') + '</p></div>';
  if (lines.every((line) => button.test(line))) {
    return '<p class="actions">' + lines.map((line) => {
      const [, label, href] = button.exec(line)!;
      return '<a class="cta" href="' + esc(href!) + '" rel="noopener noreferrer">' + esc(label!.trim()) + '</a>';
    }).join(' ') + '</p>';
  }
  // Two columns side by side, one row per line: "|| left | right". They stack on a narrow screen.
  if (lines.every((line) => /^\|\| [^|]*\|[^|]*$/.test(line))) {
    const cells = lines.flatMap((line) => line.slice(3).split('|').map((cell) => '<p>' + inline(cell.trim()) + '</p>'));
    return '<div class="columns">' + cells.join('') + '</div>';
  }
  const title = /^(##|###) /.exec(lines[0]!);
  if (title) {
    const tag = title[1] === '##' ? 'h2' : 'h3';
    return '<' + tag + '>' + inline(lines[0]!.slice(title[0].length)) + '</' + tag + '>' + renderBlock(lines.slice(1));
  }
  return '<p>' + lines.map(inline).join('<br>') + '</p>';
}

export const richText = (source: string) => source.replaceAll('\r\n', '\n').split(/\n{2,}/)
  .map((block) => renderBlock(block.split('\n').map((line) => line.trim()).filter(Boolean))).join('');
