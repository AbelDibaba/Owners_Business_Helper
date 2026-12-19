import { ConfirmProvider } from '../components/ConfirmDialog.tsx';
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
import { InboxPage } from '../features/escalations/InboxPage.tsx';
import { RaiseEscalationPage } from '../features/escalations/RaiseEscalationPage.tsx';
import { EscalationPage } from '../features/escalations/EscalationPage.tsx';
import { TasksPage } from '../features/tasks/TasksPage.tsx';
import { NewTaskPage } from '../features/tasks/NewTaskPage.tsx';
import { TaskPage } from '../features/tasks/TaskPage.tsx';
import { MoneyPage } from '../features/money/MoneyPage.tsx';
import { NewMoneyPage } from '../features/money/NewMoneyPage.tsx';
import { MoneyEntryPage } from '../features/money/MoneyEntryPage.tsx';
import { DocumentsPage } from '../features/documents/DocumentsPage.tsx';
import { ContactsPage } from '../features/contacts/ContactsPage.tsx';
import { NewContactPage } from '../features/contacts/NewContactPage.tsx';
import { ContactPage } from '../features/contacts/ContactPage.tsx';
import { QuickLogsPage } from '../features/quick-log/QuickLogsPage.tsx';
import { NewQuickLogPage } from '../features/quick-log/NewQuickLogPage.tsx';
import { QuickLogPage } from '../features/quick-log/QuickLogPage.tsx';
import { ConvertQuickLogPage } from '../features/quick-log/ConvertQuickLogPage.tsx';
import { DecisionsPage } from '../features/notes/DecisionsPage.tsx';
import { PipelineEditorPage } from '../features/pipelines/PipelineEditorPage.tsx';
import { ShipmentsPage } from '../features/shipments/ShipmentsPage.tsx';
import { NewShipmentPage } from '../features/shipments/NewShipmentPage.tsx';
import { ShipmentPage } from '../features/shipments/ShipmentPage.tsx';
import { PurchaseOrdersPage } from '../features/shipments/PurchaseOrdersPage.tsx';
import { NewPurchaseOrderPage } from '../features/shipments/NewPurchaseOrderPage.tsx';
import { PurchaseOrderPage } from '../features/shipments/PurchaseOrderPage.tsx';
import { UnitsPage } from '../features/units/UnitsPage.tsx';
import { BulkUnitsPage, NewUnitPage } from '../features/units/NewUnitsPage.tsx';
import { UnitPage } from '../features/units/UnitPage.tsx';
import { MorePage } from '../features/more/MorePage.tsx';
import { NotificationsPage } from '../features/notifications/NotificationsPage.tsx';

const queryClient = new QueryClient();

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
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
            <Route path="more" element={<MorePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="escalations" element={<InboxPage />} />
            <Route path="escalations/new" element={<RaiseEscalationPage />} />
            <Route path="businesses/:businessId/escalations/:escalationId" element={<EscalationPage />} />
            <Route path="tasks" element={<TasksPage />} />
            <Route path="tasks/new" element={<NewTaskPage />} />
            <Route path="businesses/:businessId/tasks/:taskId" element={<TaskPage />} />
            <Route path="money" element={<MoneyPage />} />
            <Route path="money/new" element={<NewMoneyPage />} />
            <Route path="businesses/:businessId/money/:entryId" element={<MoneyEntryPage />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="contacts" element={<ContactsPage />} />
            <Route path="contacts/new" element={<NewContactPage />} />
            <Route path="contacts/:space/:contactId" element={<ContactPage />} />
            <Route path="quick-log" element={<QuickLogsPage />} />
            <Route path="quick-log/new" element={<NewQuickLogPage />} />
            <Route path="quick-log/:space/:quickLogId" element={<QuickLogPage />} />
            <Route path="quick-log/:space/:quickLogId/convert/:target" element={<ConvertQuickLogPage />} />
            <Route path="decisions" element={<DecisionsPage />} />
            <Route path="businesses/:businessId/pipelines/:pipelineId" element={<PipelineEditorPage />} />
            <Route path="shipments" element={<ShipmentsPage />} />
            <Route path="shipments/new" element={<NewShipmentPage />} />
            <Route path="businesses/:businessId/shipments/:shipmentId" element={<ShipmentPage />} />
            <Route path="purchase-orders" element={<PurchaseOrdersPage />} />
            <Route path="purchase-orders/new" element={<NewPurchaseOrderPage />} />
            <Route path="businesses/:businessId/purchase-orders/:orderId" element={<PurchaseOrderPage />} />
            <Route path="units" element={<UnitsPage />} />
            <Route path="units/new" element={<NewUnitPage />} />
            <Route path="units/bulk" element={<BulkUnitsPage />} />
            <Route path="businesses/:businessId/units/:unitId" element={<UnitPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </ConfirmProvider>
    </QueryClientProvider>
  );
}
