/**
 * Common search provider interface. Pipeline code depends on this interface,
 * never on a concrete provider.
 */

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  provider: string;
  rank: number;
}

export interface SearchOptions {
  maxResults?: number;
  signal?: AbortSignal;
}

export interface SearchProvider {
  readonly name: string;
  search(query: string, options?: SearchOptions): Promise<SearchResult[]>;
}
