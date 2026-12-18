import type { Comparison, CompareOptions, DocumentInput, Fact, LangCode, Segment } from './types.ts';

export type * from './types.ts';

export interface LexiconSupport {
  lang: LangCode;
  numberWords: boolean;
  months: boolean;
  negation: boolean;
  obligation: boolean;
}

export declare function compare(original: DocumentInput, other: DocumentInput, options: CompareOptions): Comparison;
export declare function segment(input: DocumentInput): Segment[];
export declare function extractFacts(text: string, lang: LangCode): Fact[];
export declare function guessLanguage(text: string): LangCode | undefined;
export declare function textDirection(lang: LangCode): 'ltr' | 'rtl';
export declare function lexiconLanguages(): LexiconSupport[];
export declare const ENGINE_VERSION: string;
