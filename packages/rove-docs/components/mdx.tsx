import { DocFigure } from '@/components/doc-figure';
import { Mermaid } from '@/components/mermaid';
import defaultMdxComponents from 'fumadocs-ui/mdx';
import type { MDXComponents } from 'mdx/types';
import {
  Children,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
  isValidElement,
} from 'react';

type ImgProps = ComponentPropsWithoutRef<'img'> & { 'data-inline'?: string };

const INLINE_BADGE_PATTERN =
  /(?:img\.shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|vercel\.com\/button|\/badge\.svg|\/actions\/workflows\/)/i;

function resolveSrc(src: ImgProps['src']): string | null {
  if (typeof src === 'string') return src;
  if (src && typeof src === 'object' && 'src' in src && typeof (src as { src: unknown }).src === 'string') {
    return (src as { src: string }).src;
  }
  return null;
}

function isTinyDimension(value: number | string | undefined): boolean {
  if (value === undefined) return false;
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 48;
}

function isBlockFigureImage(props: ImgProps): boolean {
  const src = resolveSrc(props.src);
  if (!src) return false;
  if (props['data-inline'] !== undefined) return false;
  if (props.className && /\binline\b/.test(props.className)) return false;
  if (INLINE_BADGE_PATTERN.test(src)) return false;
  if (isTinyDimension(props.width) || isTinyDimension(props.height)) return false;
  return true;
}

function DocImage({ src, alt = '', className, ...rest }: ImgProps) {
  const resolved = resolveSrc(src);
  if (!resolved) return null;
  return (
    <img
      {...rest}
      src={resolved}
      alt={alt}
      className={className ? `inline-block align-middle ${className}` : 'inline-block align-middle'}
    />
  );
}

function isImageElement(node: ReactNode): node is ReactElement<ImgProps> {
  return isValidElement<ImgProps>(node) && (node.type === DocImage || node.type === 'img');
}

function isEmphasisElement(node: ReactNode): node is ReactElement<{ children?: ReactNode }> {
  return isValidElement<{ children?: ReactNode }>(node) && node.type === 'em';
}

function DocParagraph({ children, ...props }: ComponentPropsWithoutRef<'p'>) {
  const items = Children.toArray(children).filter(
    (child) => !(typeof child === 'string' && child.trim() === ''),
  );

  if (items.length === 1 && isImageElement(items[0]) && isBlockFigureImage(items[0].props)) {
    const imgProps = items[0].props;
    const src = resolveSrc(imgProps.src);
    if (src) {
      return (
        <DocFigure
          src={src}
          alt={imgProps.alt}
          title={imgProps.title}
          width={imgProps.width}
          height={imgProps.height}
        />
      );
    }
  }

  if (
    items.length === 2 &&
    isImageElement(items[0]) &&
    isBlockFigureImage(items[0].props) &&
    isEmphasisElement(items[1])
  ) {
    const imgProps = items[0].props;
    const src = resolveSrc(imgProps.src);
    if (src) {
      return (
        <DocFigure
          src={src}
          alt={imgProps.alt}
          title={imgProps.title}
          caption={items[1].props.children}
          width={imgProps.width}
          height={imgProps.height}
        />
      );
    }
  }

  return <p {...props}>{children}</p>;
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    img: DocImage,
    p: DocParagraph,
    Mermaid,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
