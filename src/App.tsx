import { BrowserRouter, Routes, Route, Outlet, Link, Navigate } from 'react-router';
import { Firestore } from 'firebase/firestore';
import { Auth } from 'firebase/auth';
import LandingPage from './posts';
import { useAuth } from './firestore-utils/auth-context';
import Post from './post';
import ComposePost from './compose-post';
import ComposeReply from './compose-reply';
import EnvironmentBanner from './environment-banner';
import About from './about';
import Privacy from './privacy';
import Terms from './terms';
import NavigationBar from './navigation-bar';
import Login from './login';
import Signup from './signup';
import Profile from './profile';
import InfraSetup from './infra-setup';

import { Dashboard, Tasks } from './template';
import AdminPanel from './admin/AdminPanel';
import { NotificationProvider } from './firestore-utils/notification-context';
import { RequireAuth, RedirectIfAuthed } from './components/ProtectedRoute';
import { StagingGate } from './guardrails/StagingGate';
import { GITHUB_REPO_URL } from './legal-urls';

const needsBannerOffset =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' ||
   window.location.hostname === '127.0.0.1' ||
   window.location.hostname.includes('staging'));

const isAppMode = import.meta.env.VITE_APP_MODE === 'true';
const appName = import.meta.env.VITE_APP_NAME || (isAppMode ? 'SecureAgentBase' : 'Your App');

interface RootLayoutProps {
  db: Firestore;
}

const RootLayout: React.FC<RootLayoutProps> = ({ db }) => {
  return (
    <>
      <EnvironmentBanner />
      <NavigationBar db={db} />
      <div className={`${needsBannerOffset ? 'pt-24' : 'pt-16'} min-h-[calc(100vh-10rem)]`}>
        <Outlet />
      </div>
      <footer className="border-t border-[#C8D4E0] mt-8">
        <div className="max-w-6xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-[#57534E]">
          <span>{appName} &middot; Anthony Kallhoff</span>
          <nav className="flex items-center space-x-4">
            <Link to="/privacy" className="hover:text-[#0F766E]">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-[#0F766E]">Terms of Service</Link>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-[#0F766E]">GitHub</a>
          </nav>
        </div>
      </footer>
    </>
  );
};

// Standalone layout — same chrome as RootLayout but wraps children directly
// (no Outlet) so routes outside the StagingGate layout can use it.
const StandaloneLayout: React.FC<RootLayoutProps & { children: React.ReactNode }> = ({ db, children }) => {
  return (
    <>
      <EnvironmentBanner />
      <NavigationBar db={db} />
      <div className={`${needsBannerOffset ? 'pt-24' : 'pt-16'} min-h-[calc(100vh-10rem)]`}>
        {children}
      </div>
      <footer className="border-t border-[#C8D4E0] mt-8">
        <div className="max-w-6xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm text-[#57534E]">
          <span>{appName} &middot; Anthony Kallhoff</span>
          <nav className="flex items-center space-x-4">
            <Link to="/privacy" className="hover:text-[#0F766E]">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-[#0F766E]">Terms of Service</Link>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="hover:text-[#0F766E]">GitHub</a>
          </nav>
        </div>
      </footer>
    </>
  );
};

const HomePage: React.FC = () => {
  const { loading } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }
  
  if (isAppMode) {
    return <LandingPage />;
  }
  return <Dashboard />;
};

interface AppProps {
  db: Firestore;
  auth: Auth;
}

const App: React.FC<AppProps> = ({ db }) => {
  return (
    <NotificationProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<RedirectIfAuthed><Login /></RedirectIfAuthed>} />
          <Route path="/signup" element={<RedirectIfAuthed><Signup /></RedirectIfAuthed>} />
          <Route element={<StagingGate><RootLayout db={db} /></StagingGate>}>
            <Route path="/" element={<HomePage />} />
            {isAppMode ? (
              <>
                {/* The template repo (this deployment) must not accept user
                    posts. Posts are a feature of the apps users copy from the
                    template — so they live in template mode instead. */}
                <Route path="/post" element={<Navigate to="/" replace />} />
                <Route path="/compose-post" element={<Navigate to="/" replace />} />
                <Route path="/compose-reply" element={<Navigate to="/" replace />} />
              </>
            ) : (
              <>
                {/* Copied apps (template mode) get the posts feature:
                    create a post, view it, reply. */}
                <Route path="/post" element={<Post db={db}/>} />
                <Route path="/compose-post" element={<RequireAuth><ComposePost db={db} /></RequireAuth>} />
                <Route path="/compose-reply" element={<RequireAuth><ComposeReply db={db} /></RequireAuth>} />
              </>
            )}
            <Route path="/about" element={<About/>} />
          <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/profile" element={<RequireAuth><Profile db={db} /></RequireAuth>} />
            <Route path="/tasks" element={<RequireAuth><Tasks db={db} /></RequireAuth>} />
            <Route path="/preview" element={<Dashboard />} />
          </Route>
          {/* Infra-setup lives outside StagingGate — it doesn't require
              Firebase auth (works via localStorage fallback) and the wizard
              operator needs unconditional access during setup. */}
          {isAppMode && (
            <Route path="/infra-setup" element={
              <StandaloneLayout db={db}>
                <InfraSetup />
              </StandaloneLayout>
            } />
          )}
          <Route path="/admin" element={<StagingGate><AdminPanel db={db} /></StagingGate>} />
          <Route path="/admin/feature-flags" element={<StagingGate><AdminPanel db={db} /></StagingGate>} />
          <Route path="/admin/limits" element={<StagingGate><AdminPanel db={db} /></StagingGate>} />
        </Routes>
      </BrowserRouter>
    </NotificationProvider>
  );
};

export default App;
