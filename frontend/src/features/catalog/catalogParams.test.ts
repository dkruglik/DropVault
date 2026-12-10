import { MAX_SEARCH_LENGTH } from '@dropvault/shared';
import { describe, expect, it } from 'vitest';
import { parseFilters, toApiSearch, toSearchParams } from './catalogParams';

const base = parseFilters(new URLSearchParams());

describe('catalog search text', () => {
  it('keeps what the player typed in the URL, including a trailing space between words', () => {
    const params = toSearchParams({ ...base, q: 'iron ' });
    expect(params.get('q')).toBe('iron ');
    expect(parseFilters(params).q).toBe('iron ');
  });

  it('leaves a blank search out of the URL', () => {
    expect(toSearchParams({ ...base, q: '   ' }).has('q')).toBe(false);
  });

  it('sends the trimmed search to the API, and the same string as the URL when there is nothing to trim', () => {
    expect(new URLSearchParams(toApiSearch({ ...base, q: '  iron man ' })).get('q')).toBe('iron man');
    expect(new URLSearchParams(toApiSearch({ ...base, q: '   ' })).has('q')).toBe(false);
    const plain = { ...base, q: 'iron man', category: 'skin' as const };
    expect(toApiSearch(plain)).toBe(toSearchParams(plain).toString());
  });

  it('turns control characters (a pasted tab, a ?q=%07 link) into spaces and cuts q to the length the API accepts', () => {
    expect(parseFilters(new URLSearchParams('q=gold%09pack')).q).toBe('gold pack');
    expect(new URLSearchParams(toApiSearch(parseFilters(new URLSearchParams('q=%07gold')))).get('q')).toBe('gold');
    expect(parseFilters(new URLSearchParams({ q: 'x'.repeat(MAX_SEARCH_LENGTH + 5) })).q).toHaveLength(MAX_SEARCH_LENGTH);
  });
});
