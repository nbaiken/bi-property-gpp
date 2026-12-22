import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MantineProvider } from "@mantine/core";
import { DatesProvider } from "@mantine/dates";
import { ModalsProvider } from "@mantine/modals";
import { Notifications } from "@mantine/notifications";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

// Mantine styles — import order matters (core first, then add-on packages).
import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import "@mantine/notifications/styles.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./styles.css";

import App from "./App";
import { theme } from "./theme";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAdmin, RequireAuth } from "./auth/RequireAuth";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import UsersPage from "./pages/UsersPage";
import WorkspacePage from "./pages/WorkspacePage";
import MyTasksPage from "./pages/MyTasksPage";
import ProjectsPage from "./pages/ProjectsPage";
import NewProjectPage from "./pages/NewProjectPage";
import ProjectPage from "./pages/ProjectPage";
import NotificationsPage from "./pages/NotificationsPage";
import TiersPage from "./pages/TiersPage";
import SalesNorthPage from "./pages/SalesNorthPage";
import RegulationsPage from "./pages/RegulationsPage";
import RegulationPage from "./pages/RegulationPage";
import TypesPage from "./pages/admin/TypesPage";
import TypeEditorPage from "./pages/admin/TypeEditorPage";
import TemplatesPage from "./pages/admin/TemplatesPage";
import TemplateEditorPage from "./pages/admin/TemplateEditorPage";
import DictionariesPage from "./pages/admin/DictionariesPage";
import CalendarPage from "./pages/admin/CalendarPage";
import AuditPage from "./pages/admin/AuditPage";
import TierAccessPage from "./pages/admin/TierAccessPage";
import RolesPage from "./pages/admin/RolesPage";
import PriorityPage from "./pages/admin/PriorityPage";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="light" forceColorScheme="light">
      <DatesProvider settings={{ locale: "ru", firstDayOfWeek: 1 }}>
        <ModalsProvider labels={{ confirm: "Да", cancel: "Отмена" }}>
          <Notifications />
          <BrowserRouter>
            <AuthProvider>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route element={<RequireAuth />}>
                  <Route element={<App />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="workspace" element={<WorkspacePage />} />
                    <Route path="my-tasks" element={<MyTasksPage />} />
                    <Route path="projects" element={<ProjectsPage />} />
                    <Route path="projects/new" element={<NewProjectPage />} />
                    <Route path="projects/:id" element={<ProjectPage />} />
                    <Route path="notifications" element={<NotificationsPage />} />
                    <Route path="tiers" element={<TiersPage />} />
                    <Route path="sales-north" element={<SalesNorthPage />} />
                    <Route path="regulations" element={<RegulationsPage />} />
                    <Route path="regulations/:slug" element={<RegulationPage />} />
                    <Route path="admin/audit" element={<AuditPage />} />
                    <Route path="admin/priority" element={<PriorityPage />} />
                    <Route element={<RequireAdmin />}>
                      <Route path="admin/users" element={<UsersPage />} />
                      <Route path="admin/types" element={<TypesPage />} />
                      <Route path="admin/types/:id" element={<TypeEditorPage />} />
                      <Route path="admin/templates" element={<TemplatesPage />} />
                      <Route path="admin/templates/:id" element={<TemplateEditorPage />} />
                      <Route path="admin/dictionaries" element={<DictionariesPage />} />
                      <Route path="admin/calendar" element={<CalendarPage />} />
                      <Route path="admin/tiers" element={<TierAccessPage />} />
                      <Route path="admin/roles" element={<RolesPage />} />
                    </Route>
                  </Route>
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </AuthProvider>
          </BrowserRouter>
        </ModalsProvider>
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
