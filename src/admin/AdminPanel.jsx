import { Link, useLocation, useNavigate } from 'react-router';
import { Shield, Flag, Gauge, ArrowLeft } from 'lucide-react';
import { useAuth } from '../firestore-utils/auth-context';
import { useIsAdmin } from './useIsAdmin';
import FeatureFlags from './FeatureFlags';
import Limits from './Limits';

const SidebarLink = ({ to, icon: Icon, label, current }) => (
  <Link
    to={to}
    className={`flex items-center gap-2 px-4 py-2 rounded-sm text-sm font-medium ${
      current === to
        ? 'bg-[#F0EEE8] text-[#0F766E]'
        : 'text-[#57534E] hover:bg-[#F0EEE8]'
    }`}
  >
    <Icon size={18} />
    {label}
  </Link>
);

const DashboardHome = () => (
  <div className="bg-[#FAF9F6] rounded-xl shadow-sm p-6">
    <h2 className="text-lg font-semibold text-[#1C1917] mb-4">Admin Dashboard</h2>
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="bg-[#FAF9F6] rounded-sm p-4">
        <Flag size={24} className="text-[#0F766E] mb-2" />
        <h3 className="font-medium text-[#1C1917]">Feature Flags</h3>
        <p className="text-sm text-[#57534E] mt-1">Manage feature toggles for the app.</p>
      </div>
      <div className="bg-[#FAF9F6] rounded-sm p-4">
        <Shield size={24} className="text-[#0F766E] mb-2" />
        <h3 className="font-medium text-[#1C1917]">Rate Limits</h3>
        <p className="text-sm text-[#57534E] mt-1">View and configure rate limits.</p>
      </div>
      <div className="bg-[#FAF9F6] rounded-sm p-4">
        <Gauge size={24} className="text-[#0F766E] mb-2" />
        <h3 className="font-medium text-[#1C1917]">Budget</h3>
        <p className="text-sm text-[#57534E] mt-1">Monitor GCP budget thresholds.</p>
      </div>
    </div>
  </div>
);

const AdminPanel = ({ db }) => {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, checking } = useIsAdmin(db);
  const location = useLocation();
  const navigate = useNavigate();

  if (authLoading || checking) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0F766E]" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Shield size={48} className="mx-auto text-[#A8A29E] mb-4" />
          <h1 className="text-xl font-bold text-[#1C1917] mb-2">Admin Panel</h1>
          <p className="text-[#57534E]">Sign in to access the admin panel.</p>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center max-w-md">
          <Shield size={48} className="mx-auto text-red-300 mb-4" />
          <h1 className="text-xl font-bold text-[#1C1917] mb-2">Access Denied</h1>
          <p className="text-[#57534E] mb-4">You do not have admin privileges for this app.</p>
          {user && (
            <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-4 text-left text-sm">
              <p className="font-medium text-[#1C1917] mb-2">To grant yourself admin access:</p>
              <ol className="list-decimal list-inside space-y-1 text-[#57534E]">
                <li>Open your <span className="font-mono text-xs bg-[#F0EEE8] px-1 py-0.5 rounded">admins</span> collection</li>
                <li>Create a new document with ID <span className="font-mono text-xs bg-[#F0EEE8] px-1 py-0.5 rounded">{user.uid}</span></li>
                <li>Set any field (e.g. <span className="font-mono text-xs bg-[#F0EEE8] px-1 py-0.5 rounded">role: "admin"</span>)</li>
                <li>Refresh this page</li>
              </ol>
              <a
                href={`https://console.firebase.google.com/project/${import.meta.env.VITE_FIREBASE_PROJECT_ID || ''}/firestore/data/admins/${user.uid}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 mt-3 text-[#0F766E] hover:text-[#0D5F59] text-sm font-medium"
              >
                Open Firestore Console →
              </a>
            </div>
          )}
        </div>
      </div>
    );
  }

  const section = location.pathname.split('/admin')[1]?.replace(/^\//, '') || 'dashboard';

  const sidebarTabs = [
    { path: '/admin', icon: Gauge, label: 'Dashboard' },
    { path: '/admin/feature-flags', icon: Flag, label: 'Feature Flags' },
    { path: '/admin/limits', icon: Shield, label: 'Limits' },
  ];

  return (
    <div className="min-h-screen bg-[#F0EEE8]">
      <div className="max-w-6xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <Shield className="text-[#0F766E]" size={28} />
            <div>
              <h1 className="text-2xl font-bold text-[#1C1917]">Admin Panel</h1>
              <p className="text-sm text-[#57534E]">{user.email}</p>
            </div>
          </div>
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-1 text-sm text-[#57534E] hover:text-[#57534E]"
          >
            <ArrowLeft size={16} />
            Back to app
          </button>
        </div>

        <div className="flex gap-6">
          <nav className="w-48 flex-shrink-0 space-y-1">
            {sidebarTabs.map((tab) => (
              <SidebarLink
                key={tab.path}
                to={tab.path}
                icon={tab.icon}
                label={tab.label}
                current={location.pathname}
              />
            ))}
          </nav>

          <div className="flex-1">
            {section === 'feature-flags' && <FeatureFlags db={db} />}
            {section === 'limits' && <Limits db={db} />}
            {section === 'dashboard' && <DashboardHome />}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminPanel;
