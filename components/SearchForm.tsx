import React, { useEffect, useId, useState } from 'react';
import { suggestTitles } from '../services/geminiService';
import { ContentType, MediaItem } from '../types';

interface SearchFormProps {
  query: string;
  view: ContentType | 'all';
  onChange: (query: string) => void;
  onSearch: (query: string) => void;
}

export default function SearchForm({ query, view, onChange, onSearch }: SearchFormProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<{ key: string; items: MediaItem[] }>();
  const listId = useId();
  const term = query.trim();
  const key = `${view}:${term}`;
  const suggestions = open && term.length >= 2 && result?.key === key ? result.items : [];
  const expanded = suggestions.length > 0;

  useEffect(() => {
    if (!open || term.length < 2) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      const items = await suggestTitles(term, view).catch(() => []);
      if (current) setResult({ key, items });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [open, term, view, key]);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const submit = (title: string) => {
    close();
    onSearch(title);
  };

  return (
    <form className="search-form" role="search" onSubmit={event => {
      event.preventDefault();
      submit(suggestions[active]?.title ?? term);
    }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
      <input
        role="combobox"
        aria-label="Search titles"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && suggestions[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={view === 'movie' ? 'Search movies…' : view === 'tv' ? 'Search TV shows…' : 'Search movies, shows…'}
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onChange={event => {
          onChange(event.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            close();
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            setOpen(true);
            if (!expanded) return;
            event.preventDefault();
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive(index => index < 0 && step < 0
              ? suggestions.length - 1
              : (index + step + suggestions.length) % suggestions.length);
          }
        }}
      />
      {query && <button type="button" aria-label="Clear search" onClick={() => submit('')}>×</button>}
      <button type="submit" className="search-submit" aria-label="Submit search">↵</button>
      {expanded && (
        <ul className="search-suggestions" role="listbox" aria-label="Title suggestions" id={listId}>
          {suggestions.map((item, index) => (
            <li
              key={`${item.type}:${item.id}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={event => event.preventDefault()}
              onClick={() => submit(item.title)}
            >
              <span>{item.title}</span>
              <small>{item.type === 'tv' ? 'TV show' : 'Movie'}{item.year !== 'N/A' && ` · ${item.year}`}</small>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
