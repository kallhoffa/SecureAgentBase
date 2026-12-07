import { useNavigate } from 'react-router';
import { GITHUB_REPO_URL } from './legal-urls';

const LandingPage: React.FC = () => {
  const navigate = useNavigate();

  return (
    <div className="graph-paper min-h-screen">
      <div className="max-w-5xl mx-auto px-4 pt-16 pb-8 sm:pt-24">
        {/* THE LOBBY BOARD: frosted glass hung from chains.
            The first thing you read when you walk into the workshop. */}
        <div className="max-w-3xl mx-auto mb-14 sm:mb-16">
          {/* Chains to unseen mounting above the screen */}
          <div className="hero-chain">
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
            <span className="hero-chain-link"></span>
          </div>

          {/* Frosted-glass lobby board */}
          <div className="lobby-board p-6 sm:p-10 text-center">
            <p className="text-sm font-semibold text-[#0F766E] mb-4">
              SecureAgentBase
            </p>

            <h1 className="text-4xl sm:text-6xl font-bold text-[#1C1917] mb-4 leading-tight tracking-tight">
              Ship from your phone.
            </h1>

            <p className="text-lg sm:text-xl text-[#57534E] mb-8">
              Agents build. The pipeline <span className="text-[#0F766E] font-semibold">proves it</span>. You ship.
            </p>

            {/* THE INSTRUCTION PLAQUE: screwed to the lobby board.
                Solid dark — inside the frosted case, the instructions are
                engraved metal, the thing that stays when everything else changes. */}
            <div className="relative max-w-xl mx-auto bg-[#1C1917] rounded-sm p-5 text-left font-mono text-xs sm:text-sm shadow-lg border-2 border-[#3D3A36]">
              {/* Corner screws */}
              <span className="screw screw-tl"></span>
              <span className="screw screw-tr"></span>
              <span className="screw screw-bl"></span>
              <span className="screw screw-br"></span>

              <p className="etch-dark text-[10px] mb-3 pl-6">
                WORKSHOP INSTRUCTIONS — DISPATCH
              </p>

              {/* What it actually looks like: a human on their phone,
                the agent doing the engineering */}
              <p className="text-[#A8A29E] text-[10px] mb-2 pl-6 pr-6">you, from your phone:</p>
              <p className="text-[#E7E5E4] mb-4 break-words leading-relaxed pl-6 pr-6">
                hey can you add stripe webhooks? dont want to double-charge anyone
              </p>
              <p className="text-[#A8A29E] text-[10px] mb-2 pl-6 pr-6">the agent:</p>
              <p className="text-[#D6D3D1] mb-3 break-words leading-relaxed pl-6 pr-6">
                On it. Adding webhook handlers with idempotency keys so duplicate
                events are ignored. Running the checks now.
              </p>
              <div className="space-y-1.5 text-[#6EE7B7] leading-relaxed border-t border-[#3D3A36] pt-3 pl-6 pr-6">
                <p><span className="text-[#A8A29E]">→</span> 40 tests pass, scan clean</p>
                <p><span className="text-[#A8A29E]">→</span> staging PR open, ready to merge</p>
              </div>
              <p className="text-[#A8A29E] text-[10px] mt-3 mb-2 pl-6 pr-6">you:</p>
              <p className="text-[#E7E5E4] break-words leading-relaxed pl-6 pr-6">
                yep go for it
              </p>
            </div>

            <p className="text-xs text-[#57534E] mt-6">
              Open source. Read the code before you trust it.
              {' '}<a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="text-[#0F766E] hover:underline">GitHub</a>
            </p>
          </div>
        </div>

        {/* SETUP STATIONS: pinned forms on the wall.
            Code blocks inside are SCREWED (rule 1), no chains (redundant
            attachment — the form is already pinned). */}
        <div className="grid md:grid-cols-2 gap-6 mb-12 max-w-3xl mx-auto">
          <div className="relative bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <span className="pushpin"></span>

            <p className="etch-teal text-xs font-semibold mb-3">STATION A — TERMINAL</p>

            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">One-Command Bootstrap</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Your own GCP project, Firebase backend, and GitHub Actions pipeline.
              Credentials stay in your environment.
            </p>

            {/* Screwed code block — chains removed (the card is the mount) */}
            <div className="relative bg-[#1C1917] rounded-sm p-3 border border-[#3D3A36]">
              <span className="screw screw-tl"></span>
              <span className="screw screw-tr"></span>
              <span className="screw screw-bl"></span>
              <span className="screw screw-br"></span>
              <code className="text-[#6EE7B7] text-xs font-mono pl-5 pr-5 block">
                <span className="text-[#57534E]">$</span> npm install -g secureagentbase<br/>
                <span className="text-[#57534E]">$</span> secureagentbase init
              </code>
            </div>

            <p className="text-[#57534E] text-xs mt-3">
              <code className="bg-[#F0EEE8] px-1 rounded">--project-id</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--billing-account</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--auto-sa</code>
            </p>
          </div>

          <div className="relative bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <span className="pushpin"></span>

            <p className="etch-teal text-xs font-semibold mb-3">STATION B — BROWSER</p>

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

        {/* TOOL DRAWERS: flat cards on the grid — pegboard labels. */}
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

        {/* SAFETY POSTER: pinned procedure on the wall. */}
        <div className="relative max-w-2xl mx-auto bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8">
          <span className="pushpin"></span>

          <p className="etch text-center text-[10px] font-semibold mb-2">WORKSHOP PROCEDURE</p>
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
