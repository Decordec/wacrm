import { describe, expect, it } from 'vitest';

import { matchConsentKeyword, normalizeKeyword, parseKeywordList } from './consent';

describe('normalizeKeyword', () => {
  it('uppercases, trims and drops surrounding punctuation', () => {
    expect(normalizeKeyword('  stop! ')).toBe('STOP');
    expect(normalizeKeyword('"Unsubscribe."')).toBe('UNSUBSCRIBE');
    expect(normalizeKeyword('stop   all')).toBe('STOP ALL');
  });
});

describe('parseKeywordList', () => {
  it('splits on commas and new lines, dedupes and drops blanks', () => {
    expect(parseKeywordList('stop, Stop,\nunsubscribe, ,')).toEqual(['STOP', 'UNSUBSCRIBE']);
  });
});

describe('matchConsentKeyword', () => {
  it('uses the default lists when a number has none', () => {
    expect(matchConsentKeyword('stop', null, null)).toEqual({ action: 'opt_out', keyword: 'STOP' });
    expect(matchConsentKeyword('Start', undefined, undefined)).toEqual({
      action: 'opt_in',
      keyword: 'START',
    });
  });

  it('only matches when the whole message is the keyword', () => {
    expect(matchConsentKeyword("please don't stop the delivery", null, null)).toBeNull();
    expect(matchConsentKeyword('', null, null)).toBeNull();
    expect(matchConsentKeyword(undefined, null, null)).toBeNull();
  });

  it('respects a number\'s own keywords', () => {
    expect(matchConsentKeyword('band karo', ['BAND KARO'], ['SHURU'])).toEqual({
      action: 'opt_out',
      keyword: 'BAND KARO',
    });
    expect(matchConsentKeyword('stop', ['BAND KARO'], ['SHURU'])).toBeNull();
  });

  it('prefers opt-out when a word is in both lists', () => {
    expect(matchConsentKeyword('stop', ['STOP'], ['STOP'])?.action).toBe('opt_out');
  });
});
