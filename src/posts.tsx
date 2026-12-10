import { useState } from 'react';
import { useNavigate } from 'react-router';
import { GITHUB_REPO_URL } from './legal-urls';

const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);

  const copyCommand = () => {
    navigator.clipboard.writeText('npm install -g secureagentbase && secureagentbase init');
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="graph-paper min-h-screen">
      <div className="max-w-5xl mx-auto px-4 pt-16 pb-8 sm:pt-24">

        {/* HERO: the frosted-glass lobby board */}
        <div className="max-w-3xl mx-auto mb-12 sm:mb-16">
          <div className="lobby-board p-6 sm:p-10 text-center">
            <p className="etch text-sm mb-4">
              SecureAgentBase · Open-Source &amp; Self-Hosted
            </p>

            <h1 className="text-4xl sm:text-6xl font-bold text-[#1C1917] mb-4 leading-tight tracking-tight">
              Spin up your own AI cloud.
            </h1>

            <p className="text-lg sm:text-xl text-[#57534E] mb-8">
              One command provisions{' '}
              <span className="text-[#0F766E] font-semibold">your own GCP software factory</span>
              —agents build, the pipeline proves it, you ship from your phone.
            </p>

            {/* Dark dispatch plate: screwed to the lobby board */}
            <div className="relative max-w-xl mx-auto bg-[#1C1917] rounded-sm p-5 text-left font-mono text-xs sm:text-sm shadow-lg border-2 border-[#3D3A36]">
              <span className="screw screw-tl"></span>
              <span className="screw screw-tr"></span>
              <span className="screw screw-bl"></span>
              <span className="screw screw-br"></span>

              <p className="etch-dark text-[10px] mb-3 pl-6 pr-6">
                DISCORD — LIVE DISPATCH
              </p>

              <p className="text-[#A8A29E] text-[10px] mb-2 pl-6 pr-6">you, from your phone:</p>
              <p className="text-[#E7E5E4] mb-4 break-words leading-relaxed pl-6 pr-6">
                hey can you add stripe webhooks? don't want to double-charge anyone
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
              Runs entirely in your accounts. No middleman servers—read the code before you trust it on{' '}
              <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="text-[#0F766E] hover:underline">GitHub</a>.
            </p>
          </div>
        </div>

        {/* ARCHITECTURE BLUEPRINT: zero middleman diagram */}
        <div className="relative max-w-4xl mx-auto mb-12 bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8 shadow-sm">
          <span className="pushpin"></span>

          <p className="etch text-center text-[10px] font-semibold mb-1">ARCHITECTURE — ZERO CONTROL PLANE</p>
          <h2 className="text-lg sm:text-xl font-bold text-center text-[#1C1917] mb-6">
            Your Accounts. Zero Middleman.
          </h2>

          <div className="flex flex-col md:flex-row items-center justify-center gap-3 sm:gap-4">
            <div className="w-full md:w-auto bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm px-4 py-3 text-center">
              <p className="text-xs font-mono font-semibold text-[#1C1917]">Your Phone</p>
              <p className="text-[11px] text-[#57534E]">Discord Bot</p>
            </div>

            <span className="text-[#0F766E] font-mono text-sm font-bold hidden md:inline" aria-hidden="true">→</span>
            <span className="text-[#0F766E] font-mono text-sm font-bold md:hidden" aria-hidden="true">↓</span>

            <div className="w-full md:flex-1 border-2 border-dashed border-[#0F766E]/60 bg-[#FAF9F6] rounded-sm p-3 sm:p-4">
              <p className="etch-teal text-[10px] font-mono font-semibold mb-3 text-center md:text-left">
                YOUR CLOUD &amp; REPO — DIRECT ACCESS, NO PROXY
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-3">
                <div className="w-full sm:flex-1 bg-[#1C1917] border border-[#3D3A36] rounded-sm px-3 py-2.5 text-center">
                  <p className="text-xs font-mono font-semibold text-[#E7E5E4]">Your GCP VM</p>
                  <p className="text-[11px] font-mono text-[#6EE7B7]">OpenCode · Your Keys</p>
                </div>
                <span className="text-[#57534E] font-mono text-xs hidden sm:inline" aria-hidden="true">→</span>
                <span className="text-[#57534E] font-mono text-xs sm:hidden" aria-hidden="true">↓</span>
                <div className="w-full sm:flex-1 bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm px-3 py-2.5 text-center">
                  <p className="text-xs font-mono font-semibold text-[#1C1917]">Your GitHub</p>
                  <p className="text-[11px] text-[#57534E]">Repo · Actions Gates</p>
                </div>
                <span className="text-[#57534E] font-mono text-xs hidden sm:inline" aria-hidden="true">→</span>
                <span className="text-[#57534E] font-mono text-xs sm:hidden" aria-hidden="true">↓</span>
                <div className="w-full sm:flex-1 bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm px-3 py-2.5 text-center">
                  <p className="text-xs font-mono font-semibold text-[#1C1917]">Your Firebase</p>
                  <p className="text-[11px] text-[#57534E]">Staging &amp; Prod</p>
                </div>
              </div>
            </div>
          </div>

          <p className="text-xs text-[#57534E] text-center mt-5 max-w-2xl mx-auto leading-relaxed">
            <span className="font-mono font-semibold text-[#1C1917]">SecureAgentBase runtime: None.</span>{' '}
            Unlike hosted sandboxes like Antigravity, we provision directly into your accounts and step out.
            If our site goes offline tomorrow, your factory keeps running.
          </p>
        </div>

        {/* SETUP STATIONS */}
        <div className="grid md:grid-cols-2 gap-6 mb-12 max-w-3xl mx-auto">
          <div className="relative bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <span className="pushpin"></span>

            <p className="etch-teal text-xs font-semibold mb-3">STATION A — TERMINAL</p>

            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">One-Command Cloud Bootstrap</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Provisions your GCP VM, Firebase backend, GitHub Actions pipeline, and Discord bot
              in one run. Credentials never leave your machine.
            </p>

            <div className="relative bg-[#1C1917] rounded-sm p-3 border border-[#3D3A36]">
              <span className="screw screw-tl"></span>
              <span className="screw screw-tr"></span>
              <span className="screw screw-bl"></span>
              <span className="screw screw-br"></span>
              <code className="text-[#6EE7B7] text-xs font-mono pl-5 pr-10 block">
                <span className="text-[#57534E]">$</span> npm install -g secureagentbase<br/>
                <span className="text-[#57534E]">$</span> secureagentbase init
              </code>
              <button
                onClick={copyCommand}
                className="absolute top-2 right-6 text-[10px] font-mono text-[#A8A29E] hover:text-[#6EE7B7] border border-[#3D3A36] rounded-sm px-1.5 py-0.5 transition-colors"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <p className="text-[#57534E] text-xs mt-3">
              <code className="bg-[#F0EEE8] px-1 rounded">--project-id</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--billing-account</code>,{' '}
              <code className="bg-[#F0EEE8] px-1 rounded">--auto-sa</code>
            </p>
            <p className="text-xs mt-2">
              <a
                href="https://github.com/kallhoffa/SecureAgentBase#readme"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0F766E] hover:underline"
              >
                Inspect what gets provisioned →
              </a>
            </p>
          </div>

          <div className="relative bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 flex flex-col shadow-sm">
            <span className="pushpin"></span>

            <p className="etch-teal text-xs font-semibold mb-3">STATION B — BROWSER</p>

            <h3 className="font-semibold text-lg mb-2 text-[#1C1917]">Web Wizard</h3>
            <p className="text-[#57534E] text-sm mb-4 flex-1 leading-relaxed">
              Prefer a browser? The same guided walkthrough wires up GCP, GitHub, Firebase, and
              Discord using short-lived session tokens—zero stored keys.
            </p>
            <button
              onClick={() => navigate('/infra-setup')}
              className="bg-[#0F766E] hover:bg-[#0D5F59] text-white text-sm px-5 py-2.5 rounded-sm font-medium transition-colors self-start"
            >
              Launch Setup Wizard
            </button>
          </div>
        </div>

        {/* VALUE PILLARS: three uniform cards */}
        <div className="grid md:grid-cols-3 gap-4 mb-12 max-w-4xl mx-auto">
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Your Stack, Zero Middleman</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Unlike hosted sandboxes like Antigravity, your GCP VM, repo, database, CI/CD, and
              API keys stay in your own accounts. No proxy servers, no compute markups, no lock-in.
            </p>
          </div>
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Any Model, No Platform Tax</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Runs open-source OpenCode on your VM with your own provider keys. Swap between
              Claude, Gemini, GPT, or open weights without paying a platform seat markup.
            </p>
          </div>
          <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-5">
            <h3 className="font-semibold text-base mb-2 text-[#1C1917]">Command From Discord, Verify in CI</h3>
            <p className="text-[#57534E] text-sm leading-relaxed">
              Kick off tasks from your phone while away from your desk. Agents never push to
              main—every PR clears spec checks, tests, typecheck, and security scans first.
            </p>
          </div>
        </div>

        {/* SPEC COMPARISON: hosted sandboxes vs SecureAgentBase */}
        <div className="relative max-w-3xl mx-auto mb-12 bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8 shadow-sm">
          <span className="pushpin"></span>

          <p className="etch text-center text-[10px] font-semibold mb-1">SPEC COMPARISON</p>
          <h2 className="text-lg sm:text-xl font-bold text-center text-[#1C1917] mb-6">
            Hosted Agent Clouds vs. SecureAgentBase
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#C8D4E0]">
                  <th className="text-left py-2 px-3 font-mono text-xs text-[#57534E]">Layer</th>
                  <th className="text-left py-2 px-3 font-mono text-xs text-[#57534E]">Hosted Sandboxes (e.g., Antigravity)</th>
                  <th className="text-left py-2 px-3 font-mono text-xs text-[#0F766E] font-bold">SecureAgentBase</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-[#C8D4E0]">
                  <td className="py-3 px-3 font-semibold text-[#1C1917]">Compute &amp; Runtime</td>
                  <td className="py-3 px-3 text-[#57534E]">Vendor-hosted sandbox &amp; credits</td>
                  <td className="py-3 px-3 text-[#0F766E] font-medium">Your own GCP VM</td>
                </tr>
                <tr className="border-b border-[#C8D4E0]">
                  <td className="py-3 px-3 font-semibold text-[#1C1917]">Models &amp; Keys</td>
                  <td className="py-3 px-3 text-[#57534E]">Platform tiers &amp; model limits</td>
                  <td className="py-3 px-3 text-[#0F766E] font-medium">OpenCode + your API keys</td>
                </tr>
                <tr className="border-b border-[#C8D4E0]">
                  <td className="py-3 px-3 font-semibold text-[#1C1917]">CI/CD &amp; Data</td>
                  <td className="py-3 px-3 text-[#57534E]">Tied to vendor harness</td>
                  <td className="py-3 px-3 text-[#0F766E] font-medium">Your GitHub Actions &amp; Firebase</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-semibold text-[#1C1917]">Vendor Dependency</td>
                  <td className="py-3 px-3 text-[#57534E]">Locked to their pricing &amp; uptime</td>
                  <td className="py-3 px-3 text-[#0F766E] font-medium">Zero—we step out after bootstrap</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* HOW IT WORKS: the safety poster */}
        <div className="relative max-w-2xl mx-auto bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-6 sm:p-8">
          <span className="pushpin"></span>

          <p className="etch text-center text-[10px] font-semibold mb-2">WORKSHOP PROCEDURE</p>
          <h2 className="text-xl font-bold text-center mb-6 text-[#1C1917]">How It Works</h2>

          <div className="space-y-4">
            {[
              ['Spin Up Your Cloud', 'One command provisions your GCP VM, Firebase apps, Discord bot, and GitHub Actions gates inside your own accounts.'],
              ['Message Your Agent', 'Send a task from your phone: "Add role-based access to the admin panel and write tests for it."'],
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

      {/* FEEDBACK RAIL: where bug reports go */}
      <p className="text-center text-xs text-[#57534E] mt-10 pb-4">
        Hit a snag or have a note for us?{' '}
        <a
          href="https://github.com/kallhoffa/SecureAgentBase/issues/new/choose"
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#0F766E] hover:underline"
        >
          Open an issue on GitHub
        </a>{' '}
        — paste console logs freely; the wizard's VM logs redact every secret by design. Please never paste
        tokens or PATs.
      </p>
     </div>
  );
};

export default LandingPage;
