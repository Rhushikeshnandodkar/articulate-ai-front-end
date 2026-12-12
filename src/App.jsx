import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { fetchUser } from './store/slices/authSlice';
import { ThemeProvider } from './contexts/ThemeContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Signup from './pages/Signup';
import RouteMeta from './components/RouteMeta';
import './App.css';

/* Everything except the landing, login and signup pages is downloaded only when it is opened. */
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const Subscriptions = lazy(() => import('./pages/Subscriptions'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Conversations = lazy(() => import('./pages/Conversations'));
const Profile = lazy(() => import('./pages/Profile'));
const ProfileSetup = lazy(() => import('./pages/ProfileSetup'));
const VoiceChat = lazy(() => import('./pages/VoiceChat'));
const TalkingAgent = lazy(() => import('./pages/TalkingAgent'));
const ConversationDetail = lazy(() => import('./pages/ConversationDetail'));
const Topics = lazy(() => import('./pages/Topics'));
const Spin = lazy(() => import('./pages/Spin'));
const Legal = lazy(() => import('./pages/Legal'));

/** Blank placeholder of full height while a page downloads, so nothing jumps when it appears. */
const PageFallback = () => <div style={{ minHeight: '100vh' }} aria-hidden />;

/** Start each page at the top instead of keeping the previous page's scroll. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function App() {
  const dispatch = useDispatch();
  const { access } = useSelector((state) => state.auth);

  useEffect(() => {
    if (access) {
      dispatch(fetchUser());
    }
  }, [dispatch, access]);

  return (
    <ThemeProvider>
    <BrowserRouter>
      <ScrollToTop />
      <RouteMeta />
      <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/terms" element={<Legal />} />
        <Route path="/privacy" element={<Legal />} />
        <Route path="/refund-policy" element={<Legal />} />
        <Route
          path="/subscriptions"
          element={
            <ProtectedRoute>
              <Subscriptions />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile-setup"
          element={
            <ProtectedRoute>
              <ProfileSetup />
            </ProtectedRoute>
          }
        />
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="topics" element={<Topics />} />
          <Route path="spin" element={<Spin />} />
          <Route path="conversations" element={<Conversations />} />
          <Route path="conversations/:id" element={<ConversationDetail />} />
          <Route path="profile" element={<Profile />} />
          <Route path="voice" element={<VoiceChat />} />
          <Route path="talking-agent" element={<TalkingAgent />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;
