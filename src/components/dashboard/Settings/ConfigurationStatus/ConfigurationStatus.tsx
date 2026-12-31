import { tr } from '../../../../i18n/tr';
import React from 'react';
import payments from '../../../../services/autopayService';

const ConfigurationStatus: React.FC<{ className?: string }> = ({ className }) =>
  payments.isConfigured() ? null : <p className={className}>{tr('Zakup planów jest obecnie niedostępny.')}</p>;
export default ConfigurationStatus;
