import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { changeAppLanguage } from './index';
import dictionary from './locales/panel.en.json';
import en from './locales/en.json';
import pl from './locales/pl.json';
import { tr, trCount, trMessage } from './tr';

const english = dictionary as Record<string, string>;
const variables = (text: string) =>
  [...new Set(text.match(/\{\{\w+\}\}/g) ?? [])].sort();

afterEach(() => changeAppLanguage('pl'));

it('has an English version of every panel text used in the code', () => {
  const missing: string[] = [];
  const collect = (node: ts.Node, file: string) => {
    if (ts.isStringLiteralLike(node)) {
      if (!(node.text in english)) missing.push(`${file}: ${node.text}`);
    } else if (ts.isConditionalExpression(node)) {
      collect(node.whenTrue, file);
      collect(node.whenFalse, file);
    } else if (ts.isArrayLiteralExpression(node))
      node.elements.forEach(item => collect(item, file));
  };
  for (const file of readdirSync('src', { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(file) || /\.test\./.test(file)) continue;
    const text = readFileSync(`src/${file}`, 'utf8');
    if (!/\btr(Count)?\(/.test(text)) continue;
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX
    );
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText();
        if (name === 'tr') collect(node.arguments[0], file);
        if (name === 'trCount') collect(node.arguments[1], file);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  expect(missing).toEqual([]);
});

it('keeps the same variables in both languages and no Polish letters', () => {
  for (const [key, value] of Object.entries(english)) {
    expect([key, variables(value)]).toEqual([key, variables(key)]);
    expect(value).not.toMatch(/[ąćęłńóśźż]/i);
  }
});

it('has the same sections in pl.json and en.json', () => {
  const keys = (value: object, prefix = ''): string[] =>
    Object.entries(value).flatMap(([key, item]) =>
      typeof item === 'object'
        ? keys(item, `${prefix}${key}.`)
        : prefix + key.replace(/_(one|few|many|other)$/, '')
    );
  expect([...new Set(keys(en))].sort()).toEqual([...new Set(keys(pl))].sort());
});

it('counts and fills values in both languages', async () => {
  const forms = [
    '{{count}} wydarzenie',
    '{{count}} wydarzenia',
    '{{count}} wydarzeń',
  ] as const;
  expect([1, 2, 5, 12, 22].map(n => trCount(n, forms))).toEqual([
    '1 wydarzenie',
    '2 wydarzenia',
    '5 wydarzeń',
    '12 wydarzeń',
    '22 wydarzenia',
  ]);
  await changeAppLanguage('en');
  expect([1, 2, 22].map(n => trCount(n, forms))).toEqual([
    '1 event',
    '2 events',
    '22 events',
  ]);
  expect(tr('Za {{days}} dni', { days: 3 })).toBe('In 3 days');
});

it('translates stored messages and server errors', async () => {
  const reply = 'Ala Kot: Odpowiedział „Może” (Bal)';
  expect(trMessage(reply)).toBe(reply);
  await changeAppLanguage('en');
  expect(trMessage(reply)).toBe('Ala Kot: replied “Maybe” (Bal)');
  expect(trMessage('Brak wolnych miejsc.')).toBe('No seats available.');
  expect(trMessage('Zaktualizowano wydarzenie "Bal"')).toBe(
    'Updated event "Bal"'
  );
  expect(trMessage('Dowolny tekst')).toBe('Dowolny tekst');
});
