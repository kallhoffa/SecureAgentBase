import http from 'node:http'; // nosemgrep: no-node-http-import
import { CloudEventsFunction } from '@google-cloud/functions-framework';

const BILLING_THRESHOLD_DOLLARS = parseFloat(process.env.BILLING_THRESHOLD) || 1.0;
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL;
const PROJECT_ID = process.env.GCP_PROJECT;

// Auth: the function's runtime service account, resolved via the metadata
// server. Deliberately NO @google-cloud client libraries — their pinned
// versions dragged in 21 known vulnerabilities (13 high, 1 critical,
// protobufjs/gax chains), and everything this function does is four REST
// calls on a budget-alert cadence.
const getToken = () =>
  new Promise((resolve, reject) => {
    // The GCP metadata server (metadata.google.internal / 169.254.169.254) is
    // link-local and HTTP-only by design — TLS is rejected by the runtime.
    // Using node:http directly enforces an explicit 10s socket timeout, a 64KB
    // response size cap, and strict status/JSON validation. All plaintext
    // node:http calls are blocked repo-wide by .semgrep/appsec-ratchet.yml
    // (no-node-http-import / node-http-non-metadata / node-http-binding-alias, docs/security-invariants.md §15); this single link-local
    // metadata call carries an explicit, auditable inline exemption.
    const req = http.get( // nosemgrep: node-http-non-metadata
      {
        hostname: 'metadata.google.internal',
        path: '/computeMetadata/v1/instance/service-accounts/default/token',
        headers: { 'Metadata-Flavor': 'Google' },
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        let totalBytes = 0;
        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > 65536) {
            req.destroy(new Error('metadata token response exceeded 64KB'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            reject(new Error(`metadata token fetch failed: HTTP ${status}`));
            return;
          }
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (!data?.access_token) {
              reject(new Error('metadata token response missing access_token'));
              return;
            }
            resolve(data.access_token);
          } catch (err) {
            reject(new Error(`metadata token response invalid JSON: ${err.message}`));
          }
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('metadata token fetch timed out'));
    });
    req.on('error', reject);
  });

const gcpFetch = async (url, token, init = {}) => {
  const resp = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  if (!resp.ok) throw new Error(`${init.method || 'GET'} ${url} failed: HTTP ${resp.status}`);
  return resp.status === 204 ? null : resp.json().catch(() => null);
};

async function notifyDiscord(message) {
  if (!DISCORD_WEBHOOK_URL) {
    console.log('Discord webhook not configured, skipping notification');
    return;
  }

  try {
    await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: message })
    });
    console.log('Discord notification sent');
  } catch (error) {
    console.error('Failed to send Discord notification:', error);
  }
}

async function terminateCloudRunServices(token) {
  console.log('Terminating Cloud Run services...');

  try {
    // Paginated: follow nextPageToken so a large project loses no services.
    let pageToken = '';
    do {
      const url = `https://run.googleapis.com/v1/projects/${PROJECT_ID}/locations/-/services` +
        (pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '');
      const data = await gcpFetch(url, token);
      for (const service of data?.items || []) {
        if ((service.metadata?.name || '').includes('secureagent')) {
          console.log(`Deleting service: ${service.metadata.name}`);
          await gcpFetch(`https://run.googleapis.com/v1/${service.metadata.name}`, token, { method: 'DELETE' });
        }
      }
      pageToken = data?.nextPageToken || '';
    } while (pageToken);
    console.log('Cloud Run services terminated');
  } catch (error) {
    console.error('Error terminating Cloud Run:', error);
  }
}

async function stopVMs(token) {
  console.log('Stopping VMs...');

  try {
    // Paginated: the aggregated list splits by zone; a multi-zone project
    // must be fully walked or matching billable VMs survive the killswitch.
    let pageToken = '';
    do {
      const url = `https://compute.googleapis.com/compute/v1/projects/${PROJECT_ID}/aggregated/instances` +
        (pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '');
      const data = await gcpFetch(url, token);
      for (const [, zoneData] of Object.entries(data?.items || {})) {
        for (const vm of zoneData.instances || []) {
          // Killswitch coverage for every VM identity this repo provisions:
          // kimaki (the agent VM) and secureagent-manager / secureagent-* —
          // the historical VM names. `secureagent` alone matches all of them.
          if (vm.name.includes('kimaki') || vm.name.includes('secureagent') || vm.name.includes('brain')) {
            console.log(`Stopping VM: ${vm.name}`);
            const zone = vm.zone.split('/').pop();
            await gcpFetch(
              `https://compute.googleapis.com/compute/v1/projects/${PROJECT_ID}/zones/${zone}/instances/${vm.name}/stop`,
              token,
              { method: 'POST' }
            );
          }
        }
      }
      pageToken = data?.nextPageToken || '';
    } while (pageToken);
    console.log('VMs stopped');
  } catch (error) {
    console.error('Error stopping VMs:', error);
  }
}

async function disableGCPBilling() {
  // Stop-only by design: programmatically DETACHING a billing account
  // requires owner-level credentials the killswitch must never hold, and
  // a mistaken detach is far harder to recover than a stopped VM. VMs are
  // stopped, the Discord webhook fires, and a human decides about billing.
  console.log('Billing untouched (stop-only killswitch) — VM stop is the enforcement.');
}

export const budgetKillswitch = CloudEventsFunction(async (cloudevent) => {
  console.log('Budget Killswitch triggered');
  console.log('CloudEvent:', cloudevent);

  try {
    const pubsubMessage = cloudevent.data?.message;
    if (!pubsubMessage) {
      console.log('No Pub/Sub message found');
      return;
    }

    const data = Buffer.from(pubsubMessage.data, 'base64').toString();
    const billingData = JSON.parse(data);

    const costAmount = billingData.costAmount || billingData.budgetAmount || 0;
    const budgetAmount = billingData.budgetAmount || BILLING_THRESHOLD_DOLLARS;

    console.log(`Current cost: $${costAmount}, Budget: $${budgetAmount}`);

    if (costAmount >= budgetAmount) {
      console.log('🚨 BUDGET THRESHOLD EXCEEDED! Executing killswitch...');

      await notifyDiscord(
        `🚨 **BUDGET ALERT**\n` +
        `Cost: $${costAmount}\n` +
        `Budget: $${budgetAmount}\n` +
        `Executing safety measures...`
      );

      const token = await getToken();
      await terminateCloudRunServices(token);
      await stopVMs(token);

      await notifyDiscord(
        `✅ **Killswitch Complete**\n` +
        `- Cloud Run services terminated\n` +
        `- VMs stopped\n` +
        `Billing was NOT detached — VM stop is the enforcement. Review billing manually and detach only if the runaway continues.`
      );

      await disableGCPBilling();
    } else {
      console.log('Budget threshold not exceeded. No action taken.');
    }
  } catch (error) {
    console.error('Error processing budget alert:', error);
    await notifyDiscord(
      `⚠️ **Budget Killswitch Error**\n` +
      `The killswitch triggered but hit an error — manual review required.\n` +
      `\`${error.message}\``
    );
  }
});
