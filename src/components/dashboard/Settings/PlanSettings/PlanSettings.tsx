import { useDateFormats } from '../../../../hooks/useAppearance';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  ChevronRight,
  CircleCheck,
  Columns3,
  CreditCard,
  Crown,
  Layers,
  LoaderCircle,
  Minus,
  ReceiptText,
  Star,
  Zap,
} from 'lucide-react';
import {
  getPlanCatalog,
  getYearlyDiscountPercent,
  type PlanCatalogEntry,
} from '../../../../constants/plans';
import { useAuth } from '../../../../hooks/useAuth';
import { useDashboardViewMotion } from '../../../../hooks/useDashboardViewMotion';
import { usePayments } from '../../../../hooks/usePayments';
import PageHeader from '../../../common/PageHeader/PageHeader';
import { Feedback } from '../../../common/Toast/Toast';
import { SectionHeading } from '../SettingsControls';
import { SettingsTabs } from '../SettingsTabs';
import { PlanUsage } from './PlanUsage';
import './PlanSettings.scss';

const tabs = [
  { id: 'overview', label: 'Twój plan', icon: Layers },
  { id: 'compare', label: 'Porównaj plany', icon: Columns3 },
];
const planIcons = { starter: Zap, pro: Star, enterprise: Crown };
const paymentStatuses = {
  confirmed: 'Opłacone',
  pending: 'Oczekuje',
  review: 'Wymaga weryfikacji',
  failed: 'Nieudane',
};

function PaymentHistory({
  history,
  plans,
}: {
  history: ReturnType<typeof usePayments>['history'];
  plans: PlanCatalogEntry[];
}) {
  const display = useDateFormats();
  return (
    <section className="settings-card plan-settings__billing">
      <SectionHeading icon={ReceiptText} title="Historia płatności" />
      {history.isLoading ? (
        <span role="status">Ładowanie płatności…</span>
      ) : history.isError ? (
        <div className="plan-settings__retry" role="alert">
          Nie udało się pobrać historii płatności.
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={() => void history.refetch()}
          >
            Spróbuj ponownie
          </button>
        </div>
      ) : history.data?.length ? (
        <table aria-label="Historia płatności">
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Plan</th>
              <th scope="col">Kwota</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {history.data.map(order => (
              <tr className="plan-settings__invoice" key={order.id}>
                <td>
                  {display.date(new Date(order.created_at))}
                </td>
                <td>
                  <strong>
                    {plans.find(p => p.id === order.plan)?.name ?? order.plan}
                  </strong>
                  {order.status === 'review' && (
                    <div className="plan-settings__review">
                      Zamówienie {order.id}
                      <a href={'mailto:support@partypass.pl?subject=PartyPass%20' + encodeURIComponent(order.id)}>Napisz do obsługi</a>
                    </div>
                  )}
                </td>
                <td>{order.amount} PLN</td>
                <td>
                  <span
                    className="plan-settings__badge"
                    data-status={order.status}
                  >
                    {paymentStatuses[order.status]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="plan-settings__empty">
          <CreditCard size={22} aria-hidden="true" />
          Brak płatności
        </div>
      )}
    </section>
  );
}

function PlanCard({
  plan,
  currentPlan,
  cycle,
  disabled,
  onBuy,
}: {
  plan: PlanCatalogEntry;
  currentPlan: PlanCatalogEntry;
  cycle: 'monthly' | 'yearly';
  disabled: boolean;
  onBuy: () => void;
}) {
  const isCurrent = plan.id === currentPlan.id;
  const canBuy = !isCurrent && currentPlan.id === 'starter';
  const period = cycle === 'yearly' ? 'rok' : 'miesiąc';

  return (
    <article
      className="settings-card plan-settings__plan-card"
      aria-label={plan.name}
      data-popular={plan.popular}
    >
      {plan.popular && (
        <span className="plan-settings__badge plan-settings__popular">
          Najpopularniejszy
        </span>
      )}
      <SectionHeading
        icon={planIcons[plan.id]}
        title={plan.name}
        description={plan.description}
      />
      <div className="plan-settings__price">
        {plan.pricing.monthly === 0 ? (
          'Darmowy'
        ) : (
          <>
            {plan.pricing[cycle]} PLN<small>/{period}</small>
            {cycle === 'yearly' && (
              <small>
                ok. {Math.round(plan.pricing.yearly / 12)} PLN/miesiąc
              </small>
            )}
          </>
        )}
      </div>
      <ul className="plan-settings__features">
        {plan.features.map(feature => (
          <li key={feature}>
            <Check size={16} aria-hidden="true" />
            {feature}
          </li>
        ))}
        {plan.limitations?.map(limitation => (
          <li key={limitation} className="plan-settings__limitation">
            <Minus size={16} aria-hidden="true" />
            {limitation}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={`pp-btn ${canBuy ? 'pp-btn--primary' : 'pp-btn--outline'}`}
        onClick={onBuy}
        disabled={!canBuy || disabled}
      >
        {isCurrent ? (
          <>
            <CircleCheck size={17} aria-hidden="true" /> Aktualny plan
          </>
        ) : canBuy ? (
          `Kup plan ${plan.name}`
        ) : (
          'Zmiana niedostępna'
        )}
      </button>
    </article>
  );
}

export default function PlanSettings() {
  const display = useDateFormats();
  const { t } = useTranslation();
  const { user } = useAuth();
  const { className } = useDashboardViewMotion({
    variant: 'shell',
    pageClass: 'settings plan-settings',
  });
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>('monthly');
  const payments = usePayments(user ?? undefined);
  const plans = getPlanCatalog(t);
  const currentPlan = plans.find(p => p.id === user?.planType) ?? plans[0];
  const CurrentIcon = planIcons[currentPlan.id];
  const needsReview = payments.history.data?.some(order => order.status === 'review');
  const requestedPlan = plans.find(p => p.id === user?.requestedPlan);

  return (
    <div className={className}>
      <PageHeader
        title="Plan i subskrypcja"
        subtitle="Zarządzaj swoim planem, płatnościami i limitami"
        icon={Crown}
      />
      <SettingsTabs id="plan" label="Sekcje planu" tabs={tabs}>
        {(index, selectTab) => (
          <div className="plan-settings__panel">
            {needsReview && (
              <Feedback type="warning">
                Płatność wymaga weryfikacji. Nie płać ponownie. Numer zamówienia i kontakt do obsługi znajdziesz w historii płatności.
              </Feedback>
            )}
            {!needsReview && currentPlan.id === 'starter' &&
              requestedPlan &&
              requestedPlan.id !== 'starter' && (
                <p className="plan-settings__notice">
                  Przy rejestracji wybrano plan{' '}
                  <strong>{requestedPlan.name}</strong>. Aktywujemy go po
                  potwierdzeniu płatności.
                </p>
              )}
            {index === 0 ? (
              <div className="plan-settings__overview">
                <section className="settings-card settings-summary plan-settings__current">
                  <div className="settings-summary__avatar">
                    <CurrentIcon size={32} aria-hidden="true" />
                  </div>
                  <h2 className="plan-settings__current-name">
                    Plan {currentPlan.name}
                  </h2>
                  <p className="plan-settings__status">
                    <span
                      className="plan-settings__badge"
                      data-status="confirmed"
                    >
                      Aktywny
                    </span>
                    {user?.paidUntil
                      ? `Opłacony do ${display.date(user.paidUntil)}`
                      : currentPlan.id === 'starter' && 'Darmowy'}
                  </p>
                  <button
                    className="settings-summary__action"
                    type="button"
                    onClick={() => selectTab(1)}
                  >
                    <Columns3 size={18} aria-hidden="true" />
                    Porównaj plany
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                </section>
                <PlanUsage userId={user?.id ?? ''} planType={currentPlan.id} />
                <PaymentHistory history={payments.history} plans={plans} />
              </div>
            ) : (
              <>
                <section className="settings-card plan-settings__cycle">
                  <SectionHeading
                    icon={CreditCard}
                    title="Okres rozliczeniowy"
                    description="Płacisz jednorazowo za miesiąc lub rok. Po tym okresie konto wraca do planu Starter."
                  />
                  <div
                    className="plan-settings__toggle"
                    role="group"
                    aria-label="Okres rozliczeniowy"
                  >
                    <button
                      type="button"
                      aria-pressed={cycle === 'monthly'}
                      onClick={() => setCycle('monthly')}
                      disabled={payments.isLoading}
                    >
                      Miesięcznie
                    </button>
                    <button
                      type="button"
                      aria-pressed={cycle === 'yearly'}
                      onClick={() => setCycle('yearly')}
                      disabled={payments.isLoading}
                    >
                      Rocznie
                      <span className="plan-settings__badge">
                        −{getYearlyDiscountPercent()}%
                      </span>
                    </button>
                  </div>
                </section>
                {!payments.isConfigured && (
                  <Feedback type="warning">
                    Zakup planów jest obecnie niedostępny.
                  </Feedback>
                )}
                {payments.error && (
                  <Feedback type="error" onClose={payments.resetState}>
                    Błąd płatności: {payments.error}
                  </Feedback>
                )}
                {payments.isLoading && (
                  <div className="plan-settings__notice" role="status">
                    <LoaderCircle
                      size={18}
                      className="settings-spinner"
                      aria-hidden="true"
                    />
                    Przetwarzanie płatności…
                  </div>
                )}
                <div className="plan-settings__plans-grid">
                  {plans.map(plan => (
                    <PlanCard
                      key={plan.id}
                      plan={plan}
                      currentPlan={currentPlan}
                      cycle={cycle}
                      disabled={payments.isLoading || !payments.isConfigured || !!needsReview}
                      onBuy={() =>
                        void payments.initiatePlanPayment(plan.id, cycle)
                      }
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </SettingsTabs>
    </div>
  );
}
