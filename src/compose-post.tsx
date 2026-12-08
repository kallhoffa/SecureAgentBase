import { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from './firestore-utils/auth-context';
import { createPost } from './firestore-utils/post-storage';
import { useRateLimit } from './guardrails/useRateLimit';
import { Firestore } from 'firebase/firestore';

interface ComposePostProps {
  db: Firestore;
}

const ComposePost: React.FC<ComposePostProps> = ({ db }) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { user } = useAuth();
  const navigate = useNavigate();
  const rateLimit = useRateLimit('create-post', 10);

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();

    if (!rateLimit.check()) {
      setError(`Rate limit. Try again in ${Math.ceil(rateLimit.resetIn / 1000)}s.`);
      return;
    }

    if (!title.trim() || !content.trim()) {
      setError('Title and content are required');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const postId = await createPost(db, {
        title: title.trim(),
        content: content.trim(),
        authorId: user!.uid,
        authorName: user!.email || 'Anonymous',
      }, user!.uid);

      navigate(`/post?id=${postId}`);
    } catch (err) {
      console.error('Error creating post:', err);
      setError('Failed to create post. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen graph-paper flex items-center justify-center">
        <div className="text-center">
          <p className="text-[#57534E] mb-4">Please sign in to create a post.</p>
          <button
            onClick={() => navigate('/login')}
            className="bg-[#0F766E] text-white px-6 py-3 rounded-full font-medium hover:bg-[#0D5F59]"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen graph-paper">
      <div className="max-w-3xl mx-auto px-4 py-8">
        <button
          onClick={() => navigate('/')}
          className="text-[#0F766E] hover:text-[#0D5F59] mb-4"
        >
          ← Back to posts
        </button>

        <div className="bg-[#FAF9F6] rounded-sm shadow-sm p-8">
          <h1 className="text-2xl font-bold text-[#1C1917] mb-6">
            Create New Post
          </h1>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-sm p-4 mb-6">
              <p className="text-red-600">{error}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label 
                htmlFor="title" 
                className="block text-sm font-medium text-[#57534E] mb-2"
              >
                Title
              </label>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={500}
                className="w-full px-4 py-3 border border-[#C8D4E0] rounded-sm 
                         focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]
                         placeholder-gray-400"
                placeholder="What's your question or topic?"
              />
            </div>

            <div>
              <label 
                htmlFor="content" 
                className="block text-sm font-medium text-[#57534E] mb-2"
              >
                Content
              </label>
              <textarea
                id="content"
                rows={12}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
                className="w-full px-4 py-3 border border-[#C8D4E0] rounded-sm 
                         focus:ring-2 focus:ring-[#0F766E] focus:border-[#0F766E]
                         placeholder-gray-400 resize-y"
                placeholder="Provide more details..."
              />
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="text-[#57534E] hover:text-[#1C1917] font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className={`px-6 py-3 rounded-full text-white font-medium
                         ${isSubmitting 
                           ? 'bg-blue-400 cursor-not-allowed' 
                           : 'bg-[#0F766E] hover:bg-[#0D5F59]'
                         }`}
              >
                {isSubmitting ? 'Publishing...' : 'Publish Post'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ComposePost;
