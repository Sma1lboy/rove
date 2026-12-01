import map from './last-modified.json';

export function lastModified(path: string): string | undefined {
  return (map as Record<string, string>)[path];
}
