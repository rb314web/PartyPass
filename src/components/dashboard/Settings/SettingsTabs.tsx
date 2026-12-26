import { useRef, useState, useTransition, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import './Settings.scss';

type SettingsTabsProps = {
  id: string;
  label: string;
  tabs: readonly { id: string; label: string; icon: LucideIcon }[];
  children: (index: number, selectTab: (index: number) => void) => ReactNode;
};

export function SettingsTabs({ id, label, tabs, children }: SettingsTabsProps) {
  const [pending, startTransition] = useTransition();
  const [activeIndex, setActiveIndex] = useState(0);
  const nav = useRef<HTMLElement>(null);

  const selectTab = (index: number) => {
    nav.current?.querySelectorAll('button')[index].focus();
    startTransition(() => setActiveIndex(index));
  };

  return (
    <div className="settings__layout">
      <nav
        ref={nav}
        className="settings__sidebar"
        role="tablist"
        aria-label={label}
      >
        {tabs.map(({ id: tabId, label, icon: Icon }, index) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            id={`${id}-tab-${tabId}`}
            aria-controls={`${id}-panel`}
            aria-selected={index === activeIndex}
            tabIndex={index === activeIndex ? 0 : -1}
            className="settings__tab"
            onClick={() => selectTab(index)}
            onKeyDown={event => {
              const destinations: Record<string, number> = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              };
              const next = destinations[event.key];
              if (next === undefined) return;
              event.preventDefault();
              selectTab(next);
            }}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div
        className="settings__content"
        id={`${id}-panel`}
        role="tabpanel"
        aria-busy={pending}
        tabIndex={0}
        aria-labelledby={`${id}-tab-${tabs[activeIndex].id}`}
      >
        {children(activeIndex, selectTab)}
      </div>
    </div>
  );
}
