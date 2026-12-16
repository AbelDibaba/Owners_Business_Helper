import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AppLayout } from './AppLayout.tsx';
import { SignInPage } from '../features/auth/SignInPage.tsx';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage.tsx';
import { TodayPage } from '../features/dashboard/TodayPage.tsx';
import { BusinessesPage } from '../features/businesses/BusinessesPage.tsx';
import { NewBusinessPage } from '../features/businesses/NewBusinessPage.tsx';
import { BusinessSettingsPage } from '../features/businesses/BusinessSettingsPage.tsx';
import { RolesPage } from '../features/roles/RolesPage.tsx';

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/sign-in" element={<SignInPage />} />
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<TodayPage />} />
            <Route path="businesses" element={<BusinessesPage />} />
            <Route path="businesses/new" element={<NewBusinessPage />} />
            <Route path="businesses/:businessId" element={<BusinessSettingsPage />} />
            <Route path="roles" element={<RolesPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
