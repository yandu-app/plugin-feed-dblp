import type {
  Plugin,
  FeedAdapter,
  ConfigSchema,
  FetchOptions,
  FetchResult,
  FeedEntry,
  FormatCapability,
} from '@yandu/types';

interface CompatibleExternalIds {
  arxiv?: string;
  doi?: string;
  pmid?: string;
  ieee?: string;
  url?: string;
}

interface DblpHit {
  info?: {
    title?: string;
    authors?: { author: string | Array<{ text: string }> };
    year?: string;
    doi?: string;
    url?: string;
    venue?: string;
    type?: string;
  };
}

class DblpAdapter implements FeedAdapter {
  id = 'org.dblp';
  name = 'DBLP';

  availableFormats: FormatCapability[] = [
    { format: 'text/html', priority: 1, fetchRequired: true, extension: 'html' },
  ];

  configSchema: ConfigSchema = {
    id: 'adapter.dblp',
    sections: [
      {
        id: 'general',
        fields: [
          {
            key: 'query',
            type: 'text',
            defaultValue: '',
            validation: { required: true },
          },
          {
            key: 'venue',
            type: 'text',
            defaultValue: '',
          },
          {
            key: 'since',
            type: 'date',
            defaultValue: '',
          },
        ],
      },
    ],
  };

  async fetch(options: FetchOptions): Promise<FetchResult> {
    const { query, venue } = options.config as { query: string; venue?: string };
    const limit = Math.min(options.limit ?? 50, 100);
    const first = parseInt(options.cursor ?? '0', 10);

    let searchQuery = query;
    if (venue) {
      searchQuery = `${query} venue:${venue}`;
    }

    const params = new URLSearchParams({
      q: searchQuery,
      format: 'json',
      h: String(limit),
      f: String(first),
    });

    const response = await fetch(`https://dblp.org/search/publ/api?${params}`, {
      headers: { 'User-Agent': 'Yandu/1.0' },
    });

    if (!response.ok) {
      throw new Error(`DBLP API error: ${response.status}`);
    }

    const data = await response.json() as {
      result?: {
        hits?: {
          hit?: DblpHit[];
          '@total'?: string;
          '@sent'?: string;
        };
      };
    };

    const hits = data.result?.hits?.hit ?? [];
    const total = parseInt(data.result?.hits?.['@total'] ?? '0', 10);
    const sent = parseInt(data.result?.hits?.['@sent'] ?? '0', 10);

    const entries: FeedEntry[] = [];
    for (const hit of hits) {
      const info = hit.info;
      if (!info) continue;

      const title = info.title ?? 'Untitled';
      const year = info.year ? parseInt(info.year, 10) : undefined;
      const pubDate = year ? new Date(`${year}-01-01`) : new Date();

      let authors: string[] = [];
      if (info.authors) {
        if (typeof info.authors.author === 'string') {
          authors = [info.authors.author];
        } else if (Array.isArray(info.authors.author)) {
          authors = info.authors.author.map((a) =>
            typeof a === 'string' ? a : a.text
          );
        }
      }

      const doi = info.doi;
      const url = info.url;

      const extIds: Record<string, string> = {};
      if (doi) extIds.doi = doi;
      if (url) extIds.url = url;

      const entry: FeedEntry = {
        id: url || `dblp_${crypto.randomUUID()}`,
        externalIds: extIds,
        title,
        abstract: '',
        authors,
        publishedAt: pubDate,
        availableFormats: ['text/html'],
        sourceUrl: url,
        metadata: {
          venue: info.venue,
          type: info.type,
          year,
        },
      };

      if (options.since && entry.publishedAt < options.since) continue;
      entries.push(entry);
    }

    const nextFirst = first + sent;

    return {
      entries,
      nextCursor: nextFirst < total ? String(nextFirst) : null,
      hasMore: nextFirst < total,
    };
  }

  resolveDownload(externalIds: CompatibleExternalIds): { url: string; format: string; priority: number } | null {
    const url = externalIds.url;
    if (!url) return null;
    return { url, format: 'text/html', priority: 2 };
  }

  async fetchFormat(entryId: string, format: string): Promise<Blob> {
    if (format !== 'text/html') {
      throw new Error(`Unsupported format: ${format}`);
    }
    const response = await fetch(entryId, {
      headers: { 'User-Agent': 'Yandu/1.0' },
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch HTML: ${response.status}`);
    }
    return response.blob();
  }
}

export default {
  name: '@yandu/plugin-feed-dblp',
  version: '1.0.0',
  register(system) {
    const adapter = new DblpAdapter();
    system.capabilities.register(
      { type: 'feed', id: adapter.id, name: adapter.name },
      adapter
    );
  },
} satisfies Plugin;
