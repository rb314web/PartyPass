import i18n from './index';

type Values = Record<string, unknown>;

const fill = (text: string, values?: Values) =>
  values
    ? text.replace(/\{\{(\w+)\}\}/g, (match, key) =>
        key in values
          ? values[key] == null || values[key] === false
            ? ''
            : String(values[key])
          : match
      )
    : text;

const dictionary = (): Record<string, string> | undefined =>
  i18n.language === 'en' ? i18n.getResourceBundle('en', 'panel') : undefined;

/**
 * Teksty panelu organizatora. Kluczem jest polski tekst, a angielski leży
 * w locales/panel.en.json. Brak tłumaczenia pokazuje tekst polski.
 */
export const tr = (text: string, values?: Values): string =>
  fill(dictionary()?.[text] ?? text, values);

/** Odmiana przez liczby: [jeden, kilka, wiele], np. 1 gość, 2 gości, 5 gości. */
export const trCount = (
  count: number,
  forms: readonly [one: string, few: string, many: string],
  values?: Values
): string => {
  const rule = new Intl.PluralRules('pl').select(count);
  const form = rule === 'one' ? forms[0] : rule === 'few' ? forms[1] : forms[2];
  // W angielskim liczba pojedyncza to wyłącznie 1, tak samo jak forma „one” w polskim.
  return tr(form, { count, ...values });
};

const templates = new WeakMap<object, [RegExp, string[], string][]>();

/**
 * Tłumaczy gotowy polski komunikat: zapisany w bazie (aktywności, powiadomienia)
 * albo zwrócony przez serwer. Rozpoznaje też teksty z wstawionymi wartościami.
 */
export const trMessage = (text: string): string => {
  const entries = dictionary();
  if (!entries || !text) return text;
  if (entries[text]) return entries[text];
  let list = templates.get(entries);
  if (!list) {
    list = Object.entries(entries)
      .filter(([key]) => key.includes('{{') && /\p{L}{3}/u.test(key.replace(/\{\{\w+\}\}/g, '')))
      .sort(([a], [b]) => b.length - a.length)
      .map(([key, value]) => {
        const names: string[] = [];
        const source = key
          .split(/(\{\{\w+\}\})/)
          .map(part => {
            const name = /^\{\{(\w+)\}\}$/.exec(part)?.[1];
            if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            names.push(name);
            return '(.+?)';
          })
          .join('');
        return [new RegExp(`^${source}$`, 's'), names, value];
      });
    templates.set(entries, list);
  }
  for (const [pattern, names, value] of list) {
    const match = pattern.exec(text);
    if (match)
      return fill(
        value,
        Object.fromEntries(
          names.map((name, i) => [name, entries[match[i + 1]] ?? match[i + 1]])
        )
      );
  }
  return text;
};
