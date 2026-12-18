/** Markup by tagged template. Everything put into a template is escaped, unless it is markup itself. */

export class Html {
  readonly markup: string;

  constructor(markup: string) {
    this.markup = markup;
  }

  toString(): string {
    return this.markup;
  }
}

type Part = Html | string | number | false | null | undefined | Part[];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escape = (text: string): string => text.replace(/[&<>"']/g, (sign) => ENTITIES[sign]!);

function render(part: Part): string {
  if (part === false || part === null || part === undefined) return '';
  if (part instanceof Html) return part.markup;
  if (Array.isArray(part)) return part.map(render).join('');
  return escape(String(part));
}

export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.map((text, index) => (index === 0 ? text : render(parts[index - 1]) + text)).join(''));
}

/** Puts a separator between pieces of markup. */
export const join = (parts: Part[], separator: Part): Html =>
  new Html(parts.filter((part) => part !== false && part !== null && part !== undefined).map(render).join(render(separator)));

export const nothing = new Html('');

/** A heading whose level depends on where it stands. */
export const heading = (level: number, content: Part): Html => html`<h${level}>${content}</h${level}>`;
