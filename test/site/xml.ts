/** A strict reader of XML for the tests: it refuses whatever is not well formed. */

export interface Element {
  name: string;
  attributes: Record<string, string>;
  children: Element[];
  text: string;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  if (/[<\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error(`Forbidden character in '${text.slice(0, 40)}'`);
  return text.replace(/&([^;\s]*;?)/g, (whole, name: string) => {
    const number = /^#(\d+);$/.exec(name);
    const found = number ? String.fromCodePoint(Number(number[1])) : name.endsWith(';') ? NAMED[name.slice(0, -1)] : undefined;
    if (found === undefined) throw new Error(`Unknown entity '${whole}'`);
    return found;
  });
}

export function readXml(source: string): Element {
  const root: Element = { name: '', attributes: {}, children: [], text: '' };
  const open = [root];
  let at = /^<\?xml version="1\.0" encoding="utf-8"\?>\n/.exec(source)?.[0].length ?? 0;
  if (at === 0) throw new Error('The declaration is missing');
  const tag = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[A-Za-z][\w:.-]*="[^"<]*")*)\s*(\/?)>/y;
  while (at < source.length) {
    const own = open.at(-1)!;
    const next = source.indexOf('<', at);
    own.text += decode(source.slice(at, next < 0 ? source.length : next));
    if (next < 0) break;
    tag.lastIndex = next;
    const match = tag.exec(source);
    if (!match) throw new Error(`No tag at '${source.slice(next, next + 40)}'`);
    const [whole, closing, name, attributes, empty] = match;
    if (closing) {
      if (own.name !== name || open.length === 1) throw new Error(`'${name}' is closed and '${own.name}' is open`);
      open.pop();
    } else {
      const child: Element = { name: name!, attributes: {}, children: [], text: '' };
      for (const [, key, value] of attributes!.matchAll(/([\w:.-]+)="([^"]*)"/g)) child.attributes[key!] = decode(value!);
      own.children.push(child);
      if (!empty) open.push(child);
    }
    at = next + whole.length;
  }
  if (open.length !== 1 || root.children.length !== 1 || root.text.trim() !== '') throw new Error('There must be one element at the top, and it must be closed');
  return root.children[0]!;
}
