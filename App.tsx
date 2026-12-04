import React, { useEffect, useRef, useState } from 'react';
import { MediaItem, PlayerConfig } from './types';
import { genres, getCollectionMedia, searchMediaWithAI, supportsGenre } from './services/geminiService';
import SearchForm from './components/SearchForm';
import MovieCard from './components/MovieCard';
import EmbedPlayer from './components/EmbedPlayer';
import './styles.css';

type View = 'all' | 'movie' | 'tv';
const sections: { id: View; label: string }[] = [{ id: 'all', label: 'Discover' }, { id: 'movie', label: 'Movies' }, { id: 'tv', label: 'TV Shows' }];
const App: React.FC = () => {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [view, setView] = useState<View>('all');
  const [genre, setGenre] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [featured, setFeatured] = useState<MediaItem | null>(null);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activePlayer, setActivePlayer] = useState<PlayerConfig | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    setNotice(null);
    setItems([]);
    const task = submitted
      ? searchMediaWithAI(submitted, view, page, genre)
      : getCollectionMedia(view, genre, page);
    task.then(result => {
      if (current !== request.current) return;
      const pages = Math.max(1, result.totalPages ?? 1);
      setTotalPages(pages);
      if (page > pages) {
        setPage(pages);
        return;
      }
      setItems(result.items);
      if (!submitted && page === 1) setFeatured(result.items[0] ?? null);
      setNotice(result.notice || null);
    }).catch(err => {
      if (current === request.current) setError(err instanceof Error ? err.message : 'Unable to load titles. Please try again.');
    }).finally(() => {
      if (current === request.current) setLoading(false);
    });
    return () => {
      ++request.current;
    };
  }, [view, submitted, genre, page, retry]);

  const openPlayer = (item: MediaItem) => setActivePlayer({ id: item.id, type: item.type, title: item.title });
  const selectView = (next: View) => {
    setView(next);
    if (genre && !supportsGenre(genre, next)) setGenre('');
    setPage(1);
  };
  const changePage = (next: number) => {
    setPage(next);
    document.getElementById('catalog')?.focus({ preventScroll: true });
    document.getElementById('catalog')?.scrollIntoView();
  };
  const firstPage = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pageNumbers = Array.from({ length: Math.min(5, totalPages) }, (_, index) => firstPage + index);
  const title = submitted ? `Results for “${submitted}”` : view === 'movie' ? 'Movies worth your evening' : view === 'tv' ? 'Your next binge starts here' : 'Find your next obsession';

  return <div className="app-shell">
    <header className="site-header" id="top">
      <button
        className="brand"
        aria-label="CineStream home"
        onClick={() => {
          setView('all');
          setGenre('');
          setPage(1);
          setSubmitted('');
          setQuery('');
        }}
      >
        <span className="brand-icon">C<span /></span>
        <span>CINE<span className="brand-light">STREAM</span><small>CREATED BY LUIS</small></span>
      </button>
      <nav className="main-nav" aria-label="Browse catalog">
        {sections.map(section => <button
          key={section.id}
          aria-current={view === section.id ? 'page' : undefined}
          className={view === section.id ? 'active' : ''}
          onClick={() => selectView(section.id)}
        >{section.label}</button>)}
      </nav>
      <SearchForm
        query={query}
        view={view}
        onChange={setQuery}
        onSearch={title => {
          setQuery(title);
          setSubmitted(title);
          setPage(1);
        }}
      />
    </header>

    {!submitted && featured && <section className="hero" aria-label="Featured title">
      <img
        className="hero-image"
        src={featured.backdropPath}
        alt=""
        onError={e => {
          e.currentTarget.src = '/placeholder.svg';
        }}
      />
      <div className="hero-shade" />
      <div className="hero-content">
        <div className="eyebrow"><span className="live-dot" /> THE SPOTLIGHT <span className="eyebrow-line" /></div>
        <div className="hero-meta">
          <span>{featured.type === 'tv' ? 'TV SERIES' : 'FEATURE FILM'}</span>
          <span>{featured.year}</span>
          {featured.rating && featured.rating !== 'N/A' && <span className="rating">★ {featured.rating}</span>}
        </div>
        <h1>{featured.title}</h1>
        <p>{featured.overview || 'A new story to get lost in. Discover this title and start watching.'}</p>
        <div className="hero-actions">
          <button className="primary-button" onClick={() => openPlayer(featured)}><span>▶</span> Watch now</button>
          <a className="secondary-button" href="#catalog">Explore the collection <span>↓</span></a>
        </div>
      </div>
      <div className="hero-caption">
        <span>HANDPICKED STORIES. ENDLESS POSSIBILITIES.</span>
        <span>01 / SPOTLIGHT</span>
      </div>
    </section>}

    <main id="catalog" tabIndex={-1} className={`catalog ${!featured || submitted ? 'without-hero' : ''}`}>
      <div className="catalog-heading">
        <div>
          <div className="eyebrow">{submitted ? 'THE SEARCH IS ON' : 'YOUR FRONT ROW SEAT'}</div>
          <h2>{title}</h2>
          <p>{submitted ? `Searching ${view === 'all' ? 'movies and TV shows' : view === 'movie' ? 'movies only' : 'TV shows only'}.` : 'Great stories, one play away. What are you in the mood for?'}</p>
        </div>
        <span className="collection-label">{loading ? 'Finding stories…' : `${items.length} titles on this page`}</span>
      </div>
      <div className="catalog-toolbar">
        <div className="filter-pills" aria-label="Filter by content type">
          {sections.map(section => <button
            key={section.id}
            aria-pressed={view === section.id}
            className={view === section.id ? 'selected' : ''}
            onClick={() => selectView(section.id)}
          >{section.id === 'all' ? 'All titles' : section.label}</button>)}
        </div>
        <label className={`genre-filter ${genre ? 'has-genre' : ''}`}>
          <span className="genre-icon" aria-hidden="true"><span /><span /><span /><span /></span>
          <span className="genre-label">Genre</span>
          <span className="genre-control">
            <select value={genre} onChange={event => {
              setGenre(event.target.value);
              setPage(1);
            }}>
              <option value="">All genres</option>
              {genres.filter(option => supportsGenre(option.name, view)).map(option => (
                <option key={option.name} value={option.name}>{option.name}</option>
              ))}
            </select>
          </span>
        </label>
        {submitted && <button className="text-button" onClick={() => {
          setSubmitted('');
          setQuery('');
          setPage(1);
        }}>Clear results ×</button>}
      </div>
      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <div className="empty-state" role="alert">
        <h3>Let’s try that again</h3>
        <p>{error}</p>
        <button className="primary-button" onClick={() => setRetry(n => n + 1)}>Retry</button>
      </div>}
      {loading ? <div className="poster-grid" role="status" aria-label="Loading titles">
        {Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton-card">
          <div />
          <span />
          <span />
        </div>)}
      </div> : !error && items.length === 0 ? <div className="empty-state">
        <span className="empty-icon">⌕</span>
        <h3>No titles found on this page</h3>
        <p>Try another title or choose a different category.</p>
        <button className="secondary-button" onClick={() => {
          setQuery('');
          setSubmitted('');
          setGenre('');
          setPage(1);
        }}>Back to browsing</button>
      </div> : <div className="poster-grid">
        {items.map(item => <MovieCard key={`${item.type}:${item.id}`} item={item} onClick={openPlayer} />)}
      </div>}
      {!loading && !error && totalPages > 1 && (
        <nav className="catalog-pagination" aria-label="Catalog pages">
          <button className="pagination-direction" type="button" disabled={page === 1} onClick={() => changePage(page - 1)}>
            <span aria-hidden="true">‹</span><span className="pagination-label">Previous</span>
          </button>
          {firstPage > 1 && (
            <button type="button" aria-label="Page 1" onClick={() => changePage(1)}>1</button>
          )}
          {firstPage > 2 && <span aria-hidden="true">…</span>}
          {pageNumbers.map(number => (
            <button
              key={number}
              type="button"
              aria-label={`Page ${number}`}
              aria-current={page === number ? 'page' : undefined}
              disabled={page === number}
              onClick={() => changePage(number)}
            >{number}</button>
          ))}
          {firstPage + pageNumbers.length < totalPages && <span aria-hidden="true">…</span>}
          {firstPage + pageNumbers.length <= totalPages && (
            <button
              type="button"
              aria-label={`Page ${totalPages}`}
              onClick={() => changePage(totalPages)}
            >{totalPages}</button>
          )}
          <button className="pagination-direction" type="button" disabled={page === totalPages} onClick={() => changePage(page + 1)}>
            <span className="pagination-label">Next</span><span aria-hidden="true">›</span>
          </button>
        </nav>
      )}
      {!submitted && !loading && !error && <section className="discovery-banner">
        <div>
          <div className="eyebrow">THE PERFECT NIGHT IN</div>
          <h2>Less scrolling.<br />More storytelling.</h2>
          <p>From the big screen to your next favorite series.</p>
        </div>
        <div className="discovery-actions">
          <button onClick={() => selectView('movie')}>Explore movies <span>↗</span></button>
          <button onClick={() => selectView('tv')}>Discover TV shows <span>↗</span></button>
        </div>
      </section>}
    </main>
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-top">
          <div className="footer-brand">
            <span className="brand-icon" aria-hidden="true">C<span /></span>
            <div className="footer-wordmark">CINE<span className="brand-light">STREAM</span><small>CREATED BY LUIS</small></div>
          </div>
          <a className="footer-top-link" href="#top">Back to top <span aria-hidden="true">↑</span></a>
        </div>
        <div className="footer-bottom">
          <span>© 2026 CineStream</span>
          <span>Data by TMDB, OMDb &amp; <a href="https://www.tvmaze.com">TVmaze</a></span>
        </div>
      </div>
    </footer>
    {activePlayer && <EmbedPlayer config={activePlayer} onClose={() => setActivePlayer(null)} />}
  </div>;
};
export default App;
