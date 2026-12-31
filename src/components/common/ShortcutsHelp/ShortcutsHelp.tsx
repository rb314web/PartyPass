import { tr } from '../../../i18n/tr';
// components/common/ShortcutsHelp/ShortcutsHelp.tsx
import React, { useState, useEffect } from 'react';
import { Keyboard } from 'lucide-react';
import Modal from '../Modal/Modal';
import './ShortcutsHelp.scss';

interface Shortcut {
  key: string;
  description: string;
  category: string;
}

const ShortcutsHelp: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  const shortcuts: Shortcut[] = [
    {
      key: 'Ctrl + N',
      description: tr('Nowe wydarzenie'),
      category: tr('Wydarzenia'),
    },
    {
      key: 'Ctrl + G',
      description: tr('Dodaj gościa'),
      category: tr('Goście'),
    },
    {
      key: 'Ctrl + A',
      description: tr('Analityka'),
      category: tr('Nawigacja'),
    },
    {
      key: 'Ctrl + K',
      description: tr('Szybkie wyszukiwanie'),
      category: tr('Wyszukiwanie'),
    },
    {
      key: 'Ctrl + S',
      description: tr('Zapisz'),
      category: tr('Akcje'),
    },
    {
      key: 'Escape',
      description: tr('Zamknij modal'),
      category: tr('Nawigacja'),
    },
  ];

  const categories = Array.from(new Set(shortcuts.map(s => s.category)));

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'k') {
        e.preventDefault();
        setIsOpen(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <Modal
      open={isOpen}
      onClose={() => setIsOpen(false)}
      title={tr('Skróty klawiszowe')}
      icon={<Keyboard size={20} />}
      size="md"
      footer={
        <p className="shortcuts-help__footer-hint">
          {tr('Naciśnij')} <kbd>{tr('Escape')}</kbd> {tr('aby zamknąć')}
        </p>
      }
    >
      <div className="shortcuts-help">
        {categories.map(category => (
          <div key={category} className="shortcuts-help__category">
            <h3 className="shortcuts-help__category-title">{category}</h3>
            <div className="shortcuts-help__shortcuts">
              {shortcuts
                .filter(shortcut => shortcut.category === category)
                .map((shortcut, index) => (
                  <div key={index} className="shortcuts-help__shortcut">
                    <div className="shortcuts-help__key">
                      {shortcut.key.split(' + ').map((key, i) => (
                        <span key={i} className="shortcuts-help__key-part">
                          {key}
                        </span>
                      ))}
                    </div>
                    <span className="shortcuts-help__description">
                      {shortcut.description}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
};

export default ShortcutsHelp;
