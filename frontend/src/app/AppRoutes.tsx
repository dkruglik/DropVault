import { lazy, Suspense } from 'react';
import { Link, Outlet, Route, Routes } from 'react-router';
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

const PurchasesPage = lazy(() => import('../features/purchases/components/PurchasesPage').then((m) => ({ default: m.PurchasesPage })));
const ReceiptPage = lazy(() => import('../features/purchases/components/ReceiptPage').then((m) => ({ default: m.ReceiptPage })));
const ClaimGiftPage = lazy(() => import('../features/purchases/components/ClaimGiftPage').then((m) => ({ default: m.ClaimGiftPage })));

const DropsPage = lazy(() => import('../features/backoffice/components/DropsPage').then((m) => ({ default: m.DropsPage })));
const CreateDropForm = lazy(() => import('../features/backoffice/components/CreateDropForm').then((m) => ({ default: m.CreateDropForm })));
const OrdersPage = lazy(() => import('../features/backoffice/components/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const OrderDetailPage = lazy(() => import('../features/backoffice/components/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage })));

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

/** Signed-in pages for purchases, receipts and gift claims. Called as a function: `<Routes>` needs `<Route>` children, not components. */
function accountRoutes() {
  return (
    <>
      <Route
        path="purchases"
        element={
          <RequireRole>
            <PurchasesPage />
          </RequireRole>
        }
      />
      <Route
        path="receipts/:id"
        element={
          <RequireRole>
            <ReceiptPage />
          </RequireRole>
        }
      />
      <Route
        path="claim/:token"
        element={
          <RequireRole>
            <ClaimGiftPage />
          </RequireRole>
        }
      />
      <Route
        path="claimed"
        element={
          <RequireRole>
            <ClaimGiftPage />
          </RequireRole>
        }
      />
    </>
  );
}

/** Back office (it-11): the guard only hides screens; every `/api/admin/*` call is enforced by the server (REQ-31). */
function adminRoutes() {
  return (
    <Route
      path="admin"
      element={
        <RequireRole role="admin">
          <Outlet />
        </RequireRole>
      }
    >
      <Route index element={<DropsPage />} />
      <Route path="drops/new" element={<CreateDropForm />} />
      <Route path="orders" element={<OrdersPage />} />
      <Route path="orders/:id" element={<OrderDetailPage />} />
    </Route>
  );
}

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
          {accountRoutes()}
          {adminRoutes()}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
