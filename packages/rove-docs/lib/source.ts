import { docs } from 'collections/server';
import { loader, type LoaderOutput, type Meta, type Page } from 'fumadocs-core/source';

type DocEntry = (typeof docs)['docs'][number];
type MetaEntry = (typeof docs)['meta'][number];

export const source = loader({
  baseUrl: '/',
  source: docs.toFumadocsSource(),
}) as unknown as LoaderOutput<{
  page: Page<undefined, DocEntry>;
  meta: Meta<undefined, MetaEntry>;
  i18n: undefined;
}>;
