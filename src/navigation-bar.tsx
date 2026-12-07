import { LogOut, User, CheckSquare } from 'lucide-react';
import { useNavigate, NavigateFunction, Link } from 'react-router';
import { useAuth } from './firestore-utils/auth-context';
import { useNotification } from './firestore-utils/notification-context';
import { useIsAdmin } from './admin/useIsAdmin';
import { Firestore } from 'firebase/firestore';

const isAppMode = import.meta.env.VITE_APP_MODE === 'true';
const appName = import.meta.env.VITE_APP_NAME || (isAppMode ? 'SecureAgentBase' : 'Your App');

interface NavigationBarProps {
  navigate?: NavigateFunction;
  db?: Firestore;
}

const NavigationBar: React.FC<NavigationBarProps> = ({ navigate: navigationOverride, db }) => {
  const defaultNavigate = useNavigate();
  const navigate = navigationOverride || defaultNavigate;
  const { user, logout } = useAuth();
  const { addNotification } = useNotification();
  const { isAdmin } = useIsAdmin(db);

  const handleLogout = async (): Promise<void> => {
    try {
      await logout();
    } catch (error) {
      addNotification('Logout failed: ' + (error as Error).message, 'error');
    }
  };

  return (
    <nav className="bg-[#FAF9F6] border-b border-[#C8D4E0] fixed w-full top-8 z-50">
      <div className="max-w-6xl mx-auto px-4">
        <div className="flex items-center justify-between h-16">
          <Link to="/" className="flex items-center min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-[#1C1917] truncate">
              {appName}
              {isAppMode && (
                <span className="ml-2 hidden sm:inline text-xs font-medium text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">{import.meta.env.VITE_APP_VERSION || 'v0.1.0'}</span>
              )}
            </h1>
          </Link>

          {/* No flex-wrap: wrapping inside the fixed h-16 bar pushed rows off-screen
              on phones (Deploy at top:-12px, About under the env banner). Instead,
              xs shows the essentials only; sm+ gets the full set. */}
          <div className="flex items-center justify-end space-x-2 sm:space-x-4">
            {isAppMode ? (
              <Link to="/infra-setup" className="text-[#57534E] hover:text-[#0F766E] text-sm font-medium">
                Deploy
              </Link>
            ) : user && (
              <Link to="/tasks" className="text-[#57534E] hover:text-[#0F766E] text-sm font-medium flex items-center gap-1">
                <CheckSquare size={16} />
                Tasks
              </Link>
            )}
            {isAdmin && (
              <Link to="/admin" className="hidden sm:inline text-gray-600 hover:text-[#0F766E] text-sm font-medium flex items-center gap-1">
                Admin
              </Link>
            )}
            <Link to="/about" className="hidden sm:inline text-[#57534E] hover:text-[#0F766E] text-sm font-medium">
              About
            </Link>
            {user ? (
              <>
                <button
                  onClick={() => navigate('/profile')}
                  className="hidden sm:flex items-center space-x-1 text-[#57534E] hover:text-[#0F766E] text-sm font-medium"
                >
                  <User size={16} />
                  <span>Profile</span>
                </button>
                <button
                  onClick={handleLogout}
                  className="flex items-center space-x-1 text-[#57534E] hover:text-[#0F766E] text-sm font-medium"
                >
                  <LogOut size={16} />
                  <span>Logout</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => navigate(`/login?returnUrl=${encodeURIComponent(window.location.pathname)}`)}
                  className="bg-blue-600 text-white px-3 py-1.5 sm:px-4 sm:py-2 rounded-full text-sm font-medium hover:bg-blue-700"
                >
                  Sign In
                </button>
                <button
                  onClick={() => navigate(`/signup?returnUrl=${encodeURIComponent(window.location.pathname)}`)}
                  className="hidden sm:inline-block bg-blue-600 text-white px-4 py-2 rounded-full text-sm font-medium hover:bg-blue-700"
                >
                  Sign Up
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
};

export default NavigationBar;
