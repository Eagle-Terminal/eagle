import { APP_CATALOG } from '../../src/dashboard/catalog.ts';
export const APP_CATALOG_KINDS = APP_CATALOG.map(app => app.kind).filter(kind => kind !== 'separator');
