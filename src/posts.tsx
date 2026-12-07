import { useNavigate } from 'react-router';
import { GITHUB_REPO_URL } from './legal-urls';

const LandingPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="graph-paper min-h-screen">
      <div className="max-w-4xl mx-auto px-4 pt-12 pb-8 sm:pt-16">
        {/* Hero: the workshop's welcome sign. Clean text on graph paper.
            The grid IS the visual interest. No gradient, no glow. */}
        <div className="text-center mb-10 sm:mb-12">
          <h1 className="text-4xl sm:text-5xl font-bold text-[#1C1917] mb-4">
            SecureAgentBase
          </h1>
          <p className="text-lg sm:text-xl text-[#57534E] mb-6 max-w-2xl mx-auto leading-relaxed">
            Ship from your phone. Trust the pipeline, not the prompt.
          </p>
          <p className="text-sm sm:text-base text-[#57534E] mb-8 sm:mb-10 max-w-2xl mx-auto leading-relaxed">
            Provision your own GCP, Firebase, and GitHub Actions factory in one command.
            Autonomous OpenCode agents write specs, run tests, and clear security scans
            before asking you to merge.
          </p>

          {/* Example dispatch: pinned to the workshop wall, not floating.
              Slightly rotated, warm dark panel — a chalkboard, not a glass card. */}
          <div className="max-w-xl mx-auto bg-[#1C1917] rounded-sm p-4 sm:p-5 text-left font-mono text-xs sm:text-sm shadow-sm border border-[#3D3A36] mb-6">
            <p className="text-[#A8A29E] text-[10px] mb-2">
              from your phone, in Discord
            </p>
            <p className="text-[#D4D4D4] mb-3 break-words leading-relaxed">
              @agent Add Stripe webhook handling with idempotency keys, update the Firestore
              security rules for tenant isolation, and run the security scans before opening a
              staging PR.
            </p>
            <div className="space-y-1 text-[#6EE7B7] leading-relaxed">
              <p>OK: spec drafted, validated against conventions</p>
              <p>OK: rules and webhook handler, 40 tests pass</p>
              <p>OK: scan and suite clean, 0 findings</p>
              <p>OK: staging PR open, your call to merge</p>
            </div>
          </div>

          <p className="text-xs text-[#57534E]">
            The agents do the work. The pipeline verifies it. You approve.
          </p>
        </div>

        {/* Setup paths: two stations on the workbench.
            No colored borders, no colored icon boxes. Just labeled drawers. */}
        <div className="grid md:grid-cols-2 gap-4 mb-10 sm:mb-12 max-w-3xl mx-auto">
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col">
            <p className="text-[#0F766E] text-xs font-semibold mb-2">Option A</p>
            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">One-Command Bootstrap</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Provision your own GCP project, Firebase backend, and GitHub Actions
              pipeline from the terminal. Credentials stay in your environment.
            </p>
            <div className="bg-[#1C1917] rounded-sm p-3 mb-3">
              <code className="text-[#6EE7B7] text-xs font-mono">
                <span className="text-[#57534E]">$</span> npm install -g secureagentbase<br/>
                <span className="text-[#57534E]">$</span> secureagentbase init
              </code>
            </div>
            <p className="text-[#57534E] text-xs">
              Flags: <code className="bg-[#F0EEE8] px-1 rounded">--project-id</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--billing-account</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--auto-sa</code>. Run{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--help</code> for all.
            </p>
          </div>

          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col">
            <p className="text-[#0F766E] text-xs font-semibold mb-2">Option B</p>
            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">Web Wizard</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Prefer a browser? The same guided walkthrough connects your GCP project,
              GitHub, Firebase, and Discord. Short-lived session tokens, no stored keys.
            </p>
            <button
              onClick={() => navigate('/infra-setup')}
              className="bg-[#0F766E] hover:bg-[#0D5F59] text-white text-sm px-4 py-2 rounded-sm font-medium transition-colors self-start"
            >
              Launch Setup Wizard
            </button>
            <p className="text-xs text-[#57534E] mt-3">
              Works today. Google sign-in verification in progress.
            </p>
          </div>
        </div>

        {/* Feature cards: labeled tool drawers.
            Same warm-paper card style, varied content length, no colored icons. */}
        <div className="grid md:grid-cols-3 gap-4 mb-10 sm:mb-12 max-w-4xl mx-auto">
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Command From Discord</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Bootstrap once, then run your dev loop from your phone. Dispatch specs,
              check test results, and approve staging merges in Discord.
            </p>
          </div>
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Proof Before Merge</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Agents never push straight to main. Every PR passes spec-first skills,
              validated Firestore writes, tested rules, typecheck, and security scans.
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
              No proprietary sandboxes, no compute markups. One command provisions the
              full stack in your own GCP account.
            </p>
            <p className="text-[#0F766E] text-sm mt-3 font-medium">View the source</p>
          </a>
        </div>

        {/* How It Works: the safety poster on the wall.
            Plain, numbered, clear. No colored circles. */}
        <div className="max-w-2xl mx-auto bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8">
          <h2 className="text-xl font-bold text-center mb-6 text-[#1C1917]">How It Works</h2>
          <div className="space-y-4">
            {[
              ['Bootstrap the Pipeline', 'One command provisions your GCP VM, Firebase apps, and GitHub Actions gates in your own cloud account.'],
              ['Message Your Agent', 'Send a task from your phone: "Add Stripe webhook handling and isolate tenant reads in Firestore."'],
              ['Agents Build, the Pipeline Verifies', 'OpenCode agents draft a spec, implement it behind guardrails, and open a PR that must pass tests, typecheck, and scans.'],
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

        {/* Footer note: the back wall of the workshop. */}
        <p className="text-center text-xs text-[#57534E] mt-8">
          Open source.{' '}
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#0F766E] hover:underline"
          >
            Read the code
          </a>
          {' '}before you trust it.
        </p>
      </div>
    </div>
  );
};

export default LandingPage;
