import { Link } from 'react-router';

const Privacy: React.FC = () => {
  return (
    <div className="container mx-auto p-4 max-w-3xl">
      <div className="bg-[#FAF9F6] shadow-sm rounded-sm p-6">
        <h1 className="text-2xl font-bold mb-2">SecureAgentBase Privacy Policy</h1>
        <p className="text-[#57534E] text-sm mb-6">
          Effective date: December 2026 &middot; Contact: Anthony Kallhoff &mdash;{' '}
          <a className="text-[#0F766E]" href="mailto:kallhoff@gmail.com">kallhoff@gmail.com</a>{' '}
          &middot; <Link to="/terms" className="text-[#0F766E]">Terms of Service</Link>
        </p>

        <p className="mb-4">
          This Privacy Policy explains how SecureAgentBase, provided by Anthony Kallhoff
          (&ldquo;SecureAgentBase,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;),
          collects, uses, and protects your information when you use the Service.
        </p>

        <h2 className="text-xl font-semibold mb-3">1. Information We Collect</h2>
        <ul className="list-disc pl-6 mb-4 space-y-2">
          <li><strong>Account Information</strong> &mdash; your name, email address, and profile identifier when you sign in using Google or Firebase Authentication.</li>
          <li><strong>App Data &amp; Project Metadata</strong> &mdash; content you create in the app (such as posts, tasks, profiles, and basic project settings/identifiers) stored in Firestore.</li>
          <li><strong>Wizard Session Tokens</strong> &mdash; short-lived OAuth access tokens (such as Google OAuth tokens, and GitHub/Discord tokens if connected via the Web Wizard) used to perform setup actions in your accounts. These tokens are held only in your active browser session and are not persisted on our servers.</li>
          <li><strong>Technical and Diagnostic Data</strong> &mdash; standard operational logs and error-monitoring data, such as IP address, browser/device metadata, request timestamps, and error stack traces, collected to maintain reliability and diagnose bugs.</li>
        </ul>

        <h2 className="text-xl font-semibold mb-3">2. How We Use Your Information</h2>
        <p className="mb-4">
          We use your information solely to operate, maintain, and secure the Service: to authenticate
          you, store and display the app data you create, execute infrastructure setup actions you
          explicitly initiate, and monitor for errors or abuse.
        </p>

        <h2 className="text-xl font-semibold mb-3">3. Your Google Cloud and Third-Party Infrastructure Data</h2>
        <p className="mb-4">
          The setup wizard operates directly on your own Google Cloud, Firebase, GitHub, and Discord
          accounts with your explicit authorization. Aside from basic project settings or identifiers you
          choose to save in the app, we do not copy, store, or retain your Google Cloud resources, IAM
          policies, source code, or long-term credentials on our systems.
        </p>

        <h2 className="text-xl font-semibold mb-3">4. Data Retention</h2>
        <ul className="list-disc pl-6 mb-4 space-y-2">
          <li><strong>App Data</strong> &mdash; retained while your account is active. Upon account deletion, your app data is deleted within a commercially reasonable timeframe (typically within 30 days), and routine backups are purged typically within 60 days.</li>
          <li><strong>Operational and Error Logs</strong> &mdash; retained for up to 90 days (or as configured with our error-monitoring provider, Sentry).</li>
          <li><strong>Wizard OAuth Tokens</strong> &mdash; not persisted on our servers; discarded when your session ends.</li>
        </ul>

        <h2 className="text-xl font-semibold mb-3">5. Data Sharing and Disclosure</h2>
        <p className="mb-2">We do not sell your personal data. We share data only in the following circumstances:</p>
        <ul className="list-disc pl-6 mb-4 space-y-2">
          <li><strong>Service Providers</strong> &mdash; trusted infrastructure providers, specifically Google Cloud / Firebase (hosting, authentication, database) and Sentry (error monitoring), process data on our behalf under their respective terms and data-processing agreements.</li>
          <li><strong>Legal and Safety Requirements</strong> &mdash; we may disclose information if required by law, subpoena, or court order, or when we believe disclosure is necessary to protect the rights, property, or safety of SecureAgentBase, our users, or the public.</li>
          <li><strong>Business Transfers</strong> &mdash; in connection with a merger, acquisition, reorganization, or sale of assets, user data may be transferred subject to this Privacy Policy.</li>
        </ul>

        <h2 className="text-xl font-semibold mb-3">6. Security</h2>
        <p className="mb-4">
          We implement technical safeguards including encryption in transit (HTTPS/TLS) for all traffic,
          Firebase Security Rules enforcing per-user document ownership, allowlisted and validated
          Firestore writes, and rate limiting on user-triggered actions. However, no method of
          electronic transmission or storage is 100% secure, and we cannot guarantee absolute security.
        </p>

        <h2 className="text-xl font-semibold mb-3">7. Google API Services User Data Policy (Limited Use)</h2>
        <p className="mb-4">
          SecureAgentBase&rsquo;s use and transfer of information received from Google APIs adheres to
          the Google API Services User Data Policy, including the Limited Use requirements.
          Specifically:
        </p>
        <ul className="list-disc pl-6 mb-4 space-y-2">
          <li>Authorized data is used solely to provide and improve user-facing features of the Service.</li>
          <li>We never use Google user data for advertising, sell it to data brokers, or use it for creditworthiness determinations.</li>
          <li>We never use Google user data to train generalized AI or machine learning models.</li>
          <li>Human access to Google user data is prohibited except with your explicit consent, for security or support purposes, or to comply with applicable law.</li>
        </ul>

        <h2 className="text-xl font-semibold mb-3">8. Your Rights and Choices</h2>
        <p className="mb-4">
          You may access, update, or delete your app data through your account settings or by emailing{' '}
          <a className="text-[#0F766E]" href="mailto:kallhoff@gmail.com">kallhoff@gmail.com</a>. You may
          revoke SecureAgentBase&rsquo;s access to your Google account at any time via your Google
          Account security settings (
          <a
            className="text-[#0F766E]"
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
          >
            myaccount.google.com/permissions
          </a>
          ).
        </p>

        <h2 className="text-xl font-semibold mb-3">9. Children&rsquo;s Privacy</h2>
        <p className="mb-4">
          The Service is not directed to individuals under the age of 13 (or 16 where required by local
          law), and we do not knowingly collect personal information from children.
        </p>

        <h2 className="text-xl font-semibold mb-3">10. International Data Transfers</h2>
        <p className="mb-4">
          The Service is operated from the United States, and your data is processed and stored on
          servers located in the United States via our service providers.
        </p>

        <h2 className="text-xl font-semibold mb-3">11. Changes to This Policy</h2>
        <p className="mb-4">
          We may update this Privacy Policy from time to time. Material changes will be posted on this
          page with an updated effective date.
        </p>

        <h2 className="text-xl font-semibold mb-3">12. Contact</h2>
        <p className="mb-2">
          Questions or data requests: Anthony Kallhoff &mdash; kallhoff@gmail.com.
        </p>
      </div>
    </div>
  );
};

export default Privacy;
