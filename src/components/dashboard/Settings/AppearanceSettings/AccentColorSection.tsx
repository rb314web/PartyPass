import { tr } from '../../../../i18n/tr';
import React, { useState, useCallback } from 'react';
import { Check, Pipette } from 'lucide-react';
import Modal from '../../../common/Modal/Modal';

interface AccentColor {
  id: string;
  name: string;
  value: string;
  light: string;
  dark: string;
}

interface AccentColorSectionProps {
  settings: {
    accentColor: string;
    customColor: string;
  };
  onSettingChange: (
    key: keyof { accentColor: string; customColor: string },
    value: string
  ) => void;
  accentColors: AccentColor[];
}

const AccentColorSection: React.FC<AccentColorSectionProps> = ({
  settings,
  onSettingChange,
  accentColors,
}) => {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [tempColor, setTempColor] = useState(settings.customColor);

  const validColor = /^#[\da-f]{6}$/i.test(tempColor);

  // Paleta sugerowanych kolorów
  const colorPalette = [
    '#5b7fd4',
    '#4663b8',
    '#7a9ee3',
    '#3b5998',
    '#1e3a8a',
    '#8b7ab8',
    '#7461a0',
    '#a594cc',
    '#6d28d9',
    '#5b21b6',
    '#5ba083',
    '#4a8a6d',
    '#75b89a',
    '#059669',
    '#047857',
    '#d4945b',
    '#b87d46',
    '#e3ab7a',
    '#d97706',
    '#b45309',
    '#d4695b',
    '#b85546',
    '#e3877a',
    '#dc2626',
    '#b91c1c',
    '#5ba8a0',
    '#4a8f88',
    '#75bcb5',
    '#0d9488',
    '#0f766e',
    '#6b7a8f',
    '#576478',
    '#8593a5',
    '#475569',
    '#334155',
    '#c084fc',
    '#a855f7',
    '#9333ea',
    '#7c3aed',
    '#6b21a8',
  ];

  const handleCustomColorClick = useCallback(() => {
    setShowColorPicker(true);
    setTempColor(settings.customColor);
  }, [settings.customColor]);

  const handleColorConfirm = useCallback(() => {
    onSettingChange('customColor', tempColor);
    setShowColorPicker(false);
  }, [tempColor, onSettingChange]);

  const handleColorCancel = useCallback(() => {
    setShowColorPicker(false);
    setTempColor(settings.customColor);
  }, [settings.customColor]);

  return (
    <>
      <fieldset className="appearance-settings__colors">
        <legend>{tr('Kolor akcentu')}</legend>
        <div className="appearance-settings__swatches">
          {accentColors.map(color => (
            <label
              key={color.id}
              className="appearance-settings__swatch"
              title={color.name}
              style={{ backgroundColor: color.value }}
            >
              <input
                type="radio"
                name="accentColor"
                value={color.id}
                aria-label={color.name}
                checked={settings.accentColor === color.id}
                onChange={() => onSettingChange('accentColor', color.id)}
              />
              {settings.accentColor === color.id && (
                <Check size={19} strokeWidth={3} aria-hidden="true" />
              )}
            </label>
          ))}
          <button
            type="button"
            className="appearance-settings__swatch"
            aria-label={tr('Własny kolor')}
            title={tr('Własny kolor')}
            aria-pressed={settings.accentColor === 'custom'}
            style={
              settings.accentColor === 'custom'
                ? { backgroundColor: settings.customColor }
                : undefined
            }
            onClick={handleCustomColorClick}
          >
            <Pipette size={17} aria-hidden="true" />
          </button>
        </div>
      </fieldset>

      <Modal
        open={showColorPicker}
        onClose={handleColorCancel}
        title={tr('Wybierz kolor')}
        icon={<Pipette size={20} />}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              onClick={handleColorCancel}
            >
              {tr('Anuluj')}
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--primary"
              disabled={!validColor}
              onClick={handleColorConfirm}
            >
              {tr('Zastosuj')}
            </button>
          </>
        }
      >
        <div className="appearance-settings__color-picker-section">
          <label className="pp-label" htmlFor="customColor">
            {tr('Wybierz kolor')}
          </label>
          <div className="appearance-settings__color-input-wrapper">
            <input
              type="color"
              id="customColor"
              value={validColor ? tempColor : '#000000'}
              onChange={e => setTempColor(e.target.value)}
              className="appearance-settings__color-input"
            />
            <span className="appearance-settings__color-hex-display">
              {tempColor.toUpperCase()}
            </span>
          </div>
        </div>

        <div className="appearance-settings__color-palette-section">
          <span className="pp-label">{tr('Popularne kolory')}</span>
          <div className="appearance-settings__color-palette">
            {colorPalette.map((color, index) => (
              <button
                key={index}
                className={`appearance-settings__palette-color ${tempColor.toLowerCase() === color.toLowerCase() ? 'active' : ''}`}
                style={{ backgroundColor: color }}
                onClick={() => setTempColor(color)}
                type="button"
                title={color}
                aria-label={color}
                aria-pressed={tempColor.toLowerCase() === color.toLowerCase()}
              />
            ))}
          </div>
        </div>

        <div className="pp-field appearance-settings__color-input-group">
          <label className="pp-label" htmlFor="hex-input">
            {tr('HEX')}
          </label>
          <input
            id="hex-input"
            type="text"
            value={tempColor}
            onChange={e => setTempColor(e.target.value)}
            className="pp-input appearance-settings__hex-input"
            placeholder="#000000"
            aria-invalid={!validColor}
          />
          {!validColor && (
            <span className="pp-field-error">
              {tr('Wpisz kolor w formacie #123ABC.')}
            </span>
          )}
        </div>
      </Modal>
    </>
  );
};

export default AccentColorSection;
