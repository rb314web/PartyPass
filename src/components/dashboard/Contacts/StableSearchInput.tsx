import { tr } from '../../../i18n/tr';
import React, { useState, useEffect, useRef } from 'react';
import { Search } from 'lucide-react';

interface StableSearchInputProps {
  onSearch: (query: string, currentValue: string) => void;
  placeholder?: string;
}

// Completely isolated search input that maintains its own state
const StableSearchInput: React.FC<StableSearchInputProps> = ({
  onSearch,
  placeholder = tr('Szukaj...'),
}) => {
  const [localValue, setLocalValue] = useState('');
  // Najnowszy callback w refie — zmiana tożsamości onSearch nie uruchamia ponownie wyszukiwania.
  const onSearchRef = useRef(onSearch);
  // Ostatnio wyszukana fraza — pomija start (pusta fraza) i powtórzenia tej samej wartości.
  const lastSearchedRef = useRef(localValue);

  useEffect(() => {
    onSearchRef.current = onSearch;
  }, [onSearch]);

  // Debounce: wyszukiwanie tylko po zmianie wpisanej frazy.
  useEffect(() => {
    if (localValue === lastSearchedRef.current) return;

    const timeoutId = setTimeout(() => {
      lastSearchedRef.current = localValue;
      onSearchRef.current(localValue, localValue);
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [localValue]);

  return (
    <div className="contacts__search">
      <Search size={20} />
      <input
        type="text"
        placeholder={placeholder}
        value={localValue}
        onChange={e => setLocalValue(e.target.value)}
        autoComplete="off"
      />
    </div>
  );
};

export default StableSearchInput;
