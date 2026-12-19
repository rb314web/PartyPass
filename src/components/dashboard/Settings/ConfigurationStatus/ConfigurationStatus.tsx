import React from 'react';
import payments from '../../../../services/autopayService';

const ConfigurationStatus: React.FC<{ className?: string }> = ({ className }) =>
  payments.isConfigured() ? null : <p className={className}>Zakup planów jest obecnie niedostępny.</p>;
export default ConfigurationStatus;
