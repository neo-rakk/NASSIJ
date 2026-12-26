// The only formatting of editors' text: paragraphs, "## " headings, "- " lists and https links. Everything
// else is shown as written, so no markup or script can be published.
import { esc } from '../view.ts';

const address = /(https:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/;
const inline = (value: string) => value.split(address).map((part, index) => index % 2
  ? `<a href="${esc(part)}" rel="noopener noreferrer"><bdi>${esc(part)}</bdi></a>` : esc(part)).join('');

export function richText(source: string) {
  return source.replaceAll('\r\n', '\n').split(/\n{2,}/).map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return '';
    if (lines.every((line) => line.startsWith('- '))) {
      return '<ul>' + lines.map((line) => '<li>' + inline(line.slice(2)) + '</li>').join('') + '</ul>';
    }
    const heading = lines[0]!.startsWith('## ') ? '<h2>' + inline(lines.shift()!.slice(3)) + '</h2>' : '';
    return heading + (lines.length ? '<p>' + lines.map(inline).join('<br>') + '</p>' : '');
  }).join('');
}
