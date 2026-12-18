/** Search over titles, topics, GOV.UK addresses, headings and everyday terms. Runs in the browser. */

/** Pages name their topic by its position in the list of topics. */
export interface SearchIndex {
  topics: [name: string, address: string][];
  pages: [title: string, address: string, topic: number, headings: string[]][];
  /** Terms that the titles do not use, with the positions of the pages that deal with them. */
  terms: [terms: string[], pages: number[]][];
}

export interface Result {
  title: string;
  address: string;
  /** The topic of a page, or 'Topic'. */
  note: string;
}

const plain = (text: string): string => text.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The path in an address such as 'https://www.gov.uk/pip/eligibility' or 'gov.uk/pip'. */
const pathIn = (query: string): string | undefined =>
  /(?:^|\/\/|\.)gov\.uk(\/[^\s?#]+)/i.exec(query)?.[1]?.replace(/\/$/, '').toLowerCase();

const PAGE_FOLDER = 'page';

/** One letter begins a word in nearly every heading. */
const LEAST_FOR_HEADINGS = 3;

/** A page that answers to the very term comes first, then titles, then whatever else fits. */
export function search({ topics, pages, terms }: SearchIndex, query: string): Result[] {
  const topicOf = (index: number): string => topics[index]![0];
  const path = pathIn(query);
  if (path !== undefined) {
    // Each part of a guide has an address of its own below that of the guide.
    const own = pages.filter(([, address]) => `${path}/`.startsWith(address.slice(PAGE_FOLDER.length)));
    const [closest] = own.sort((a, b) => b[1].length - a[1].length);
    return closest ? [{ title: closest[0], address: closest[1], note: topicOf(closest[2]) }] : [];
  }

  const asked = plain(query);
  const words = asked.split(' ').filter((word) => word !== '');
  if (words.length === 0) return [];
  // Each word of the query has to begin a word of the text.
  const fits = (text: string): boolean => words.every((word) => ` ${plain(text)}`.includes(` ${word}`));

  const results = new Map<number, Result>();
  const add = (index: number, heading?: string): void => {
    const [title, address, topic] = pages[index]!;
    if (!results.has(index)) results.set(index, { title, address, note: heading ? `${topicOf(topic)}, under ‘${heading}’` : topicOf(topic) });
  };
  const addWhere = (test: (page: SearchIndex['pages'][number]) => boolean): void => pages.forEach((page, index) => test(page) && add(index));
  const addTerms = (test: (term: string) => boolean): void => {
    for (const [names, own] of terms) if (names.some(test)) own.forEach((index) => add(index));
  };

  addTerms((term) => plain(term) === asked);
  addWhere(([title]) => fits(title));
  if (asked.length >= LEAST_FOR_HEADINGS) addTerms(fits);
  addWhere(([title, address, topic]) => fits(`${title} ${address} ${topicOf(topic)}`));
  if (asked.length >= LEAST_FOR_HEADINGS) {
    pages.forEach(([, , , headings], index) => {
      const heading = headings.find(fits);
      if (heading !== undefined) add(index, heading);
    });
  }
  return [...topics.filter(([name]) => fits(name)).map(([title, address]) => ({ title, address, note: 'Topic' })), ...results.values()];
}
