import { MediaItem } from "../types";
import { fetchTMDB, hasTMDBCredentials } from "./tmdbService";

export interface SearchResult {
  items: MediaItem[];
  sources: { title: string; uri: string }[];
  notice?: string;
  totalPages?: number;
}

export const genres: { name: string; movie?: number; tv?: number; tvKeyword?: string }[] = [
  { name: 'Action', movie: 28, tv: 10759 },
  { name: 'Adventure', movie: 12, tv: 10759 },
  { name: 'Animation', movie: 16, tv: 16 },
  { name: 'Comedy', movie: 35, tv: 35 },
  { name: 'Crime', movie: 80, tv: 80 },
  { name: 'Documentary', movie: 99, tv: 99 },
  { name: 'Drama', movie: 18, tv: 18 },
  { name: 'Family', movie: 10751, tv: 10751 },
  { name: 'Fantasy', movie: 14, tv: 10765 },
  { name: 'History', movie: 36 },
  { name: 'Horror', movie: 27, tvKeyword: 'horror' },
  { name: 'Music', movie: 10402 },
  { name: 'Mystery', movie: 9648, tv: 9648 },
  { name: 'Romance', movie: 10749 },
  { name: 'Science Fiction', movie: 878, tv: 10765 },
  { name: 'Thriller', movie: 53, tvKeyword: 'thriller' },
  { name: 'War', movie: 10752, tv: 10768 },
  { name: 'Western', movie: 37, tv: 37 }
];

const genreId = (name: string, type: 'movie' | 'tv') =>
  genres.find(genre => genre.name === name)?.[type];

export const supportsGenre = (name: string, type: 'all' | 'movie' | 'tv') => {
  const genre = genres.find(option => option.name === name);
  if (!genre) return false;
  if (type === 'all') return true;
  return genre[type] !== undefined || (type === 'tv' && Boolean(genre.tvKeyword));
};

const tvGenreKeyword = (genre: string) => genres.find(option => option.name === genre)?.tvKeyword;

interface TMDBKeyword {
  id: number;
  name: string;
}

const matchesTVKeyword = (name: string, keyword: string) => name.toLowerCase().split(/[\s-]+/).at(-1) === keyword;

async function filterSearchGenres(items: MediaItem[], genre: string): Promise<MediaItem[]> {
  const keyword = tvGenreKeyword(genre);
  if (!keyword) return matchingGenre(items, genre);
  const matches = await Promise.all(items.map(async item => {
    if (item.type !== 'tv') return item.genres?.includes(genre);
    const data = await fetchTMDB(`/tv/${item.id}/keywords`).catch(() => null);
    return (data?.results as TMDBKeyword[] | undefined)?.some(tag => matchesTVKeyword(tag.name, keyword));
  }));
  return items.filter((_, index) => matches[index]);
}

const tmdbGenres = (ids: number[] | undefined, type: 'movie' | 'tv') =>
  genres.filter(genre => ids?.includes(genreId(genre.name, type) ?? -1)).map(genre => genre.name);

// TMDB only accepts page numbers from 1 through 500.
const tmdbPageCount = (totalPages = 1) => Math.min(totalPages, 500);

const matchingGenre = (items: MediaItem[], genre: string) =>
  genre ? items.filter(item => item.genres?.includes(genre)) : items;

function paginateLocal(items: MediaItem[], genre: string, page: number) {
  const filtered = matchingGenre(items, genre);
  const pageSize = 20;
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    totalPages: Math.ceil(filtered.length / pageSize)
  };
}

const OMDB_FALLBACKS = [process.env.OMDB_API_KEY].filter(Boolean) as string[];

interface TVMazeShow {
  name: string;
  genres?: string[];
  externals?: { imdb?: string | null };
  premiered?: string | null;
  summary?: string | null;
  image?: { medium: string; original: string } | null;
  rating?: { average?: number | null };
}

const fromTVMaze = (shows: TVMazeShow[]): MediaItem[] => {
  const seen = new Set<string>();
  return shows.flatMap(show => {
    // Preserve IMDb identifiers understood by the player and episode lookup.
    const id = show.externals?.imdb;
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{
      genres: show.genres,
      id, title: show.name, type: 'tv' as const,
      year: show.premiered?.slice(0, 4) || 'N/A',
      overview: (show.summary || '').replace(/<[^>]*>/g, ''),
      posterPath: show.image?.medium || '/placeholder.svg',
      backdropPath: show.image?.original || '/placeholder.svg',
      rating: show.rating?.average?.toFixed(1) || 'N/A'
    }];
  });
};

const tvmaze = async (path: string) => {
  const response = await fetch(`https://api.tvmaze.com${path}`, {
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`TV listings unavailable (${response.status}). Please try again later.`);
  return response.json();
};

const tvmazeSource = [{ title: 'TVmaze', uri: 'https://www.tvmaze.com' }];


/**
 * Fuzzy Aggregator:
 * Handles typos, plurals, and variations to ensure search always returns results.
 */
export const searchMediaWithAI = async (
  query: string,
  type: 'all' | 'movie' | 'tv' = 'all',
  page = 1,
  genre = ''
): Promise<SearchResult> => {
  let totalPages = 1;
  const allResults: MediaItem[] = [];
  const processedIds = new Set<string>();
  const queryLower = query.toLowerCase().trim();

  // Create a "fuzzy" version of the query (remove trailing 's', etc.)
  const fuzzyQuery = queryLower.replace(/s\b/g, '').replace(/es\b/g, '');
  const searchQueries = Array.from(new Set([queryLower, fuzzyQuery]));

  const addItems = (newItems: any[], priority: number = 0) => {
    newItems.forEach(item => {
      if (!item.id || !item.title || (type !== 'all' && item.type !== type)) return;
      const uniqueKey = `${item.type}:${item.id}`;
      if (!processedIds.has(uniqueKey)) {
        processedIds.add(uniqueKey);
        (item as any).priorityRank = priority;
        allResults.push(item);
      }
    });
  };

  const searchPromises = [];

  // Run searches for both original and fuzzy queries
  searchQueries.forEach(q => {
    // 1. OMDb Search
    searchPromises.push((async () => {
      for (const key of genre ? [] : OMDB_FALLBACKS) {
        try {
          const resp = await fetch(`https://www.omdbapi.com/?apikey=${key}&page=${page}&s=${encodeURIComponent(q)}${type === 'all' ? '' : `&type=${type === 'tv' ? 'series' : 'movie'}`}`, { signal: AbortSignal.timeout(10000) });
          if (resp.ok) {
            const data = await resp.json();
            totalPages = Math.max(totalPages, Math.min(Math.ceil(Number(data.totalResults || 0) / 10), 100));
            if (data.Search) {
              addItems(data.Search.map((m: any) => ({
                id: m.imdbID, title: m.Title, type: m.Type === 'series' ? 'tv' : 'movie',
                year: m.Year.split('–')[0],
                overview: "Official database record.",
                posterPath: m.Poster !== "N/A" ? m.Poster : `https://picsum.photos/seed/${m.imdbID}/500/750`,
                backdropPath: m.Poster !== "N/A" ? m.Poster : `https://picsum.photos/seed/${m.imdbID}/1200/675`,
                rating: 'N/A'
              })), q === queryLower ? 10 : 8);
              return;
            }
          }
        } catch (e) { }
      }
    })());

    // 2. TMDB Search
    searchPromises.push((async () => {
      if (hasTMDBCredentials) {
        try {
          const data = await fetchTMDB(`/search/${type === 'all' ? 'multi' : type}`, { query: q, page: String(page) });
          totalPages = Math.max(totalPages, tmdbPageCount(data.total_pages));
          addItems((data.results || []).filter((m: any) => m.media_type !== 'person').map((m: any) => ({
            id: m.id.toString(), title: m.title || m.name, type: type === 'tv' || m.media_type === 'tv' ? 'tv' : 'movie',
            genres: tmdbGenres(m.genre_ids, type === 'tv' || m.media_type === 'tv' ? 'tv' : 'movie'),
            year: (m.release_date || m.first_air_date || '').split('-')[0] || 'N/A',
            overview: m.overview,
            posterPath: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : `https://picsum.photos/seed/${m.id}/500/750`,
            backdropPath: m.backdrop_path ? `https://image.tmdb.org/t/p/original${m.backdrop_path}` : `https://picsum.photos/seed/${m.id}/1200/675`,
            rating: m.vote_average?.toFixed(1)
          })), q === queryLower ? 9 : 7);
        } catch (e) { }
      }
    })());
  });

  await Promise.all(searchPromises);

  if (allResults.length === 0 && totalPages === 1 && type === 'movie') {
    return { items: [], sources: [], notice: hasTMDBCredentials || OMDB_FALLBACKS.length ? undefined : 'Movie search needs valid TMDB or OMDb credentials.' };
  }

  if (allResults.length === 0 && totalPages === 1 && type !== 'movie') {
    const results = await tvmaze(`/search/shows?q=${encodeURIComponent(query.trim())}`);
    return {
      ...paginateLocal(fromTVMaze(results.map((result: { show: TVMazeShow }) => result.show)), genre, page),
      sources: tvmazeSource,
      notice: 'TV results from TVmaze. Movie search needs valid TMDB or OMDb credentials.'
    };
  }

  // Advanced Sorting: Exact > fuzzy > Priority > Year
  const sorted = allResults.sort((a, b) => {
    const aT = a.title.toLowerCase();
    const bT = b.title.toLowerCase();

    // Check original query matches
    const aExact = aT === queryLower;
    const bExact = bT === queryLower;
    if (aExact && !bExact) return -1;
    if (bExact && !aExact) return 1;

    // Check fuzzy query matches
    const aFuzzy = aT === fuzzyQuery;
    const bFuzzy = bT === fuzzyQuery;
    if (aFuzzy && !bFuzzy) return -1;
    if (bFuzzy && !aFuzzy) return 1;

    // Rank by internal priority
    const aP = (a as any).priorityRank || 0;
    const bP = (b as any).priorityRank || 0;
    if (aP !== bP) return bP - aP;

    return b.year.localeCompare(a.year);
  });

  return { items: await filterSearchGenres(sorted, genre), totalPages, sources: [{ title: "Global Search", uri: "#" }] };
};

export const getTrendingMedia = async (type: 'all' | 'movie' | 'tv' = 'all'): Promise<SearchResult> => {
  let tmdbError: unknown;
  try {
    const data = await fetchTMDB(`/trending/${type}/day`);
    const items = (data.results || []).filter((m: any) => m.media_type !== 'person').map((m: any) => ({
      id: m.id.toString(), title: m.title || m.name,
      type: m.media_type === 'tv' || type === 'tv' ? 'tv' as const : 'movie' as const,
      year: (m.release_date || m.first_air_date || '').split('-')[0] || 'N/A',
      overview: m.overview,
      posterPath: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : `https://picsum.photos/seed/${m.id}/500/750`,
      backdropPath: m.backdrop_path ? `https://image.tmdb.org/t/p/original${m.backdrop_path}` : `https://picsum.photos/seed/${m.id}/1200/675`,
      rating: m.vote_average?.toFixed(1) || 'N/A'
    }));
    return { items, sources: [{ title: "TMDB", uri: "https://themoviedb.org" }] };
  } catch (error) {
    tmdbError = error;
  }
  if (type === 'movie') throw tmdbError;
  return getTVSchedule();
};

const getTVSchedule = async (): Promise<SearchResult> => {
  const schedule = await tvmaze('/schedule');
  return {
    items: fromTVMaze(schedule.map((entry: { show: TVMazeShow }) => entry.show)),
    sources: tvmazeSource,
    notice: "Showing today's TV schedule from TVmaze. Movie charts need a valid TMDB key."
  };
};

const fromTMDB = (m: any, mediaType: 'movie' | 'tv'): MediaItem => ({
  id: String(m.id),
  title: m.title || m.name,
  type: mediaType,
  genres: tmdbGenres(m.genre_ids, mediaType),
  year: (m.release_date || m.first_air_date || '').split('-')[0] || 'N/A',
  overview: m.overview,
  posterPath: m.poster_path ? `https://image.tmdb.org/t/p/w500${m.poster_path}` : '/placeholder.svg',
  backdropPath: m.backdrop_path ? `https://image.tmdb.org/t/p/original${m.backdrop_path}` : '/placeholder.svg',
  rating: m.vote_average?.toFixed(1) || 'N/A'
});

export async function suggestTitles(query: string, type: 'all' | 'movie' | 'tv'): Promise<MediaItem[]> {
  if (hasTMDBCredentials) {
    try {
      const data = await fetchTMDB(`/search/${type === 'all' ? 'multi' : type}`, { query });
      return (data.results || [])
        .filter((item: any) => item.media_type !== 'person' && (item.title || item.name))
        .slice(0, 6)
        .map((item: any) => fromTMDB(item, type === 'tv' || item.media_type === 'tv' ? 'tv' : 'movie'));
    } catch {
      // The catalog also falls back to TVmaze when TMDB is unavailable.
    }
  }
  if (type === 'movie') return [];
  const results = await tvmaze(`/search/shows?q=${encodeURIComponent(query)}`);
  return fromTVMaze(results.map((result: { show: TVMazeShow }) => result.show)).slice(0, 6);
}

export const getCollectionMedia = async (
  type: 'all' | 'movie' | 'tv',
  genre: string,
  page: number
): Promise<SearchResult> => {
  const types: ('movie' | 'tv')[] = type === 'all' ? ['movie', 'tv'] : [type];
  try {
    const results = await Promise.all(types.map(async mediaType => {
      const id = genreId(genre, mediaType);
      const keyword = mediaType === 'tv' ? tvGenreKeyword(genre) : undefined;
      if (genre && id === undefined && !keyword) return { items: [], totalPages: 0 };
      const params: Record<string, string> = { page: String(page), sort_by: 'popularity.desc' };
      if (id !== undefined) params.with_genres = String(id);
      if (keyword) {
        const data = await fetchTMDB('/search/keyword', { query: keyword });
        const tags: TMDBKeyword[] = data.results || [];
        const ids = tags.filter(tag => matchesTVKeyword(tag.name, keyword)).map(tag => tag.id);
        if (ids.length === 0) return { items: [], totalPages: 0 };
        params.with_keywords = ids.join('|');
      }
      const data = await fetchTMDB(`/discover/${mediaType}`, params);
      return {
        items: (data.results || []).map((m: any) => fromTMDB(m, mediaType)),
        totalPages: tmdbPageCount(data.total_pages)
      };
    }));
    return {
      items: results.flatMap(result => result.items),
      totalPages: Math.max(...results.map(result => result.totalPages)),
      sources: [{ title: 'TMDB', uri: 'https://themoviedb.org' }]
    };
  } catch (error) {
    if (type === 'movie') throw error;
    const schedule = await getTVSchedule();
    return { ...schedule, ...paginateLocal(schedule.items, genre, page) };
  }
};
