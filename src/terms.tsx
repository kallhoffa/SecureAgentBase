import { Link } from 'react-router';

const Terms: React.FC = () => {
  return (
    <div className="container mx-auto p-4 max-w-3xl">
      <div className="bg-[#FAF9F6] shadow-sm rounded-sm p-6">
        <h1 className="text-2xl font-bold mb-2">SecureAgentBase Terms of Service</h1>
        <p className="text-[#57534E] text-sm mb-6">
          Effective date: December 2026 &middot; Contact: Anthony Kallhoff &mdash;{' '}
          <a className="text-[#0F766E]" href="mailto:kallhoff@gmail.com">kallhoff@gmail.com</a>{' '}
          &middot; <Link to="/privacy" className="text-[#0F766E]">Privacy Policy</Link>
        </p>

        <h2 className="text-xl font-semibold mb-3">1. Acceptance of Terms and Eligibility</h2>
        <p className="mb-4">
          These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of SecureAgentBase,
          provided by Anthony Kallhoff (&ldquo;SecureAgentBase,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or
          &ldquo;our&rdquo;) &mdash; including the website, web application, infrastructure setup wizard,
          command-line interface (<code>secureagentbase</code>), and related services (collectively, the
          &ldquo;Service&rdquo;). By accessing or using the Service, you agree to be bound by these Terms
          and our <Link to="/privacy" className="text-[#0F766E]">Privacy Policy</Link>. You must be at
          least 18 years old (or the age of majority in your jurisdiction) to use the Service. If you use
          the Service on behalf of an organization, you represent that you have the authority to bind
          that organization to these Terms. If you do not agree, do not use the Service.
        </p>

        <h2 className="text-xl font-semibold mb-3">2. Description of the Service</h2>
        <p className="mb-4">
          SecureAgentBase provides developer tooling, open-source infrastructure templates, a web
          application, a CLI, and an optional browser-based setup wizard that help you provision and
          orchestrate software development workflows across your own third-party accounts &mdash;
          including Google Cloud Platform (GCP), Firebase, GitHub, Discord, and autonomous AI coding
          agents (such as OpenCode).
        </p>

        <h2 className="text-xl font-semibold mb-3">3. Accounts and Credentials</h2>
        <p className="mb-4">
          You are responsible for safeguarding your account credentials and for all activity under your
          account. We never receive or store your Google password; sign-in is handled through Firebase
          Authentication and Google on your behalf.
        </p>

        <h2 className="text-xl font-semibold mb-3">4. Infrastructure Wizard, Cloud Access, and Billing Responsibility</h2>
        <p className="mb-4">
          The setup wizard and CLI perform automated actions in your own cloud and developer accounts
          (such as creating VMs, service accounts, Firebase apps, IAM bindings, and CI/CD pipelines)
          using the permissions and OAuth scopes you approve, including broad high-privilege scopes such
          as <code>cloud-platform</code> and <code>cloud-billing.readonly</code>.
        </p>
        <p className="mb-4">
          <strong>Sole Financial Responsibility:</strong> You are solely responsible for all resources
          provisioned and all charges incurred across your GCP, Firebase, GitHub, Discord, LLM API, and
          other third-party accounts &mdash; including unexpected or runaway usage, infinite agent loops,
          or billing alerts/killswitches that trigger late or fail to trigger.
        </p>
        <p className="mb-4">
          <strong>Infrastructure Risk:</strong> You should review all wizard actions, pull requests, and
          configuration changes before executing or merging them. We are not responsible for accidental
          resource deletion, IAM lockouts, misconfigured permissions, data loss, or service downtime in
          your accounts.
        </p>
        <p className="mb-4">
          <strong>Credentials:</strong> We do not persist your long-term cloud credentials or copy your
          cloud resources.
        </p>

        <h2 className="text-xl font-semibold mb-3">5. Autonomous AI Agents and Security Guardrails</h2>
        <p className="mb-4">
          The Service facilitates workflows involving autonomous AI coding agents, automated tests, and
          static security scans.
        </p>
        <p className="mb-4">
          <strong>Your Responsibility to Review:</strong> AI-generated code, configurations, and actions
          may contain bugs, security vulnerabilities, hallucinations, or third-party intellectual
          property issues. You are solely responsible for reviewing, testing, auditing, and approving all
          agent outputs before merging or deploying to production.
        </p>
        <p className="mb-4">
          <strong>No Security or Compliance Guarantee:</strong> Guardrails, rule tests, and static
          security scans are best-effort developer aids &mdash; not a guarantee of vulnerability-free
          code or a substitute for professional security audits. The Service is not designed for, and
          must not be relied upon without independent validation in, high-risk or regulated environments
          (including healthcare/HIPAA, payment processing/PCI-DSS, financial systems, or critical
          infrastructure).
        </p>

        <h2 className="text-xl font-semibold mb-3">6. Acceptable Use</h2>
        <p className="mb-2">You agree not to:</p>
        <ul className="list-disc pl-6 mb-4 space-y-2">
          <li>Use the Service for any unlawful, fraudulent, or malicious purpose.</li>
          <li>Interfere with, disrupt, or attempt to bypass the security or rate limits of the Service.</li>
          <li>Attempt to access other users&rsquo; accounts, tokens, or data.</li>
          <li>Resell, sublicense, or scrape the Service without prior written permission.</li>
        </ul>

        <h2 className="text-xl font-semibold mb-3">7. Intellectual Property and Open-Source License</h2>
        <p className="mb-4">
          Content and code you create remain yours. The underlying SecureAgentBase CLI and
          infrastructure templates are made available under the{' '}
          <a
            className="text-[#0F766E]"
            href="https://github.com/kallhoffa/SecureAgentBase/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
          >
            Apache 2.0 open-source license
          </a>{' '}
          in our GitHub repository. To the extent of any conflict between the open-source license and
          these Terms, the open-source license governs your use of the open-source code, and these Terms
          govern your use of the hosted website and Web Wizard. Nothing in these Terms grants you rights
          to our trademarks, logos, or branding.
        </p>

        <h2 className="text-xl font-semibold mb-3">8. Third-Party Services</h2>
        <p className="mb-4">
          The Service integrates with third-party platforms &mdash; including Google Cloud, Firebase,
          GitHub, Discord, OpenCode, and LLM providers &mdash; that are outside our control. We are not
          responsible for third-party outages, API changes, rate limits, pricing changes, data loss, or
          account suspensions.
        </p>

        <h2 className="text-xl font-semibold mb-3">9. Disclaimer of Warranties</h2>
        <p className="mb-4 text-sm">
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE SERVICE IS PROVIDED &ldquo;AS IS&rdquo; AND
          &ldquo;AS AVAILABLE,&rdquo; WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED, OR
          STATUTORY, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE,
          TITLE, AND NON-INFRINGEMENT. SECUREAGENTBASE DOES NOT WARRANT THAT THE SERVICE WILL BE
          UNINTERRUPTED, ERROR-FREE, OR SECURE, OR THAT ANY GUARDRAILS, SCANS, OR AI-GENERATED OUTPUTS
          WILL BE ACCURATE OR FREE OF VULNERABILITIES.
        </p>

        <h2 className="text-xl font-semibold mb-3">10. Limitation of Liability</h2>
        <p className="mb-4 text-sm">
          TO THE MAXIMUM EXTENT PERMITTED BY LAW, IN NO EVENT SHALL SECUREAGENTBASE BE LIABLE FOR ANY
          INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR PUNITIVE DAMAGES, OR FOR ANY LOSS
          OF PROFITS, REVENUE, DATA, GOODWILL, OR CLOUD/API SPEND, ARISING OUT OF OR RELATED TO YOUR USE
          OF THE SERVICE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
        </p>
        <p className="mb-4 text-sm">
          IN NO EVENT SHALL SECUREAGENTBASE&rsquo;S TOTAL AGGREGATE LIABILITY FOR ALL CLAIMS ARISING OUT
          OF OR RELATING TO THESE TERMS OR THE SERVICE EXCEED THE GREATER OF (A) ONE HUNDRED U.S. DOLLARS
          ($100 USD) OR (B) THE TOTAL AMOUNT YOU PAID US FOR THE SERVICE IN THE TWELVE (12) MONTHS
          PRECEDING THE EVENT GIVING RISE TO LIABILITY.
        </p>

        <h2 className="text-xl font-semibold mb-3">11. Indemnification</h2>
        <p className="mb-4">
          You agree to defend, indemnify, and hold harmless SecureAgentBase from and against any
          third-party claims, damages, losses, liabilities, and expenses (including reasonable
          attorneys&rsquo; fees) arising out of or related to: (a) your use of the Service; (b) your
          cloud projects, repositories, or third-party accounts; (c) any applications, code, or services
          you build, deploy, or operate using the Service; or (d) your violation of these Terms or
          applicable law.
        </p>

        <h2 className="text-xl font-semibold mb-3">12. Termination and Account Deletion</h2>
        <p className="mb-4">
          You may stop using the Service and delete your account at any time. We may suspend or
          terminate your access for violations of these Terms or applicable law. Deleting your
          SecureAgentBase account does not delete, stop, or cancel any cloud resources, repositories,
          bots, or billing in your own GCP, Firebase, GitHub, or Discord accounts &mdash; you remain
          solely responsible for tearing down those resources. Sections 4, 5, 7, 8, 9, 10, 11, 14, and
          15 survive termination.
        </p>

        <h2 className="text-xl font-semibold mb-3">13. Changes to These Terms</h2>
        <p className="mb-4">
          We may update these Terms from time to time. Material changes will be posted on this page with
          an updated effective date. Continued use of the Service after changes take effect constitutes
          acceptance of the revised Terms.
        </p>

        <h2 className="text-xl font-semibold mb-3">14. Governing Law, Venue, and Dispute Resolution</h2>
        <p className="mb-4">
          These Terms are governed by the laws of the State of California, without regard to
          conflict-of-law principles. Any legal action or proceeding arising out of these Terms shall be
          brought exclusively in the state or federal courts located in Fresno County, California, and
          you consent to personal jurisdiction and venue in those courts. Any claim arising out of or
          related to the Service must be filed within one (1) year after the claim arose, or it is
          permanently barred. To the extent permitted by law, you agree to bring claims only in your
          individual capacity and not as a plaintiff or class member in any purported class or
          representative proceeding.
        </p>

        <h2 className="text-xl font-semibold mb-3">15. General Provisions and Contact</h2>
        <p className="mb-4">
          If any provision of these Terms is held unenforceable, the remaining provisions remain in full
          force and effect. These Terms and the Privacy Policy constitute the entire agreement between
          you and us regarding the Service.
        </p>
        <p className="mb-2">Questions: Anthony Kallhoff &mdash; kallhoff@gmail.com.</p>
      </div>
    </div>
  );
};

export default Terms;
