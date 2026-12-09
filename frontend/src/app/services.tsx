import { createContext, useContext, type ReactNode } from 'react';
import { AuthApi } from '../features/auth/services/AuthApi';
import { BackofficeApi } from '../features/backoffice/services/BackofficeApi';
import { CheckoutApi } from '../features/checkout/services/CheckoutApi';
import { CatalogApi } from '../features/catalog/services/CatalogApi';
import { PurchasesApi } from '../features/purchases/services/PurchasesApi';
import { OfferApi } from '../features/offer/services/OfferApi';
import type { ApiClient } from '../shared/lib/api-client';

export interface Services {
  readonly auth: AuthApi;
  readonly backoffice: BackofficeApi;
  readonly catalog: CatalogApi;
  readonly checkout: CheckoutApi;
  readonly offers: OfferApi;
  readonly purchases: PurchasesApi;
}

export function createServices(client: ApiClient): Services {
  return {
    auth: new AuthApi(client),
    backoffice: new BackofficeApi(client),
    catalog: new CatalogApi(client),
    checkout: new CheckoutApi(client),
    offers: new OfferApi(client),
    purchases: new PurchasesApi(client),
  };
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null) throw new Error('useServices needs a ServicesProvider');
  return services;
}
