import { PharosAgentKit, startMcpServer } from 'pharos-agent-kit';
import { pharosFirewallTransferAction } from './actions/evm-actions.js';
import dotenv from 'dotenv';

dotenv.config();

const privateKey = process.env.WALLET_PRIVATE_KEY || '0x0000000000000000000000000000000000000000000000000000000000000001';
const rpcUrl = process.env.PHAROS_RPC_URL || 'https://atlantic.dplabs-internal.com';

const agent = new PharosAgentKit(privateKey, rpcUrl);

// Assign privateKey explicitly to the agent for custom action handlers to pick up
(agent as any).privateKey = privateKey;

const actions = {
  PHAROS_FIREWALL_TRANSFER: pharosFirewallTransferAction as any,
};

async function main() {
  console.error('Starting Pharos Warden Firewall MCP Server...');
  await startMcpServer(actions, agent, {
    name: 'pharos-warden-firewall',
    version: '1.0.0',
  });
}

main().catch((err) => {
  console.error('Failed to start MCP server:', err);
  process.exit(1);
});
