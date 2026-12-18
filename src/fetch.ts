/**
 * Reads pages from the GOV.UK Content API. Requests are spaced out, repeated
 * after passing errors and carry a user agent that names no person.
 */

export const USER_AGENT = 'what-it-said/0.1 (public record of GOV.UK wording)';

const CONTENT_API = 'https://www.gov.uk/api/content';
const SITE = 'https://www.gov.uk';

/** The fields of a Content API answer that the record uses. */
export interface ContentItem {
  base_path: string;
  title: string;
  description?: string | null;
  document_type: string;
  schema_name: string;
  public_updated_at?: string | null;
  /** When GOV.UK last sent the page out, for whatever reason. */
  updated_at?: string | null;
  withdrawn_notice?: { explanation?: string; withdrawn_at?: string } | null;
  redirects?: { path: string; destination: string }[];
  details: Record<string, unknown>;
}

export type PageResult =
  | { status: 'ok'; item: ContentItem }
  /** Still readable, with a notice that it is no longer current. */
  | { status: 'withdrawn'; item: ContentItem }
  | { status: 'redirected'; to: string }
  | { status: 'removed' }
  | { status: 'failed'; reason: string };

export interface ClientOptions {
  /** Shortest time between the starts of two requests. */
  spacingMs?: number;
  timeoutMs?: number;
  /** Waits before the second, third and later attempts. */
  retryDelaysMs?: number[];
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface TextResponse {
  status: number;
  url: string;
  text: string;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Server errors and 429 pass with time. Other answers are final. */
const isTemporary = (status: number): boolean => status === 429 || status >= 500;

function retryAfterMs(header: string | null): number {
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 120) * 1000 : 0;
}

/** A client that keeps its own pace, whatever the caller does. */
export class PoliteClient {
  private readonly spacingMs: number;
  private readonly timeoutMs: number;
  private readonly retryDelaysMs: number[];
  private readonly fetch: typeof globalThis.fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private nextStart = 0;

  constructor(options: ClientOptions = {}) {
    this.spacingMs = options.spacingMs ?? 350;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.retryDelaysMs = options.retryDelaysMs ?? [2_000, 8_000, 30_000];
    this.fetch = options.fetch ?? globalThis.fetch;
    this.sleep = options.sleep ?? pause;
    this.now = options.now ?? Date.now;
  }

  /**
   * The last answer, also when it is an error status. Throws when no answer
   * came at all. Without `retry`, one attempt has to do.
   */
  async get(url: string, retry = true): Promise<TextResponse> {
    for (let attempt = 0; ; attempt++) {
      await this.waitForTurn();
      let failure: unknown;
      const wait = retry ? this.retryDelaysMs[attempt] : undefined;
      try {
        const response = await this.fetch(url, {
          headers: { 'user-agent': USER_AGENT, accept: '*/*' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        const text = await response.text();
        // A server that asks for a pause gets it from every request that follows, whichever page it is for.
        if (isTemporary(response.status)) {
          this.nextStart = Math.max(this.nextStart, this.now() + retryAfterMs(response.headers.get('retry-after')));
        }
        if (!isTemporary(response.status) || wait === undefined) {
          return { status: response.status, url: response.url || url, text };
        }
      } catch (error) {
        failure = error;
      }
      if (wait === undefined) throw failure;
      await this.sleep(wait);
    }
  }

  private async waitForTurn(): Promise<void> {
    const now = this.now();
    const start = Math.max(now, this.nextStart);
    this.nextStart = start + this.spacingMs;
    if (start > now) await this.sleep(start - now);
  }
}

const reasonFor = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  if (error.name === 'TimeoutError') return 'timed out';
  const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
  return `${error.message}${cause}`;
};

/** Sorts an answer of the Content API into what happened to the page. */
export function classify(path: string, response: TextResponse): PageResult {
  if (response.status === 404 || response.status === 410) return { status: 'removed' };
  if (response.status !== 200) return { status: 'failed', reason: `HTTP ${response.status}` };

  let item: ContentItem;
  try {
    item = JSON.parse(response.text) as ContentItem;
  } catch {
    return { status: 'failed', reason: 'the answer is not JSON' };
  }
  if (item.document_type === 'redirect') {
    const rule = item.redirects?.find((redirect) => redirect.path === path) ?? item.redirects?.[0];
    return { status: 'redirected', to: rule?.destination ?? '' };
  }
  if (item.document_type === 'gone') return { status: 'removed' };
  // The API answers for the whole guide when it is asked for one of its parts.
  if (item.base_path !== path) return { status: 'redirected', to: item.base_path };
  if (item.withdrawn_notice?.withdrawn_at || item.withdrawn_notice?.explanation) return { status: 'withdrawn', item };
  return { status: 'ok', item };
}

export async function fetchPage(path: string, client: PoliteClient, retry = true): Promise<PageResult> {
  try {
    const result = classify(path, await client.get(CONTENT_API + path, retry));
    if (result.status !== 'ok' || result.item.document_type !== 'calendar') return result;

    // The API holds no dates for calendars. GOV.UK publishes them as a feed.
    const feed = await client.get(`${SITE}${path}.json`, retry);
    if (feed.status !== 200) return { status: 'failed', reason: `HTTP ${feed.status} for the calendar feed` };
    return { status: 'ok', item: { ...result.item, details: JSON.parse(feed.text) as Record<string, unknown> } };
  } catch (error) {
    return { status: 'failed', reason: reasonFor(error) };
  }
}
