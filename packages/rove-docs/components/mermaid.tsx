'use client';

import { useTheme } from 'next-themes';
import { use, useEffect, useId, useState } from 'react';

export function Mermaid({ chart }: { chart: string }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;
  return <MermaidContent chart={chart} />;
}

const cache = new Map<string, Promise<unknown>>();

function cachePromise<T>(key: string, setPromise: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) return cached as Promise<T>;

  const promise = setPromise();
  cache.set(key, promise);
  return promise;
}

const DARK = {
  background: 'transparent',
  primaryColor: '#1a1917',
  primaryBorderColor: '#cc785c',
  primaryTextColor: '#eae7df',
  secondaryColor: '#2b2a27',
  tertiaryColor: '#1a1917',
  lineColor: '#a9a39a',
  textColor: '#eae7df',
  clusterBkg: '#1a191780',
  clusterBorder: '#3a3835',
  edgeLabelBackground: '#141413',
  nodeTextColor: '#eae7df',
};

const LIGHT = {
  background: 'transparent',
  primaryColor: '#f0eee6',
  primaryBorderColor: '#b5532f',
  primaryTextColor: '#1a1917',
  secondaryColor: '#eae7df',
  tertiaryColor: '#eae7df',
  lineColor: '#5e5953',
  textColor: '#1a1917',
  clusterBkg: '#f0eee699',
  clusterBorder: '#d9d5cc',
  edgeLabelBackground: '#faf9f5',
  nodeTextColor: '#1a1917',
};

function MermaidContent({ chart }: { chart: string }) {
  const id = useId();
  const { resolvedTheme } = useTheme();
  const { default: mermaid } = use(cachePromise('mermaid', () => import('mermaid')));
  const dark = resolvedTheme !== 'light';

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'loose',
    fontFamily: 'inherit',
    themeCSS: 'margin: 1.5rem auto 0;',
    theme: 'base',
    themeVariables: dark ? DARK : LIGHT,
  });

  const { svg, bindFunctions } = use(
    cachePromise(`${chart}-${resolvedTheme}`, () =>
      mermaid.render(id, chart.replaceAll('\\n', '\n')),
    ),
  );

  return (
    <div
      ref={(container) => {
        if (container) bindFunctions?.(container);
      }}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: mermaid-rendered SVG is the point
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
