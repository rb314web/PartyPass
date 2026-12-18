import React from 'react';
import { normalize } from './contactSearch';

export function ContactMatch({
  value,
  query,
}: {
  value: string;
  query: string;
}) {
  const text = normalize(value);
  const matches = Array.from(text, () => false);
  for (const word of normalize(query).split(/\s+/).filter(Boolean)) {
    let start = text.indexOf(word);
    while (start >= 0) {
      matches.fill(true, start, start + word.length);
      start = text.indexOf(word, start + word.length);
    }
  }
  if (/^[+\d ().-]+$/.test(query)) {
    const digits = query.replace(/\D/g, '');
    const positions = [...value.matchAll(/\d/g)].map(m => m.index!);
    const start = value.replace(/\D/g, '').indexOf(digits);
    if (start >= 0 && digits)
      matches.fill(
        true,
        positions[start],
        positions[start + digits.length - 1] + 1
      );
  }
  const result: React.ReactNode[] = [];
  for (let i = 0; i < value.length; ) {
    const start = i++;
    while (i < value.length && matches[i] === matches[start]) i++;
    const part = value.slice(start, i);
    result.push(matches[start] ? <mark key={start}>{part}</mark> : part);
  }
  return <>{result}</>;
}
