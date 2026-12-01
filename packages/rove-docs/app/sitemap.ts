import { lastModified } from '@/lib/last-modified';
import { source } from '@/lib/source';
import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE = 'https://docs.rove.run';

export default function sitemap(): MetadataRoute.Sitemap {
  return source.getPages().map((page) => {
    const modified = lastModified(page.url);
    return {
      url: `${SITE}${page.url}`,
      ...(modified ? { lastModified: modified } : {}),
      changeFrequency: 'weekly' as const,
      priority: page.url === '/rove/quick-start' ? 1 : 0.7,
    };
  });
}
