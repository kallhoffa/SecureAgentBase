import { useNavigate, NavigateFunction, Link, useLocation } from 'react-router';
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
  const location = useLocation();
  // The environment banner (staging/localhost) is a 32px fixed strip at top-0.
  // When it's present, the nav sits below it; otherwise flush with the viewport.
  const needsBannerOffset =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
     window.location.hostname === '127.0.0.1' ||
     window.location.hostname.includes('staging'));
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
    // The sign rail: a steel strip bolted to the top of the workshop wall.
    // It holds the labels (nav links) and the sign-out clipboard (auth).
    // The screws at each end say: permanent infrastructure, part of the building.
    <nav className={`rail-texture border-b-2 border-[#C8D4E0] fixed w-full ${needsBannerOffset ? 'top-8' : 'top-0'} z-50 shadow-sm`}>
      {/* Rail mounting screws: left and right edges */}
      <div className="max-w-6xl mx-auto px-4">
        <div className="relative flex items-center justify-between h-14">
          <span className="screw-rail" style={{ top: '50%', left: '8px', transform: 'translateY(-50%)' }}></span>

          <Link to="/" className="flex items-center min-w-0 ml-6">
            <h1 className="text-lg sm:text-xl font-bold text-[#1C1917] truncate tracking-tight">
              {appName}
              {isAppMode && (
                <span className="etch ml-2 hidden sm:inline text-[10px] font-mono font-normal">
                  v{(import.meta.env.VITE_APP_VERSION || '0.1.0').replace(/^v/, '')}
                </span>
              )}
            </h1>
          </Link>

          {/* Rail labels: the tool-bin tags hanging on the steel strip.
              xs shows essentials only; sm+ gets the full set. */}
          <div className="flex items-center justify-end space-x-3 sm:space-x-5 mr-6">
            {isAppMode ? (
              <Link to="/infra-setup" className="text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5">
                Deploy
              </Link>
            ) : user && (
              <Link to="/tasks" className="text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5">
                Tasks
              </Link>
            )}
            {isAdmin && (
              <Link to="/admin" className="hidden sm:inline text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5">
                Admin
              </Link>
            )}
            <Link to="/about" className="hidden sm:inline text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5">
              About
            </Link>
            {user ? (
              <>
                <button
                  onClick={() => navigate('/profile')}
                  className="hidden sm:inline text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5"
                >
                  Profile
                </button>
                <button
                  onClick={handleLogout}
                  className="text-sm font-medium text-[#57534E] hover:text-[#0F766E] border-b-2 border-transparent hover:border-[#0F766E] transition-colors pb-0.5"
                >
                  Logout
                </button>
              </>
            ) : location.pathname === '/' ? (
              /* Landing page: GitHub link instead of auth buttons — the
                 landing page sells the product; auth lives inside the wizard. */
              <a
                href="https://github.com/kallhoffa/SecureAgentBase"
                target="_blank"
                rel="noopener noreferrer"
                className="border border-[#0F766E] text-[#0F766E] hover:bg-[#0F766E] hover:text-white px-3 py-1.5 rounded-sm text-sm font-medium transition-colors"
              >
                GitHub
              </a>
            ) : (
              <>
                <button
                  onClick={() => navigate(`/login?returnUrl=${encodeURIComponent(window.location.pathname)}`)}
                  className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-3 py-1.5 sm:px-4 sm:py-1.5 rounded-sm text-sm font-medium transition-colors"
                >
                  Sign In
                </button>
                <button
                  onClick={() => navigate(`/signup?returnUrl=${encodeURIComponent(window.location.pathname)}`)}
                  className="hidden sm:inline-block border border-[#0F766E] text-[#0F766E] hover:bg-[#0F766E] hover:text-white px-4 py-1.5 rounded-sm text-sm font-medium transition-colors"
                >
                  Sign Up
                </button>
              </>
            )}
          </div>

          <span className="screw-rail" style={{ top: '50%', right: '8px', transform: 'translateY(-50%)' }}></span>
        </div>
      </div>
    </nav>
  );
};

export default NavigationBar;
