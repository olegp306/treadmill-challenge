import { Routes, Route, Navigate } from 'react-router-dom';
import WelcomePage from '../pages/WelcomePage';
import RegistrationPage from '../pages/RegistrationPage';
import StartRunningPage from '../pages/StartRunningPage';
import LeaderboardPage from '../pages/LeaderboardPage';
import BigScreenPage from '../pages/BigScreenPage';
import KnockoutDashboardPage from '../pages/KnockoutDashboardPage';
import ResultPage from '../pages/ResultPage';
import Main from '../pages/Main';
import RunSelectionPage from '../pages/RunSelectionPage';
import RunQueuePage from '../pages/RunQueuePage';
import RunReadyPage from '../pages/RunReadyPage';
import RunPreparePage from '../pages/RunPreparePage';
import RunQueueBusyPage from '../pages/RunQueueBusyPage';
import RunQueuePositionIntroPage from '../pages/RunQueuePositionIntroPage';
import RunLeaveQueueConfirmPage from '../pages/RunLeaveQueueConfirmPage';
import DemoRunPage from '../pages/DemoRunPage';
import AdminCompetitionPage from '../pages/admin/AdminCompetitionPage';
import AdminArchivePage from '../pages/admin/AdminArchivePage';
import AdminSettingsPage from '../pages/admin/AdminSettingsPage';
import AdminEventsPage from '../pages/admin/AdminEventsPage';
import ManagerPanelPage from '../pages/manager/ManagerPanelPage';
import { RequireAdmin } from '../features/admin/RequireAdmin';
import { GodAdminRoute } from '../features/admin/GodAdminRoute';
import TdWaitingLeaderboardPage from '../pages/td/TdWaitingLeaderboardPage';
import TdResultLeaderboardPage from '../pages/td/TdResultLeaderboardPage';
import QueueControlPage from '../pages/dev/QueueControlPage';
import QueueFullPage from '../pages/QueueFullPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Main />} />
      <Route path="/welcome" element={<WelcomePage />} />
      <Route path="/register" element={<RegistrationPage />} />
      <Route path="/register/queue-full" element={<QueueFullPage />} />
      <Route path="/start" element={<StartRunningPage />} />
      <Route path="/leaderboard" element={<LeaderboardPage />} />
      <Route path="/leaderboard/screen" element={<BigScreenPage />} />
      <Route path="/leaderboard/screen/clean" element={<BigScreenPage clean />} />
      <Route path="/leaderboard/knockout" element={<KnockoutDashboardPage />} />
      <Route path="/result" element={<ResultPage />} />
      <Route path="/run-select" element={<RunSelectionPage />} />
      <Route path="/run/queue/position" element={<RunQueuePositionIntroPage />} />
      <Route path="/run/queue" element={<RunQueuePage />} />
      <Route path="/run/ready" element={<RunReadyPage />} />
      <Route path="/run/prepare" element={<RunPreparePage />} />
      <Route path="/run/queue-busy" element={<RunQueueBusyPage />} />
      <Route path="/run/leave-queue" element={<RunLeaveQueueConfirmPage />} />
      <Route path="/run/demo" element={<DemoRunPage />} />
      <Route path="/run/waiting" element={<Navigate to="/run/queue" replace />} />
      <Route path="/td/leaderboard/waiting" element={<TdWaitingLeaderboardPage />} />
      <Route path="/td/leaderboard/result" element={<TdResultLeaderboardPage />} />
      <Route path="/dev/queue-control" element={<QueueControlPage />} />
      <Route
        path="/manager"
        element={
          <RequireAdmin>
            <ManagerPanelPage />
          </RequireAdmin>
        }
      />
      <Route
        path="/admin"
        element={
          <GodAdminRoute>
            <ManagerPanelPage mode="admin" />
          </GodAdminRoute>
        }
      />
      <Route
        path="/admin/competition/:id"
        element={
          <GodAdminRoute>
            <AdminCompetitionPage />
          </GodAdminRoute>
        }
      />
      <Route
        path="/admin/archive"
        element={
          <GodAdminRoute>
            <AdminArchivePage />
          </GodAdminRoute>
        }
      />
      <Route
        path="/admin/settings"
        element={
          <GodAdminRoute>
            <AdminSettingsPage />
          </GodAdminRoute>
        }
      />
      <Route
        path="/admin/events"
        element={
          <GodAdminRoute>
            <AdminEventsPage />
          </GodAdminRoute>
        }
      />
    </Routes>
  );
}
