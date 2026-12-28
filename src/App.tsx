import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute, PublicOnlyRoute } from './components/ProtectedRoute'
import { AuthProvider, homePathForRole, useAuth } from './context/AuthContext'
import { FeedbackProvider } from './context/FeedbackContext'
import { ThemeProvider } from './context/ThemeContext'
import { DeliveryLayout } from './layouts/DeliveryLayout'
import { OwnerLayout } from './layouts/OwnerLayout'
import { syncQueuedDeliveries } from './lib/offlineSync'
import { DeliveriesPage } from './pages/DeliveriesPage'
import { LoginPage } from './pages/LoginPage'
import { DeliveryHomePage, OwnerMorePage } from './pages/PlaceholderPage'
import { CollectPage } from './pages/owner/CollectPage'
import { CustomerStatementPage } from './pages/owner/CustomerStatementPage'
import { CustomersPage } from './pages/owner/CustomersPage'
import { StatsPage } from './pages/owner/StatsPage'
import { StockPage } from './pages/owner/StockPage'
import { SuppliersPage } from './pages/owner/SuppliersPage'

function RootRedirect() {
  const { status, profile } = useAuth()
  if (status === 'authenticated' && profile?.active) {
    return <Navigate to={homePathForRole(profile.role)} replace />
  }
  return <Navigate to="/login" replace />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['owner']} />}>
        <Route path="/owner" element={<OwnerLayout />}>
          <Route index element={<Navigate to="/owner/stats" replace />} />
          <Route path="stats" element={<StatsPage />} />
          <Route path="deliver" element={<DeliveriesPage />} />
          <Route path="collect" element={<CollectPage />} />
          <Route path="stock" element={<StockPage />} />
          <Route path="more" element={<OwnerMorePage />} />
          <Route path="suppliers" element={<SuppliersPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="customers/:customerId" element={<CustomerStatementPage />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['delivery']} />}>
        <Route path="/delivery" element={<DeliveryLayout />}>
          <Route index element={<DeliveryHomePage />} />
          <Route path="new" element={<Navigate to="/delivery" replace />} />
          <Route path="mine" element={<DeliveriesPage backTo="/delivery" />} />
        </Route>
      </Route>

      <Route path="*" element={<RootRedirect />} />
    </Routes>
  )
}

export default function App() {
  useEffect(() => {
    void syncQueuedDeliveries()
    const onOnline = () => void syncQueuedDeliveries()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  return (
    <ThemeProvider>
      <FeedbackProvider>
        <BrowserRouter>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </BrowserRouter>
      </FeedbackProvider>
    </ThemeProvider>
  )
}
