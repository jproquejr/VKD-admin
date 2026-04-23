import React, { useState, useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';

const SearchableSelect = ({ options, value, onChange, placeholder, required = false, disabled = false, buttonClassName = '' }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef(null);

  const selectedOption = options.find(opt => opt.value === value);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = options.filter(opt => 
    opt.label.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div ref={wrapperRef} className="relative w-full">
      {required && (
        <input 
          type="text" 
          required={required} 
          value={value || ''} 
          onChange={() => {}} 
          className="absolute opacity-0 w-0 h-0 pointer-events-none left-1/2 top-1/2" 
          tabIndex={-1} 
        />
      )}
      <div 
        className={`${buttonClassName} flex items-center justify-between cursor-text ${isOpen ? '!bg-white !border-blue-500 ring-2 ring-blue-100' : ''} ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        onClick={() => !disabled && setIsOpen(true)}
      >
        {isOpen ? (
          <input
            type="text"
            autoFocus
            className="w-full bg-transparent outline-none text-slate-800"
            placeholder="Search..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        ) : (
          <span className={`truncate block ${selectedOption ? 'text-slate-800' : 'text-slate-400'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        )}
        <ChevronDown size={18} className={`text-slate-400 transition-transform shrink-0 ml-2 ${isOpen ? 'rotate-180' : ''}`} />
      </div>

      {isOpen && (
        <div className="absolute z-50 w-full mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl py-1">
          {filteredOptions.length > 0 ? (
            filteredOptions.map((opt) => (
              <div
                key={opt.value}
                className={`px-4 py-3 hover:bg-blue-50 cursor-pointer transition-colors flex flex-col ${value === opt.value ? 'bg-blue-50 text-blue-700' : 'text-slate-700'}`}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                  setQuery('');
                }}
              >
                <span className="font-bold text-sm">{opt.label}</span>
                {opt.subLabel && <span className="text-[10px] text-slate-400 mt-0.5">{opt.subLabel}</span>}
              </div>
            ))
          ) : (
            <div className="px-4 py-3 text-sm text-slate-400 italic text-center">No matches found.</div>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchableSelect;