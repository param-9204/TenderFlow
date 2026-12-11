import * as React from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '@/app/AppLayout';
import { RequireAuth, RequirePermission } from '@/app/auth';
import { RouteError } from '@/app/RouteError';
import type { Action, ModuleKey } from '@/lib/permissions';
import { ChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from '@/features/auth/AuthPages';

// Route-level code splitting: each page group loads on first visit.
const DashboardPage = React.lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const UsersPage = React.lazy(() => import('@/features/users/UsersPage').then((m) => ({ default: m.UsersPage })));
const UserDetailPage = React.lazy(() => import('@/features/users/UserDetailPage').then((m) => ({ default: m.UserDetailPage })));
const TenderListPage = React.lazy(() => import('@/features/tenders/TenderListPage').then((m) => ({ default: m.TenderListPage })));
const TenderFormPage = React.lazy(() => import('@/features/tenders/TenderFormPage').then((m) => ({ default: m.TenderFormPage })));
const TenderWorkspacePage = React.lazy(() => import('@/features/tenders/TenderWorkspacePage').then((m) => ({ default: m.TenderWorkspacePage })));
const SettingsPage = React.lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AuditPage = React.lazy(() => import('@/features/audit/AuditPage').then((m) => ({ default: m.AuditPage })));
const FileViewerPage = React.lazy(() => import('@/features/documents/FileViewerPage').then((m) => ({ default: m.FileViewerPage })));

const guard = (module: ModuleKey, el: React.ReactNode, action: Action = 'read') => (
  <RequirePermission module={module} action={action}>{el}</RequirePermission>
);

export const router = createBrowserRouter([
  {
    // Catches anything that escapes the inner boundary (auth pages, layout).
    errorElement: <RouteError />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/change-password', element: <ChangePasswordPage /> },
          // Full-page file viewer, opened in its own tab (no app chrome). Access is checked server-side per file.
          {
            path: '/files/:versionId',
            errorElement: <RouteError />,
            element: <React.Suspense fallback={null}><FileViewerPage /></React.Suspense>,
          },
          {
            element: <AppLayout />,
            children: [
              {
                // Page crashes render inside the layout so navigation stays usable.
                errorElement: <RouteError />,
                children: [
                  { path: '/', element: guard('dashboard', <DashboardPage />) },
                  { path: '/tenders', element: guard('tenders', <TenderListPage />) },
                  { path: '/tenders/new', element: guard('tenders', <TenderFormPage />, 'create') },
                  { path: '/tenders/:id/edit', element: guard('tenders', <TenderFormPage />, 'update') },
                  { path: '/tenders/:id/:tab?', element: guard('tenders', <TenderWorkspacePage />) },
                  { path: '/users', element: guard('users', <UsersPage />) },
                  { path: '/users/:id', element: guard('users', <UserDetailPage />) },
                  { path: '/settings', element: guard('settings', <SettingsPage />) },
                  { path: '/audit', element: guard('audit_logs', <AuditPage />) },
                  { path: '*', element: <Navigate to="/" replace /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
