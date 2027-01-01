import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { tr } from '../../i18n/tr';
import { getIntlLocale } from '../../utils/locale';
import { useAuth } from '../../hooks/useAuth';
import LoadingSpinner from '../../components/common/LoadingSpinner/LoadingSpinner';
import Modal from '../../components/common/Modal/Modal';
import { Feedback } from '../../components/common/Toast/Toast';
import adminService, {
  type AdminPayment,
  type AdminPlan,
  type AdminUser,
} from '../../services/adminService';
import './Admin.scss';

const planNames: Record<string, string> = {
  starter: 'Starter',
  pro: 'Pro',
  enterprise: 'Enterprise',
};
const statuses = {
  get confirmed() { return tr('Opłacone'); },
  get pending() { return tr('Oczekuje'); },
  get review() { return tr('Wymaga weryfikacji'); },
  get failed() { return tr('Nieudane'); },
};
const day = (value: number | null) =>
  value ? new Date(value).toLocaleDateString(getIntlLocale()) : '—';

/** Wartość pola daty w strefie przeglądarki. */
function dateInput(value: Date) {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${two(value.getMonth() + 1)}-${two(value.getDate())}`;
}
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : tr('Wystąpił nieoczekiwany błąd.');

function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="admin__state">
      <Feedback type="error">{errorText(error)}</Feedback>
      <button type="button" className="pp-btn pp-btn--outline" onClick={retry}>
        {tr('Spróbuj ponownie')}
      </button>
    </div>
  );
}

function PlanDialog({ user, onClose, onSaved }: {
  user: AdminUser;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [plan, setPlan] = useState<AdminPlan>(user.plan);
  const [unlimited, setUnlimited] = useState(
    user.plan !== 'starter' && !user.paidUntil
  );
  const [until, setUntil] = useState(() => {
    const month = new Date();
    month.setDate(month.getDate() + 30);
    return dateInput(user.paidUntil ? new Date(user.paidUntil) : month);
  });
  const save = useMutation({
    mutationFn: () =>
      adminService.setPlan(
        user,
        plan,
        plan === 'starter' || unlimited
          ? null
          : new Date(until + 'T23:59:59').getTime()
      ),
    onSuccess: onSaved,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <Modal open onClose={onClose} title={tr('Zmień plan')} size="sm" closeDisabled={save.isPending}>
      <form className="admin__form" onSubmit={submit}>
        <p>{user.email || user.id}</p>
        <label>
          {tr('Plan')}
          <select value={plan} onChange={e => setPlan(e.target.value as AdminPlan)}>
            {Object.entries(planNames).map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        {plan !== 'starter' && (
          <>
            <label className="admin__check">
              <input
                type="checkbox"
                checked={unlimited}
                onChange={e => setUnlimited(e.target.checked)}
              />
              {tr('Bez daty końcowej')}
            </label>
            {!unlimited && (
              <label>
                {tr('Ważny do')}
                <input
                  type="date"
                  required
                  min={dateInput(new Date())}
                  value={until}
                  onChange={e => setUntil(e.target.value)}
                />
              </label>
            )}
          </>
        )}
        {save.isError && <Feedback type="error">{errorText(save.error)}</Feedback>}
        <div className="admin__actions">
          <button type="button" className="pp-btn pp-btn--outline" onClick={onClose} disabled={save.isPending}>
            {tr('Anuluj')}
          </button>
          <button type="submit" className="pp-btn pp-btn--primary" disabled={save.isPending}>
            {save.isPending ? tr('Zapisywanie…') : tr('Zapisz')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmDialog({ title, text, action, danger, run, onClose, onDone }: {
  title: string;
  text: string;
  action: string;
  danger?: boolean;
  run: () => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}) {
  const job = useMutation({ mutationFn: run, onSuccess: onDone });
  return (
    <Modal open onClose={onClose} title={title} size="sm" closeDisabled={job.isPending}>
      <div className="admin__form">
        <p>{text}</p>
        {job.isError && <Feedback type="error">{errorText(job.error)}</Feedback>}
        <div className="admin__actions">
          <button type="button" className="pp-btn pp-btn--outline" onClick={onClose} disabled={job.isPending}>
            {tr('Anuluj')}
          </button>
          <button
            type="button"
            className={`pp-btn ${danger ? 'pp-btn--danger' : 'pp-btn--primary'}`}
            onClick={() => job.mutate()}
            disabled={job.isPending}
          >
            {job.isPending ? tr('Zapisywanie…') : action}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Users({ adminId, onChanged }: { adminId: string; onChanged: () => void }) {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [planFor, setPlanFor] = useState<AdminUser | null>(null);
  const [blockFor, setBlockFor] = useState<AdminUser | null>(null);
  const list = useInfiniteQuery({
    queryKey: ['admin', adminId, 'users', search],
    queryFn: ({ pageParam }) => adminService.users(search, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: page => page.next,
  });
  const users = list.data?.pages.flatMap(page => page.users) ?? [];
  const done = () => {
    setPlanFor(null);
    setBlockFor(null);
    onChanged();
  };
  return (
    <section className="admin__card" aria-labelledby="admin-users">
      <div className="admin__card-head">
        <h2 id="admin-users">{tr('Użytkownicy')}</h2>
        <form
          role="search"
          onSubmit={event => {
            event.preventDefault();
            setSearch(draft.trim());
          }}
        >
          <input
            type="search"
            aria-label={tr('Początek adresu e-mail')}
            placeholder={tr('Początek adresu e-mail')}
            value={draft}
            onChange={e => {
              setDraft(e.target.value);
              if (!e.target.value) setSearch('');
            }}
          />
          <button type="submit" className="pp-btn pp-btn--outline">{tr('Szukaj')}</button>
        </form>
      </div>
      {list.isPending ? (
        <LoadingSpinner />
      ) : list.isError && !users.length ? (
        <LoadError error={list.error} retry={() => void list.refetch()} />
      ) : !users.length ? (
        <p className="admin__state">{tr('Brak użytkowników.')}</p>
      ) : (
        <div className="admin__scroll">
          <table aria-labelledby="admin-users">
            <thead>
              <tr>
                <th scope="col">{tr('Konto')}</th>
                <th scope="col">{tr('Plan')}</th>
                <th scope="col">{tr('Wydarzenia')}</th>
                <th scope="col">{tr('Rejestracja')}</th>
                <th scope="col">{tr('Ostatnie logowanie')}</th>
                <th scope="col">{tr('Akcje')}</th>
              </tr>
            </thead>
            <tbody>
              {users.map(user => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.email || user.id}</strong>
                    {user.name && <span>{user.name}</span>}
                    {user.isAdmin && <em>{tr('Administrator')}</em>}
                    {user.disabled && <em data-tone="bad">{tr('Zablokowane')}</em>}
                    {!user.verified && <em>{tr('E-mail niepotwierdzony')}</em>}
                  </td>
                  <td>
                    <strong>{planNames[user.plan] ?? user.plan}</strong>
                    {user.plan !== 'starter' && (
                      <span>
                        {user.paidUntil
                          ? tr('do {{date}}', { date: day(user.paidUntil) })
                          : tr('Bez daty końcowej')}
                      </span>
                    )}
                  </td>
                  <td>{user.events}</td>
                  <td>{day(user.createdAt)}</td>
                  <td>{day(user.lastSignIn)}</td>
                  <td>
                    <div className="admin__row-actions">
                      <button type="button" className="pp-btn pp-btn--outline pp-btn--sm" onClick={() => setPlanFor(user)}>
                        {tr('Zmień plan')}
                      </button>
                      {!user.isAdmin && (
                        <button type="button" className="pp-btn pp-btn--outline pp-btn--sm" onClick={() => setBlockFor(user)}>
                          {user.disabled ? tr('Odblokuj') : tr('Zablokuj')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.isError && users.length > 0 && (
        <Feedback type="error">{errorText(list.error)}</Feedback>
      )}
      {list.hasNextPage && (
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={() => void list.fetchNextPage()}
          disabled={list.isFetchingNextPage}
        >
          {list.isFetchingNextPage ? tr('Ładowanie…') : tr('Pokaż więcej')}
        </button>
      )}
      {planFor && (
        <PlanDialog user={planFor} onClose={() => setPlanFor(null)} onSaved={done} />
      )}
      {blockFor && (
        <ConfirmDialog
          title={blockFor.disabled ? tr('Odblokuj konto') : tr('Zablokuj konto')}
          text={
            blockFor.disabled
              ? tr('{{account}} znów będzie mieć dostęp do panelu.', { account: blockFor.email || blockFor.id })
              : tr('{{account}} nie zaloguje się ponownie. Otwarta sesja wygaśnie najpóźniej po godzinie. Wydarzenia i linki dla gości nadal będą działać.', { account: blockFor.email || blockFor.id })
          }
          action={blockFor.disabled ? tr('Odblokuj') : tr('Zablokuj')}
          danger={!blockFor.disabled}
          run={() => adminService.setDisabled(blockFor.id, !blockFor.disabled)}
          onClose={() => setBlockFor(null)}
          onDone={done}
        />
      )}
    </section>
  );
}

function Payments({ adminId, onChanged }: { adminId: string; onChanged: () => void }) {
  const [review, setReview] = useState(false);
  const [settle, setSettle] = useState<AdminPayment | null>(null);
  const list = useQuery({
    queryKey: ['admin', adminId, 'payments', review],
    queryFn: () => adminService.payments(review),
  });
  return (
    <section className="admin__card" aria-labelledby="admin-payments">
      <div className="admin__card-head">
        <h2 id="admin-payments">{tr('Ostatnie płatności')}</h2>
        <label className="admin__check">
          <input type="checkbox" checked={review} onChange={e => setReview(e.target.checked)} />
          {tr('Tylko do weryfikacji')}
        </label>
      </div>
      {list.isPending ? (
        <LoadingSpinner />
      ) : list.isError ? (
        <LoadError error={list.error} retry={() => void list.refetch()} />
      ) : !list.data.payments.length ? (
        <p className="admin__state">{tr('Brak płatności')}</p>
      ) : (
        <div className="admin__scroll">
          <table aria-labelledby="admin-payments">
            <thead>
              <tr>
                <th scope="col">{tr('Data')}</th>
                <th scope="col">{tr('Konto')}</th>
                <th scope="col">{tr('Plan')}</th>
                <th scope="col">{tr('Kwota')}</th>
                <th scope="col">{tr('Status')}</th>
                <th scope="col">{tr('Zamówienie')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.payments.map(item => (
                <tr key={item.id}>
                  <td>{day(item.createdAt)}</td>
                  <td>{item.email || item.userId || tr('Konto usunięte')}</td>
                  <td>
                    {planNames[item.plan] ?? item.plan}
                    <span>{item.cycle === 'yearly' ? tr('rok') : tr('miesiąc')}</span>
                  </td>
                  <td>{tr('{{amount}} PLN', { amount: item.amount })}</td>
                  <td>
                    {statuses[item.status] ?? item.status}
                    {item.status === 'review' && (
                      <button type="button" className="pp-btn pp-btn--outline pp-btn--sm" onClick={() => setSettle(item)}>
                        {tr('Oznacz jako rozliczone')}
                      </button>
                    )}
                  </td>
                  <td>
                    <code>{item.id}</code>
                    {item.remoteId && <span>Autopay: {item.remoteId}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {settle && (
        <ConfirmDialog
          title={tr('Oznacz jako rozliczone')}
          text={tr('Najpierw ustaw właściwy plan użytkownika albo zwróć wpłatę w Autopay. To oznaczenie nie zmienia planu i nie zwraca pieniędzy.')}
          action={tr('Oznacz jako rozliczone')}
          run={() => adminService.resolvePayment(settle.id)}
          onClose={() => setSettle(null)}
          onDone={() => {
            setSettle(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

export default function Admin() {
  useTranslation();
  const { user, logout } = useAuth();
  const client = useQueryClient();
  const adminId = user?.id ?? '';
  const overview = useQuery({
    queryKey: ['admin', adminId, 'overview'],
    queryFn: adminService.overview,
    enabled: !!adminId,
    retry: false,
  });
  const refresh = () =>
    void client.invalidateQueries({ queryKey: ['admin', adminId] });
  const denied =
    (overview.error as { code?: string } | null)?.code ===
    'functions/permission-denied';
  const stats = overview.data && [
    [tr('Użytkownicy'), overview.data.total],
    [tr('Nowi w ostatnich 7 dniach'), overview.data.recent],
    [tr('Plan Pro'), overview.data.pro],
    [tr('Plan Enterprise'), overview.data.enterprise],
    [tr('Wszystkie wydarzenia'), overview.data.events],
    [tr('Aktywne wydarzenia'), overview.data.active],
    [tr('Płatności do weryfikacji'), overview.data.review],
  ] as const;

  return (
    <main className="admin">
      <header className="admin__header">
        <div>
          <h1>{tr('Panel administratora')}</h1>
          <p>{user?.email}</p>
        </div>
        <div className="admin__row-actions">
          {overview.data && (
            <button type="button" className="pp-btn pp-btn--outline" onClick={refresh}>
              {tr('Odśwież')}
            </button>
          )}
          <Link className="pp-btn pp-btn--outline" to="/dashboard">{tr('Panel organizatora')}</Link>
          <button type="button" className="pp-btn pp-btn--outline" onClick={logout}>{tr('Wyloguj się')}</button>
        </div>
      </header>
      {stats ? (
        <>
          <dl className="admin__stats">
            {stats.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <Users adminId={adminId} onChanged={refresh} />
          <Payments adminId={adminId} onChanged={refresh} />
        </>
      ) : denied ? (
        <div className="admin__card">
          <h2>{tr('Brak dostępu')}</h2>
          <p>{tr('To konto nie ma uprawnień administratora albo jego adres e-mail nie jest jeszcze potwierdzony.')}</p>
        </div>
      ) : overview.isError ? (
        <LoadError error={overview.error} retry={() => void overview.refetch()} />
      ) : (
        <LoadingSpinner />
      )}
    </main>
  );
}
