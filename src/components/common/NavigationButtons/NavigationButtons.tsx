import { tr } from '../../../i18n/tr';
// components/common/NavigationButtons/NavigationButtons.tsx
import React from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { useNavigationHistory } from '../../../hooks/useNavigationHistory';
import './NavigationButtons.scss';

interface NavigationButtonsProps {
  showRefresh?: boolean;
  className?: string;
}

const NavigationButtons: React.FC<NavigationButtonsProps> = ({
  showRefresh = true,
  className = '',
}) => {
  const { canGoBack, canGoForward, goBack, goForward } = useNavigationHistory();

  const handleRefresh = () => {
    window.location.reload();
  };

  return (
    <div className={`navigation-buttons ${className}`}>
      <button
        onClick={goBack}
        disabled={!canGoBack}
        className="navigation-buttons__btn navigation-buttons__btn--back"
        title={tr('Wstecz')}
        aria-label={tr('Przejdź do poprzedniej strony')}
      >
        <ArrowLeft size={18} />
      </button>

      <button
        onClick={goForward}
        disabled={!canGoForward}
        className="navigation-buttons__btn navigation-buttons__btn--forward"
        title={tr('Do przodu')}
        aria-label={tr('Przejdź do następnej strony')}
      >
        <ArrowRight size={18} />
      </button>

      {showRefresh && (
        <button
          onClick={handleRefresh}
          className="navigation-buttons__btn navigation-buttons__btn--refresh"
          title={tr('Odśwież')}
          aria-label={tr('Odśwież stronę')}
        >
          <RotateCcw size={18} />
        </button>
      )}
    </div>
  );
};

export default NavigationButtons;
