// components/dashboard/Settings/PlanSettings/PlanSettings.tsx
import React, { useState, useMemo } from 'react';
import {
  Check,
  Crown,
  Zap,
  Star,
  CreditCard,
  AlertCircle,
  Loader,
  X,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { usePayments } from '../../../../hooks/usePayments';
import {
  EventService,
  summarizeEvents,
} from '../../../../services/firebase/eventService';
import {
  getPlanLimits,
  PlanType,
} from '../../../../services/firebase/planLimitsService';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../../config/queryClient';
import { getPlanCatalog, getYearlyDiscountPercent } from '../../../../constants/plans';
import './PlanSettings.scss';
import { useDashboardViewMotion } from '../../../../hooks/useDashboardViewMotion';
import PageHeader from '../../../common/PageHeader/PageHeader';
import { useTranslation } from 'react-i18next';

const PLAN_ICONS = { starter: Zap, pro: Star, enterprise: Crown } as const;

const PlanSettings: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { className: viewClassName } = useDashboardViewMotion({
    variant: 'shell',
    pageClass: 'plan-settings',
  });
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>(
    'monthly'
  );
  const usage = useQuery({
    queryKey: queryKeys.dashboardEvents(user?.id ?? ''),
    enabled: !!user?.id,
    queryFn: () => EventService.getDashboardEvents(user!.id),
    select: summarizeEvents,
  });
  const usageStats = usage.data;
  const {
    isLoading: paymentLoading,
    error: paymentError,
    history,
    initiatePlanPayment,

    isConfigured,
    resetState,
  } = usePayments(user || undefined);

  const planType = (user?.planType as PlanType) || 'starter';
  const planLimits = getPlanLimits(planType);

  const plans = useMemo(() => {
    const catalog = getPlanCatalog(t);
    return catalog.map(entry => ({
      id: entry.id,
      name: entry.name,
      icon: PLAN_ICONS[entry.id],
      price: entry.pricing,
      description: entry.description,
      popular: entry.popular,
      features: entry.features,
      limitations: entry.limitations,
    }));
  }, [t]);

  const currentPlan = plans.find(p => p.id === user?.planType) ?? plans[0];
  const yearlyDiscount = getYearlyDiscountPercent();

  const getPrice = (plan: (typeof plans)[0]) => {
    if (plan.price.monthly === 0) return 'Darmowy';
    const price =
      billingCycle === 'yearly' ? plan.price.yearly : plan.price.monthly;
    const period = billingCycle === 'yearly' ? 'rok' : 'miesiąc';
    return `${price} PLN/${period}`;
  };

  const getYearlyEquivalent = (plan: (typeof plans)[0]) => {
    if (plan.price.monthly === 0 || billingCycle === 'monthly') return null;
    return `~${Math.round(plan.price.yearly / 12)} PLN/miesiąc`;
  };

  const eventsLimit =
    planLimits.events === Infinity ? '∞' : String(planLimits.events);
  const guestsLimit =
    planLimits.guests === Infinity ? '∞' : String(planLimits.guests);
  const eventsUsed = usageStats?.totalEvents ?? 0;
  const guestsUsed = usageStats?.totalGuests ?? 0;
  const eventsPercent =
    planLimits.events === Infinity
      ? 0
      : Math.min(Math.round((eventsUsed / planLimits.events) * 100), 100);
  const guestsPercent =
    planLimits.guests === Infinity
      ? 0
      : Math.min(Math.round((guestsUsed / planLimits.guests) * 100), 100);

  const getBarMod = (pct: number) =>
    pct >= 90 ? 'danger' : pct >= 70 ? 'warning' : '';

  const getStatusLabel = (status: string) => {
    if (status === 'confirmed') return 'Opłacone';
    if (status === 'pending') return 'Oczekuje';
    if (status === 'failed') return 'Nieudane';
    return 'Oczekuje';
  };

  return (
    <div className={viewClassName}>
      <PageHeader
        title="Plan i subskrypcja"
        subtitle="Zarządzaj swoim planem, płatnościami i limitami"
        icon={Crown}
        className="plan-settings__page-header"
      />

      {/* ── Alerts ── */}
      {paymentError && (
        <div className="plan-settings__alert plan-settings__alert--error">
          <AlertCircle size={18} />
          <span>Błąd płatności: {paymentError}</span>
          <button className="plan-settings__alert-close" onClick={resetState}>
            <X size={16} />
          </button>
        </div>
      )}
      {!isConfigured && (
        <div className="plan-settings__alert plan-settings__alert--warning">
          <AlertCircle size={18} />
          <span>Zakup planów jest obecnie niedostępny.</span>
        </div>
      )}
      {paymentLoading && (
        <div className="plan-settings__loading-bar">
          <Loader size={18} className="plan-settings__spinner" />
          <span>Przetwarzanie płatności...</span>
        </div>
      )}

      {planType === 'starter' &&
        user?.requestedPlan &&
        user.requestedPlan !== 'starter' && (
          <p>
            Plan wybrany przy rejestracji —{' '}
            {plans.find(plan => plan.id === user.requestedPlan)?.name}.
            Aktywacja nastąpi po potwierdzeniu płatności.
          </p>
        )}
      {/* ── Current Plan ── */}
      <div className="plan-settings__current">
        <div className="plan-settings__current-top">
          <div className="plan-settings__current-info">
            <span className="plan-settings__current-label">
              Twój aktualny plan
            </span>
            <div className="plan-settings__current-name">
              {currentPlan.icon && <currentPlan.icon size={20} />}
              <span>{currentPlan.name}</span>
              <span className="plan-settings__status-badge">Aktywny</span>
            </div>
          </div>
          <div className="plan-settings__current-price-block">
            {user?.paidUntil ? (
              <span>
                Opłacony do {user.paidUntil.toLocaleDateString('pl-PL')}
              </span>
            ) : (
              <span className="plan-settings__price-main">
                {currentPlan.price.monthly === 0 ? 'Darmowy' : currentPlan.name}
              </span>
            )}
          </div>
        </div>

        <div className="plan-settings__usage-section">
          <h3 className="plan-settings__usage-title">Wykorzystanie zasobów</h3>
          {usage.isError ? (
            <div role="alert">
              Nie udało się pobrać wykorzystania planu.{' '}
              <button className="pp-btn pp-btn--outline" onClick={() => void usage.refetch()}>
                Spróbuj ponownie
              </button>
            </div>
          ) : usage.isPending ? (
            <div className="plan-settings__loading">
              <Loader size={16} className="plan-settings__spinner" />
              <span>Ładowanie statystyk...</span>
            </div>
          ) : (
            <div className="plan-settings__usage-grid">
              <div className="plan-settings__usage-item">
                <div className="plan-settings__usage-item-header">
                  <span className="plan-settings__usage-item-label">
                    Wydarzenia
                  </span>
                  <span className="plan-settings__usage-item-count">
                    {eventsUsed} / {eventsLimit}
                  </span>
                </div>
                <div className="plan-settings__usage-bar">
                  <div
                    className={`plan-settings__usage-bar-fill ${getBarMod(eventsPercent) ? `plan-settings__usage-bar-fill--${getBarMod(eventsPercent)}` : ''}`}
                    style={{ width: `${eventsPercent}%` }}
                  />
                </div>
              </div>
              <div className="plan-settings__usage-item">
                <div className="plan-settings__usage-item-header">
                  <span className="plan-settings__usage-item-label">
                    Miejsca we wszystkich wydarzeniach
                  </span>
                  <span className="plan-settings__usage-item-count">
                    {guestsUsed} / {guestsLimit}
                  </span>
                </div>
                <div className="plan-settings__usage-bar">
                  <div
                    className={`plan-settings__usage-bar-fill ${getBarMod(guestsPercent) ? `plan-settings__usage-bar-fill--${getBarMod(guestsPercent)}` : ''}`}
                    style={{ width: `${guestsPercent}%` }}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Plan Comparison ── */}
      <div className="plan-settings__plans">
        <p>
          Płatność jednorazowa za miesiąc lub rok. Po zakończeniu opłaconego
          okresu konto wraca do planu Starter.
        </p>
        <div className="plan-settings__plans-header">
          <h2>Porównaj plany</h2>
          <div className="plan-settings__billing-toggle">
            <button
              className={`plan-settings__billing-option ${billingCycle === 'monthly' ? 'plan-settings__billing-option--active' : ''}`}
              onClick={() => setBillingCycle('monthly')}
            >
              Miesięcznie
            </button>
            <button
              className={`plan-settings__billing-option ${billingCycle === 'yearly' ? 'plan-settings__billing-option--active' : ''}`}
              onClick={() => setBillingCycle('yearly')}
            >
              Rocznie
              <span className="plan-settings__discount">
                -{yearlyDiscount}%
              </span>
            </button>
          </div>
        </div>

        <div className="plan-settings__plans-grid">
          {plans.map(plan => {
            const isCurrent = plan.id === user?.planType;
            const isUpgrade = plan.price.monthly > currentPlan.price.monthly;
            return (
              <div
                key={plan.id}
                className={`plan-settings__plan-card ${plan.popular ? 'plan-settings__plan-card--popular' : ''} ${isCurrent ? 'plan-settings__plan-card--current' : ''}`}
              >
                {plan.popular && (
                  <div className="plan-settings__popular-badge">
                    <Star size={13} />
                    Najpopularniejszy
                  </div>
                )}

                <div className="plan-settings__plan-header">
                  <div className="plan-settings__plan-icon">
                    <plan.icon size={22} />
                  </div>
                  <h3>{plan.name}</h3>
                  <p>{plan.description}</p>
                </div>

                <div className="plan-settings__plan-price">
                  <span className="plan-settings__price-main">
                    {getPrice(plan)}
                  </span>
                  {getYearlyEquivalent(plan) && (
                    <span className="plan-settings__price-equivalent">
                      {getYearlyEquivalent(plan)}
                    </span>
                  )}
                </div>

                <ul className="plan-settings__features">
                  {plan.features.map((feature, i) => (
                    <li key={i}>
                      <Check size={15} />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                {'limitations' in plan && plan.limitations && (
                  <ul className="plan-settings__limitations">
                    {plan.limitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                )}

                <button
                  className={`plan-settings__plan-btn ${isCurrent ? 'plan-settings__plan-btn--current' : isUpgrade ? 'plan-settings__plan-btn--upgrade' : 'plan-settings__plan-btn--downgrade'}`}
                  onClick={() => initiatePlanPayment(plan.id, billingCycle)}
                  disabled={
                    isCurrent ||
                    paymentLoading ||
                    !isConfigured ||
                    planType !== 'starter'
                  }
                >
                  {isCurrent
                    ? 'Aktualny plan'
                    : planType === 'starter'
                      ? 'Kup plan'
                      : 'Zmiana niedostępna'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <section className="plan-settings__billing">
        <h2>Historia płatności</h2>
        {history.isLoading ? (
          <p role="status">Ładowanie płatności…</p>
        ) : history.isError ? (
          <div role="alert">
            Nie udało się pobrać historii.{' '}
            <button
              className="pp-btn pp-btn--outline"
              onClick={() => void history.refetch()}
            >
              Spróbuj ponownie
            </button>
          </div>
        ) : history.data?.length ? (
          history.data.map(order => (
            <div className="plan-settings__invoice" key={order.id}>
              <span>
                {new Date(order.created_at).toLocaleDateString('pl-PL')}
              </span>
              <strong>
                {plans.find(p => p.id === order.plan)?.name ?? order.plan}
              </strong>
              <span>{order.amount} PLN</span>
              <span>{getStatusLabel(order.status)}</span>
            </div>
          ))
        ) : (
          <div className="plan-settings__no-invoices">
            <CreditCard size={36} />
            <p>Brak płatności</p>
          </div>
        )}
      </section>
    </div>
  );
};

export default PlanSettings;
