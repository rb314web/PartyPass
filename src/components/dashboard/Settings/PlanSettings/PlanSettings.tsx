import { tr } from '../../../../i18n/tr';
import { useDateFormats } from '../../../../hooks/useAppearance';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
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
  { id: 'overview', get label() { return tr('Twój plan'); }, icon: Layers },
  { id: 'compare', get label() { return tr('Porównaj plany'); }, icon: Columns3 },
];
const planIcons = { starter: Zap, pro: Star, enterprise: Crown };
const paymentStatuses = {
  get confirmed() { return tr('Opłacone'); },
  get pending() { return tr('Oczekuje'); },
  get review() { return tr('Wymaga weryfikacji'); },
  get failed() { return tr('Nieudane'); },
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
      <SectionHeading icon={ReceiptText} title={tr('Historia płatności')} />
      {history.isLoading ? (
        <span role="status">{tr('Ładowanie płatności…')}</span>
      ) : history.isError ? (
        <div className="plan-settings__retry" role="alert">
          {tr('Nie udało się pobrać historii płatności.')}
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={() => void history.refetch()}
          >
            {tr('Spróbuj ponownie')}
          </button>
        </div>
      ) : history.data?.length ? (
        <table aria-label={tr('Historia płatności')}>
          <thead>
            <tr>
              <th scope="col">{tr('Data')}</th>
              <th scope="col">{tr('Plan')}</th>
              <th scope="col">{tr('Kwota')}</th>
              <th scope="col">{tr('Status')}</th>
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
                      {tr('Zamówienie {{id}}', { id: order.id })}
                      <a href={'mailto:support@partypass.pl?subject=PartyPass%20' + encodeURIComponent(order.id)}>{tr('Napisz do obsługi')}</a>
                    </div>
                  )}
                </td>
                <td>{tr('{{amount}} PLN', { amount: order.amount })}</td>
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
          {tr('Brak płatności')}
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
  contact,
  onBuy,
}: {
  plan: PlanCatalogEntry;
  currentPlan: PlanCatalogEntry;
  cycle: 'monthly' | 'yearly';
  disabled: boolean;
  /** Bez płatności online plan uzgadniamy przez formularz. */
  contact: boolean;
  onBuy: () => void;
}) {
  const isCurrent = plan.id === currentPlan.id;
  const canBuy = !isCurrent && currentPlan.id === 'starter';
  const period = cycle === 'yearly' ? tr('rok') : tr('miesiąc');

  return (
    <article
      className="settings-card plan-settings__plan-card"
      aria-label={plan.name}
      data-popular={plan.popular}
    >
      {plan.popular && (
        <span className="plan-settings__badge plan-settings__popular">
          {tr('Najpopularniejszy')}
        </span>
      )}
      <SectionHeading
        icon={planIcons[plan.id]}
        title={plan.name}
        description={plan.description}
      />
      <div className="plan-settings__price">
        {plan.pricing.monthly === 0 ? (
          tr('Darmowy')
        ) : (
          <>
            {tr('{{value}} PLN', { value: plan.pricing[cycle] })}<small>/{period}</small>
            {cycle === 'yearly' && (
              <small>
                {tr('ok. {{value}} PLN/miesiąc', { value: Math.round(plan.pricing.yearly / 12) })}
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
      {canBuy && contact ? (
        <Link className="pp-btn pp-btn--primary" to="/dashboard/contact-us">
          {tr('Napisz do nas')}
        </Link>
      ) : (
        <button
          type="button"
          className={`pp-btn ${canBuy ? 'pp-btn--primary' : 'pp-btn--outline'}`}
          onClick={onBuy}
          disabled={!canBuy || disabled}
        >
          {isCurrent ? (
            <>
              <CircleCheck size={17} aria-hidden="true" /> {tr('Aktualny plan')}
            </>
          ) : canBuy ? (
            tr('Kup plan {{name}}', { name: plan.name })
          ) : (
            tr('Zmiana niedostępna')
          )}
        </button>
      )}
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
        title={tr('Plan i subskrypcja')}
        subtitle={tr('Zarządzaj swoim planem, płatnościami i limitami')}
        icon={Crown}
      />
      <SettingsTabs id="plan" label={tr('Sekcje planu')} tabs={tabs}>
        {(index, selectTab) => (
          <div className="plan-settings__panel">
            {needsReview && (
              <Feedback type="warning">
                {tr('Płatność wymaga weryfikacji. Nie płać ponownie. Numer zamówienia i kontakt do obsługi znajdziesz w historii płatności.')}
              </Feedback>
            )}
            {!needsReview && currentPlan.id === 'starter' &&
              requestedPlan &&
              requestedPlan.id !== 'starter' && (
                <p className="plan-settings__notice">
                  {tr('Przy rejestracji wybrano plan')}{' '}
                  <strong>{requestedPlan.name}</strong>{payments.isConfigured ? tr('. Aktywujemy go po potwierdzeniu płatności.') : tr('. Napisz do nas, aby go włączyć.')}
                </p>
              )}
            {index === 0 ? (
              <div className="plan-settings__overview">
                <section className="settings-card settings-summary plan-settings__current">
                  <div className="settings-summary__avatar">
                    <CurrentIcon size={32} aria-hidden="true" />
                  </div>
                  <h2 className="plan-settings__current-name">
                    {tr('Plan {{name}}', { name: currentPlan.name })}
                  </h2>
                  <p className="plan-settings__status">
                    <span
                      className="plan-settings__badge"
                      data-status="confirmed"
                    >
                      {tr('Aktywny')}
                    </span>
                    {user?.paidUntil
                      ? tr('Opłacony do {{display}}', { display: display.date(user.paidUntil) })
                      : currentPlan.id === 'starter' && tr('Darmowy')}
                  </p>
                  <button
                    className="settings-summary__action"
                    type="button"
                    onClick={() => selectTab(1)}
                  >
                    <Columns3 size={18} aria-hidden="true" />
                    {tr('Porównaj plany')}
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
                    title={tr('Okres rozliczeniowy')}
                    description={tr('Płacisz jednorazowo za miesiąc lub rok. Po tym okresie konto wraca do planu Starter.')}
                  />
                  <div
                    className="plan-settings__toggle"
                    role="group"
                    aria-label={tr('Okres rozliczeniowy')}
                  >
                    <button
                      type="button"
                      aria-pressed={cycle === 'monthly'}
                      onClick={() => setCycle('monthly')}
                      disabled={payments.isLoading}
                    >
                      {tr('Miesięcznie')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={cycle === 'yearly'}
                      onClick={() => setCycle('yearly')}
                      disabled={payments.isLoading}
                    >
                      {tr('Rocznie')}
                      <span className="plan-settings__badge">
                        −{getYearlyDiscountPercent()}%
                      </span>
                    </button>
                  </div>
                </section>
                {!payments.isConfigured && (
                  <Feedback type="warning">
                    {tr('Zakup online nie jest jeszcze dostępny. Napisz do nas, a ustalimy szczegóły planu.')}
                  </Feedback>
                )}
                {payments.error && (
                  <Feedback type="error" onClose={payments.resetState}>
                    {tr('Błąd płatności: {{error}}', { error: payments.error })}
                  </Feedback>
                )}
                {payments.isLoading && (
                  <div className="plan-settings__notice" role="status">
                    <LoaderCircle
                      size={18}
                      className="settings-spinner"
                      aria-hidden="true"
                    />
                    {tr('Przetwarzanie płatności…')}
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
                      contact={!payments.isConfigured && !needsReview}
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
