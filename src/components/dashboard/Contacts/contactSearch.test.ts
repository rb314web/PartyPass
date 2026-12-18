import { describe, expect, it } from 'vitest';
import { createContactMatcher } from './contactSearch';

describe('contact search', () => {
  const contact = {
    firstName: 'Łukasz',
    lastName: 'Żółć',
    email: 'test@example.org',
    phone: '+48 501-123-456',
    tags: ['Rodzina'],
    notes: 'Ciocia',
    dietaryRestrictions: 'Bezglutenowa',
  };

  it.each([
    'Łukasz Żółć',
    'rodzina',
    'ciocia',
    'bezglutenowa',
    '  ZOLC   luk ',
    'TEST@EXAMPLE',
    '501123456',
    '+48 (501) 123 456',
  ])('matches %s', query => {
    expect(createContactMatcher(query)(contact)).toBe(true);
  });

  it.each(['Łukasz Nowak', '999', '---'])('rejects %s', query => {
    expect(createContactMatcher(query)(contact)).toBe(false);
  });
});
