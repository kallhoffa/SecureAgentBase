import { useNavigate } from 'react-router';
import { GITHUB_REPO_URL } from './legal-urls';

const LandingPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="graph-paper min-h-screen">
      <div className="max-w-5xl mx-auto px-4 pt-16 pb-8 sm:pt-24">
        {/* HERO: the makerspace welcome sign.
            One big headline. One subheadline. One focal product visual.
            No stacked paragraphs. No wall of text. ENERGY 2. */}

        <div className="text-center mb-12 sm:mb-16">
          {/* Brand: small, warm, above the fold */}
          <p className="text-sm font-semibold text-[#0F766E] mb-4">
            SecureAgentBase
          </p>

          {/* The headline: big and confident. This is the welcome sign. */}
          <h1 className="text-4xl sm:text-6xl font-bold text-[#1C1917] mb-4 leading-tight tracking-tight">
            Ship from your phone.
          </h1>

          {/* Subheadline: one line, the accent carries the confidence */}
          <p className="text-lg sm:text-xl text-[#57534E] mb-10">
            Agents build. The pipeline <span className="text-[#0F766E] font-semibold">proves it</span>. You ship.
          </p>

          {/* THE PRODUCT IN ACTION: the focal point. Large, warm dark panel
              sitting on the workbench. This is what makes someone stay. */}
          <div className="max-w-2xl mx-auto bg-[#1C1917] rounded-sm p-5 sm:p-6 text-left font-mono text-xs sm:text-sm shadow-lg border-2 border-[#3D3A36] mb-4">
            <div className="flex items-center gap-2 mb-3 text-[#A8A29E] text-[10px]">
              <span className="w-2 h-2 rounded-full bg-[#6EE7B7]"></span>
              <span>from your phone, in Discord</span>
            </div>
            <p className="text-[#E7E5E4] mb-4 break-words leading-relaxed">
              @agent Add Stripe webhook handling with idempotency keys, update the Firestore
              security rules for tenant isolation, and run the security scans before opening a
              staging PR.
            </p>
            <div className="space-y-1.5 text-[#6EE7B7] leading-relaxed border-t border-[#3D3A36] pt-3">
              <p><span className="text-[#A8A29E]">→</span> spec drafted, validated</p>
              <p><span className="text-[#A8A29E]">→</span> rules and handler, 40 tests pass</p>
              <p><span className="text-[#A8A29E]">→</span> scan clean, 0 findings</p>
              <p><span className="text-[#A8A29E]">→</span> staging PR open, your call</p>
            </div>
          </div>

          {/* The one-liner: what this IS, not a paragraph of explanation */}
          <p className="text-xs text-[#57534E] mb-12 sm:mb-16">
            Open source. Read the code before you trust it.
            {' '}<a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="text-[#0F766E] hover:underline">GitHub</a>
          </p>
        </div>

        {/* SETUP PATHS: two stations on the workbench.
            Now side-by-side, warm paper cards with visible grid borders. */}
        <div className="grid md:grid-cols-2 gap-6 mb-12 max-w-3xl mx-auto">
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <p className="text-[#0F766E] text-xs font-semibold mb-3">From the terminal</p>
            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">One-Command Bootstrap</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Your own GCP project, Firebase backend, and GitHub Actions pipeline.
              Credentials stay in your environment.
            </p>
            <div className="bg-[#1C1917] rounded-sm p-3 mb-3">
              <code className="text-[#6EE7B7] text-xs font-mono">
                <span className="text-[#57534E]">$</span> npm install -g secureagentbase<br/>
                <span className="text-[#57534E]">$</span> secureagentbase init
              </code>
            </div>
            <p className="text-[#57534E] text-xs">
              <code className="bg-[#F0EEE8] px-1 rounded">--project-id</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--billing-account</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--auto-sa</code>
            </p>
          </div>

          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <p className="text-[#0F766E] text-xs font-semibold mb-3">From the browser</p>
            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">Web Wizard</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              The same guided walkthrough connects GCP, GitHub, Firebase, and Discord.
              Short-lived session tokens, no stored keys.
            </p>
            <button
              onClick={() => navigate('/infra-setup')}
              className="bg-[#0F766E] hover:bg-[#0D5F59] text-white text-sm px-5 py-2.5 rounded-sm font-medium transition-colors self-start"
            >
              Launch Setup Wizard
            </button>
            <p className="text-xs text-[#57534E] mt-3">
              Works today. Google sign-in verification in progress.
            </p>
          </div>
        </div>

        {/* THE GUARANTEE: what makes this different. Three labeled drawers,
            text-only, readable. The promise is in the content, not the styling. */}
        <div className="grid md:grid-cols-3 gap-4 mb-12 max-w-4xl mx-auto">
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Command From Discord</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Bootstrap once, then run your dev loop from your phone.
              Dispatch specs, check results, approve merges.
            </p>
          </div>
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Proof Before Merge</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Agents never push straight to main. Every PR passes spec-first
              skills, tested rules, typecheck, and security scans.
            </p>
          </div>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5 block hover:border-[#0F766E] transition-colors"
          >
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Your Cloud, Your Keys</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              No proprietary sandboxes, no compute markups. The full stack
              runs in your own GCP account.
            </p>
            <p className="text-[#0F766E] text-sm mt-3 font-medium">View the source</p>
          </a>
        </div>

        {/* HOW IT WORKS: the safety poster. Numbered, plain, clear. */}
        <div className="max-w-2xl mx-auto bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8">
          <h2 className="text-xl font-bold text-center mb-6 text-[#1C1917]">How It Works</h2>
          <div className="space-y-4">
            {[
              ['Bootstrap the Pipeline', 'One command provisions your GCP VM, Firebase apps, and GitHub Actions gates in your own cloud.'],
              ['Message Your Agent', 'Send a task from your phone: "Add Stripe webhooks and isolate tenant reads in Firestore."'],
              ['Agents Build, the Pipeline Verifies', 'OpenCode agents draft a spec, implement behind guardrails, and open a PR that must pass tests, typecheck, and scans.'],
              ['Approve and Ship', 'Check the gates from Discord and merge to deploy staging. Tag a release for production.'],
            ].map(([title, body], i) => (
              <div key={i} className="flex items-start gap-4">
                <span className="text-[#0F766E] text-sm font-mono font-semibold w-6 flex-shrink-0">
                  {i + 1}.
                </span>
                <div>
                  <h3 className="font-semibold text-sm text-[#1C1917]">{title}</h3>
                  <p className="text-[#57534E] text-sm leading-relaxed">{body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LandingPage;
