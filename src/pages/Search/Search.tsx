import { tr } from '../../i18n/tr';
// pages/Search/Search.tsx
import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Search as SearchIcon,
  Calendar,
  Users,
  AlertCircle,
  X,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import type { SearchResult } from '../../services/searchService';
import { useDashboardViewMotion } from '../../hooks/useDashboardViewMotion';
import DashboardViewSkeleton from '../../components/dashboard/DashboardViewSkeleton/DashboardViewSkeleton';
import DashboardViewBody from '../../components/dashboard/DashboardViewBody/DashboardViewBody';
import PageHeader from '../../components/common/PageHeader/PageHeader';
import './Search.scss';

const loadSearchService = () =>
  import('../../services/searchService').then(module => module.default);

const scopes = [
  { id: 'all', get label() { return tr('Wszystkie'); }, icon: SearchIcon },
  { id: 'event', get label() { return tr('Wydarzenia'); }, icon: Calendar },
  { id: 'contact', get label() { return tr('Kontakty'); }, icon: Users },
] as const;
type Scope = (typeof scopes)[number]['id'];
const MAX_QUERY_LENGTH = 200;

const Search: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const urlQuery = state?.searchOwner === user?.id && typeof state?.searchText === 'string'
    ? state.searchText : params.get('q') ?? '';
  const [query, setQuery] = useState(urlQuery);
  const scope: Scope =
    scopes.find(item => item.id === params.get('scope'))?.id ?? 'all';
  const limit = [10, 20, 50].find(n => String(n) === params.get('limit')) ?? 20;
  const [retry, setRetry] = useState(0);
  const updateParams = (value: string, type = scope, count = limit) => {
    const next = new URLSearchParams();

    if (type !== 'all') next.set('scope', type);
    if (count !== 20) next.set('limit', String(count));
    setParams(next, { replace: true, state: { searchText:value, searchOwner:user?.id } });
  };
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const requests = useRef<number[]>([]);
  const term = query.trim();
  const typing = useRef(false);
  const {
    isLoading,
    showLoader,
    showContent,
    className,
    startLoading,
    finishLoading,
  } = useDashboardViewMotion({
    variant: 'async',
    pageClass: 'search-page',
    initialLoading: !!urlQuery.trim(),
  });

  useEffect(() => {
    setQuery(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    setError('');
    if (!term || !user?.id || term.length > MAX_QUERY_LENGTH) {
      setSearched(false);
      setResults([]);
      if (term.length > MAX_QUERY_LENGTH)
        setError(tr('Wpisz maksymalnie 200 znaków.'));
      finishLoading();
      return;
    }
    const userId = user.id;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        const now = Date.now();
        requests.current = requests.current.filter(time => now - time < 60000);
        if (requests.current.length >= 100) {
          setError(tr('Zbyt wiele zapytań. Spróbuj ponownie za chwilę.'));
          finishLoading();
          return;
        }
        requests.current.push(now);
        startLoading();
        try {
          const service = await loadSearchService();
          if (cancelled) return;
          const matches = await service.search(userId, term, {
            types: scope === 'all' ? ['event', 'contact'] : [scope],
            limit,
          });
          if (!cancelled) {
            setResults(matches);
            setSearched(true);
          }
        } catch {
          if (!cancelled)
            setError(tr('Nie udało się pobrać wyników. Spróbuj ponownie.'));
        } finally {
          if (!cancelled) finishLoading();
        }
      },
      typing.current ? 300 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, scope, limit, user?.id, retry, startLoading, finishLoading]);

  const submit = (value: string) => {
    setEditing(false);
    setQuery(value);
    typing.current = false;
    updateParams(value);
    if (error && value === term) setRetry(n => n + 1);

  };

  const suggestions =
    editing && !isLoading && !error && term.length >= 2
      ? Array.from(new Set(results.map(item => item.title)))
          .filter(
            title =>
              title.toLowerCase().includes(term.toLowerCase()) && title !== term
          )
          .slice(0, 5)
      : [];

  // Handle result click
  const handleResultClick = (result: SearchResult) => {
    // For contacts, navigate with state to highlight in list
    if (result.type === 'contact' && result.metadata?.contactId) {
      navigate(result.url, {
        state: {
          highlightContactId: result.metadata.contactId,
        },
      });
    } else {
      navigate(result.url);
    }
  };

  return (
    <div className={className}>
      <PageHeader
        title={tr('Wyszukiwanie')}
        subtitle={tr('Znajdź wydarzenia i kontakty')}
        icon={SearchIcon}
        className="search-page__header"
      />
      <form
        className="search-page__toolbar"
        role="search"
        onSubmit={event => {
          event.preventDefault();
          submit(term);
        }}
      >
        <div
          className="search-page__field"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setEditing(false);
          }}
          onKeyDown={event => {
            if (event.key === 'Escape') setEditing(false);
          }}
        >
          <div className="pp-search">
            <SearchIcon
              size={18}
              className="pp-search__icon"
              aria-hidden="true"
            />
            <input
              ref={input}
              type="search"
              autoFocus
              className="pp-input"
              value={query}
              autoComplete="off"
              aria-label={tr('Pole wyszukiwania')}
              placeholder={tr('Wydarzenie lub kontakt')}
              maxLength={MAX_QUERY_LENGTH}
              onChange={event => {
                const value = event.target.value;
                setQuery(value);
                setEditing(true);
                typing.current = true;
                updateParams(value);
              }}
            />
            {query && (
              <button
                type="button"
                className="pp-search__clear pp-search__clear--visible"
                aria-label={tr('Wyczyść pole wyszukiwania')}
                onClick={() => {
                  submit('');
                  input.current?.focus();
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          {suggestions.length > 0 && (
            <div className="search-page__suggestions">
              {suggestions.map(title => (
                <button
                  key={title}
                  type="button"
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => submit(title)}
                >
                  <SearchIcon size={16} />
                  {title}
                </button>
              ))}
            </div>
          )}
        </div>
        <div
          className="search-page__scope"
          role="group"
          aria-label={tr('Typ wyników')}
        >
          {scopes.map(({ id, label, icon: Icon }) => (
            <button
              type="button"
              key={id}
              aria-pressed={scope === id}
              onClick={() => {
                typing.current = false;
                updateParams(query, id);
              }}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
        <label className="search-page__limit">
          {tr('Limit')}
          <select
            value={limit}
            onChange={event => {
              typing.current = false;
              updateParams(query, scope, Number(event.target.value));
            }}
          >
            {[10, 20, 50].map(n => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </form>
      <div aria-live="polite" aria-busy={isLoading}>
        <DashboardViewBody
          showLoader={showLoader}
          showContent={showContent}
          loader={<DashboardViewSkeleton variant="list" />}
        >
          {error ? (
            <div className="search-page__empty" role="alert">
              <AlertCircle size={32} />
              <p>{error}</p>
              <button
                type="button"
                className="pp-btn pp-btn--outline"
                onClick={() => setRetry(n => n + 1)}
              >
                {tr('Spróbuj ponownie')}
              </button>
            </div>
          ) : !term || !results.length ? (
            <div className="search-page__empty">
              <SearchIcon size={36} aria-hidden="true" />
              <h2>
                {term && searched ? tr('Brak wyników') : tr('Co chcesz znaleźć?')}
              </h2>
              <p>
                {term && searched
                  ? tr('Sprawdź pisownię lub zmień typ wyników.')
                  : tr('Wpisz nazwę wydarzenia, imię, nazwisko lub adres e-mail. Wyniki pojawią się podczas pisania.')}
              </p>
            </div>
          ) : (
            <section className="search-page__results">
              <h2>{tr('Wyniki wyszukiwania ({{length}})', { length: results.length })}</h2>
              {results.map(result => {
                const contact = result.type === 'contact';
                const Icon = contact ? Users : Calendar;
                return (
                  <button
                    key={result.type + result.id}
                    className="search-page__result"
                    onClick={() => handleResultClick(result)}
                  >
                    <span className="search-page__icon">
                      <Icon size={20} />
                    </span>
                    <span className="search-page__details">
                      <strong>{result.title}</strong>
                      {result.subtitle && <span>{result.subtitle}</span>}
                      {result.description && <span>{result.description}</span>}
                    </span>
                    <span className="search-page__badge">
                      {contact ? tr('Kontakt') : tr('Wydarzenie')}
                    </span>
                    <ChevronRight size={18} />
                  </button>
                );
              })}
            </section>
          )}
        </DashboardViewBody>
      </div>
    </div>
  );
};
export default Search;
