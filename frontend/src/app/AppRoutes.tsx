import { lazy, Suspense } from 'react';
import { Link, Route, Routes } from 'react-router';
import { RequireRole } from '../features/auth/components/RequireRole';
import { AppShell } from './AppShell';

// Each page is its own chunk; the shell and login stay in the entry bundle.
const CatalogPage = lazy(() => import('../features/catalog/components/CatalogPage').then((m) => ({ default: m.CatalogPage })));
const LoginPage = lazy(() => import('../features/auth/components/LoginPage').then((m) => ({ default: m.LoginPage })));
const OfferPage = lazy(() => import('../features/offer/components/OfferPage').then((m) => ({ default: m.OfferPage })));
const ReservationPage = lazy(() => import('../features/checkout/components/ReservationPage').then((m) => ({ default: m.ReservationPage })));
const CheckoutResultPage = lazy(() =>
  import('../features/checkout/components/CheckoutResultPage').then((m) => ({ default: m.CheckoutResultPage })),
);

function NotFoundPage() {
  return (
    <section>
      <h1>Page not found</h1>
      <p>
        <Link to="/">Back to drops</Link>
      </p>
    </section>
  );
}

/** Admin routes (it-11) are added under `<RequireRole role="admin">`. */
export function AppRoutes() {
  return (
    <Suspense fallback={<p role="status">Loading…</p>}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<CatalogPage />} />
          <Route path="offers/:id" element={<OfferPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route
            path="reservations/:id"
            element={
              <RequireRole>
                <ReservationPage />
              </RequireRole>
            }
          />
          <Route
            path="checkout/:orderId/result"
            element={
              <RequireRole>
                <CheckoutResultPage />
              </RequireRole>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
