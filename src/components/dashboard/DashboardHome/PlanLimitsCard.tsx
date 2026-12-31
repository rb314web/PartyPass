import { tr } from '../../../i18n/tr';
// components/dashboard/DashboardHome/PlanLimitsCard.tsx
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, ArrowUpRight, Check, Zap, Calendar, Users } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { getPlanLimits, PlanType } from '../../../services/firebase/planLimitsService';
import './PlanLimitsCard.scss';

const PLAN_FEATURES: Record<string, string[]> = {
  starter: ['Podstawowe zaproszenia', 'Email support', 'Podstawowe statystyki', 'RSVP system', 'Zarządzanie gośćmi'],
  pro: ['Spersonalizowane zaproszenia', 'SMS powiadomienia', 'Zaawansowane analityki', 'QR kody', 'Export danych', 'Priority support'],
  enterprise: ['Custom branding', 'API dostęp', '24/7 support', 'Integracje z CRM', 'Dedykowany manager', 'White-label'],
};

const PLAN_PRICES: Record<string, { monthly: number; yearly: number }> = {
  starter: { monthly: 0, yearly: 0 },
  pro: { monthly: 29, yearly: 290 },
  enterprise: { monthly: 99, yearly: 990 },
};

const NEXT_PLAN_BENEFITS: Record<string, string[]> = {
  starter: ['50 wydarzeń łącznie', '500 gości łącznie', 'SMS powiadomienia', 'Zaawansowane analityki'],
  pro: ['Nieograniczone wydarzenia', 'Nieograniczona liczba gości', 'Custom branding', 'API dostęp'],
  enterprise: [],
};

interface PlanLimitsCardProps {
  usedEvents: number;
  usedGuests: number;
  eventsThisMonth?: number;
  guestsThisMonth?: number;
}

const PlanLimitsCard: React.FC<PlanLimitsCardProps> = ({
  usedEvents,
  usedGuests,
  eventsThisMonth = 0,
  guestsThisMonth = 0,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();

  if (!user) return null;

  const planType = user.planType || 'starter';
  const limits = getPlanLimits(planType as PlanType);

  const eventsPercentage =
    !isFinite(limits.events)
      ? 0
      : Math.min(100, Math.round((usedEvents / limits.events) * 100));
  const guestsPercentage =
    !isFinite(limits.guests)
      ? 0
      : Math.min(100, Math.round((usedGuests / limits.guests) * 100));

  const isNearLimit =
    (isFinite(limits.events) && eventsPercentage >= 80) ||
    (isFinite(limits.guests) && guestsPercentage >= 80);

  const features = PLAN_FEATURES[planType] || [];
  const nextPlanBenefits = NEXT_PLAN_BENEFITS[planType] || [];
  const planPrice = PLAN_PRICES[planType] || PLAN_PRICES.starter;

  const handleUpgrade = () => {
    navigate('/dashboard/plan');
  };

  const getPlanDescription = () => {
    switch (planType) {
      case 'starter':
        return tr('Idealny do rozpoczęcia');
      case 'pro':
        return tr('Dla profesjonalistów');
      case 'enterprise':
        return tr('Bez limitu');
      default:
        return tr('Wykorzystane limity');
    }
  };

  return (
    <div className={`plan-limits-card ${isNearLimit ? 'plan-limits-card--warning' : ''}`}>
      <div className="plan-limits-card__header">
        <div className="plan-limits-card__icon">
          <Crown size={20} />
        </div>
        <div className="plan-limits-card__title">
          <h3>{tr('Plan {{value}}', { value: planType.charAt(0).toUpperCase() + planType.slice(1) })}</h3>
          <p className="plan-limits-card__subtitle-mobile">{tr('Wykorzystane limity')}</p>
          <p className="plan-limits-card__subtitle-desktop">{getPlanDescription()}</p>
        </div>
      </div>

      {/* Limity i wykorzystanie */}
      <div className="plan-limits-card__limits">
        <div className="plan-limits-card__limits-info">{tr('Limity planu')}</div>
        <div className="plan-limits-card__limit-item plan-limits-card__limit-item--events">
          <div className="plan-limits-card__limit-item-header">
            <div className="plan-limits-card__limit-item-icon plan-limits-card__limit-item-icon--blue">
              <Calendar size={18} />
            </div>
            <span className="plan-limits-card__limit-item-label">{tr('Wydarzenia')}</span>
          </div>
          <div className="plan-limits-card__limit-item-value">
            <span className="plan-limits-card__limit-item-used">{usedEvents}</span>
            <span className="plan-limits-card__limit-item-separator">/</span>
            <span className="plan-limits-card__limit-item-max">{!isFinite(limits.events) ? '∞' : limits.events}</span>
          </div>
        </div>
        <div className="plan-limits-card__limit-item plan-limits-card__limit-item--guests">
          <div className="plan-limits-card__limit-item-header">
            <div className="plan-limits-card__limit-item-icon plan-limits-card__limit-item-icon--green">
              <Users size={18} />
            </div>
            <span className="plan-limits-card__limit-item-label">{tr('Goście')}</span>
          </div>
          <div className="plan-limits-card__limit-item-value">
            <span className="plan-limits-card__limit-item-used">{usedGuests}</span>
            <span className="plan-limits-card__limit-item-separator">/</span>
            <span className="plan-limits-card__limit-item-max">{!isFinite(limits.guests) ? '∞' : limits.guests}</span>
          </div>
        </div>
      </div>

      {/* Informacje o planie - tylko na większych ekranach */}
      {planPrice.monthly > 0 && (
        <div className="plan-limits-card__plan-info plan-limits-card__plan-info--desktop">
          <div className="plan-limits-card__plan-price">
            <span className="plan-limits-card__plan-price-amount">{tr('{{monthly}} PLN', { monthly: planPrice.monthly })}</span>
            <span className="plan-limits-card__plan-price-period">{tr('/miesiąc')}</span>
          </div>
        </div>
      )}

      {/* Kluczowe funkcje planu - tylko na większych ekranach */}
      {features.length > 0 && (
        <div className="plan-limits-card__features plan-limits-card__features--desktop">
          <div className="plan-limits-card__features-title">{tr('Kluczowe funkcje:')}</div>
          <div className="plan-limits-card__features-list">
            {features.map((feature, idx) => (
              <div key={idx} className="plan-limits-card__feature">
                <Check size={16} />
                <span>{tr(feature)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Co zyskasz po upgrade - tylko na większych ekranach */}
      {nextPlanBenefits.length > 0 && (
        <div className="plan-limits-card__upgrade-benefits plan-limits-card__upgrade-benefits--desktop">
          <div className="plan-limits-card__upgrade-benefits-title">
            <Zap size={16} />
            <span>{tr('Po upgrade zyskasz:')}</span>
          </div>
          <div className="plan-limits-card__upgrade-benefits-list">
            {nextPlanBenefits.slice(0, 2).map((benefit, idx) => (
              <div key={idx} className="plan-limits-card__upgrade-benefit">
                <ArrowUpRight size={14} />
                <span>{tr(benefit)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {planType !== 'enterprise' && (
        <button
          className="plan-limits-card__upgrade-btn"
          onClick={handleUpgrade}
        >
          <span>{tr('Rozwiń możliwości')}</span>
          <ArrowUpRight size={16} />
        </button>
      )}
    </div>
  );
};

export default PlanLimitsCard;

