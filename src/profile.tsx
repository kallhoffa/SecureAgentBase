import { useState, useEffect } from 'react';
import { useAuth } from './firestore-utils/auth-context';
import { useNavigate } from 'react-router';
import { useNotification } from './firestore-utils/notification-context';
import { getUserPreferences, setUserBetaPreference } from './firestore-utils/user-preferences';
import { Shield, ExternalLink, Loader2 } from 'lucide-react';
import { Firestore } from 'firebase/firestore';

interface ProfileProps {
  db: Firestore;
}

const Profile: React.FC<ProfileProps> = ({ db }) => {
  const { user, logout, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { addNotification } = useNotification();
  const [betaEnabled, setBetaEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loadPreferences = async (): Promise<void> => {
      if (user) {
        try {
          const prefs = await getUserPreferences(db, user.uid);
          setBetaEnabled(prefs.beta_enabled || false);
        } catch (error) {
          console.error('Error loading preferences:', error);
        }
      }
      setLoading(false);
    };

    loadPreferences();
  }, [db, user]);

  if (authLoading || loading) {
    return (
      <div className="max-w-2xl mx-auto p-6">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="animate-spin text-[#0F766E]" size={48} />
        </div>
      </div>
    );
  }

  const handleToggleBeta = async (): Promise<void> => {
    if (!user) return;
    
    setSaving(true);
    try {
      const newValue = !betaEnabled;
      await setUserBetaPreference(db, user.uid, newValue);
      setBetaEnabled(newValue);
      localStorage.setItem(`beta_enabled_${user.uid}`, newValue ? 'true' : 'false');
    } catch (error) {
      console.error('Error updating beta preference:', error);
      addNotification('Failed to update beta preference', 'error');
    }
    setSaving(false);
  };

  const handleLogout = async (): Promise<void> => {
    try {
      await logout();
      navigate('/');
    } catch (error) {
      addNotification('Logout failed: ' + (error as Error).message, 'error');
    }
  };

  return (
    <div className="max-w-2xl mx-auto p-6">
      <h1 className="text-2xl font-bold mb-6">Profile</h1>
      
      <div className="bg-[#FAF9F6] rounded-sm shadow p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Account</h2>
        <p className="text-[#57534E] mb-2">
          <span className="font-medium">Email:</span> {user?.email}
        </p>
      </div>

      <div className="bg-[#FAF9F6] rounded-sm shadow p-6">
        <h2 className="text-lg font-semibold mb-4">Beta Program</h2>
        <p className="text-[#57534E] mb-4">
          Join the beta program to get early access to new features.
        </p>
        
        <div className="flex items-center justify-between">
          <span className="font-medium">
            {betaEnabled ? 'Beta Enabled' : 'Join Beta'}
          </span>
          <button
            onClick={handleToggleBeta}
            disabled={saving || loading}
            className={`px-4 py-2 rounded-full font-medium transition-colors ${
              betaEnabled
                ? 'bg-green-600 text-white hover:bg-green-700'
                : 'bg-[#0F766E] text-white hover:bg-[#0D5F59]'
            } disabled:opacity-50`}
          >
            {saving ? 'Saving...' : betaEnabled ? 'Enabled' : 'Enable'}
          </button>
        </div>
      </div>


      <div className="bg-[#FAF9F6] rounded-sm shadow p-6">
        <div className="flex items-center gap-3 mb-4">
          <Shield className="text-[#0F766E]" size={24} />
          <h2 className="text-lg font-semibold">Infrastructure</h2>
        </div>
        <p className="text-[#57534E] mb-4">
          Connect your GCP project and GitHub to enable autonomous deployments.
        </p>
        <button
          onClick={() => navigate('/infra-setup')}
          className="bg-[#0F766E] text-white px-4 py-2 rounded-sm font-medium hover:bg-[#0D5F59] flex items-center gap-2"
        >
          <ExternalLink size={18} />
          Configure Infrastructure
        </button>
      </div>

      <div className="mt-6">
        <button
          onClick={handleLogout}
          className="text-red-600 hover:text-red-700 font-medium"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
};

export default Profile;
