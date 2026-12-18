import { readFileSync } from 'node:fs';
import type { ContentItem } from '../src/fetch.ts';

export const fixture = (name: string): string => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');

export const item = (name: string): ContentItem => JSON.parse(fixture(`${name}.json`)) as ContentItem;
