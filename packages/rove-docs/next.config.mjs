import { createMDX } from 'fumadocs-mdx/next';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const withMDX = createMDX();

const config = {
  output: 'export',
  reactStrictMode: true,
  images: { unoptimized: true },
  outputFileTracingRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
  turbopack: {
    root: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
  },
};

export default withMDX(config);
