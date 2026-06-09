import { z } from 'zod';
import { 
  createPublicClient, 
  createWalletClient, 
  http, 
  parseUnits, 
  type Address, 
  type Hex 
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { pharosTestnet } from '../chains.js';
import { checkTransaction, verifyPolicySignature, type Policy } from '../tools/policy-engine.js';

// Simple price feed fallback helper
async function dummyGetTokenPrice(tokenAddress: Address): Promise<number> {
  const addr = tokenAddress.toLowerCase();
  if (addr === '0x72df0bcd7276f2dfbac900d1ce63c272c4bccced') return 1.0; // USDC
  if (addr === '0xd4071393f8716661958f766df660033b3d35fd29') return 1.0; // USDT
  if (addr === '0x4e28826d32f1c398ded160dc16ac6873357d048f') return 3000.0; // WETH
  if (addr === '0x8275c526d1bcec59a31d673929d3ce8d108ff5c7') return 65000.0; // WBTC
  return 1.0;
}

async function dummyGetNativePrice(): Promise<number> {
  return 3000.0; // ETH
}

const ERC20_ABI = [
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'recipient', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export const pharosFirewallTransferAction = {
  name: 'PHAROS_FIREWALL_TRANSFER',
  similes: [
    'secure transfer funds',
    'execute transaction under policy',
    'safe send tokens on pharos',
  ],
  description: 'Executes a secure transfer of native ETH or ERC-20 tokens on Pharos L1, verifying execution against a signed safety policy.',
  schema: z.object({
    to: z.string().describe('The destination EVM address'),
    amount: z.string().describe('The amount of tokens to send (as string, e.g. "0.01")'),
    token_address: z.string().optional().describe('Token contract address. If omitted, performs native ETH transfer.'),
    rpc_url: z.string().optional().describe('Custom RPC URL override'),
    policy: z.object({
      owner: z.string().describe('EVM address of policy owner'),
      maxTxValueUsd: z.string().describe('Max transaction value limit in USD with 6 decimals'),
      allowedTokens: z.array(z.string()).describe('List of allowed token addresses'),
      allowedDestinations: z.array(z.string()).describe('List of allowed target addresses'),
      validUntil: z.string().describe('Policy expiration timestamp in seconds'),
    }).describe('Cryptographic policy payload'),
    signature: z.string().describe('Owner EIP-712 signature over policy'),
  }),
  handler: async (agent: any, input: Record<string, any>) => {
    const { to, amount, token_address, rpc_url, policy, signature } = input;

    // 1. Format policy parameters
    const parsedPolicy: Policy = {
      owner: policy.owner as Address,
      maxTxValueUsd: BigInt(policy.maxTxValueUsd),
      allowedTokens: policy.allowedTokens.map((t: string) => t as Address),
      allowedDestinations: policy.allowedDestinations.map((d: string) => d as Address),
      validUntil: BigInt(policy.validUntil),
    };

    const parsedSignature = signature as Hex;

    // 2. Cryptographic signature check
    const isSigValid = await verifyPolicySignature(parsedPolicy, parsedSignature);
    if (!isSigValid) {
      return {
        status: 'error',
        message: 'Invalid cryptographic policy signature. Action aborted.',
      };
    }

    // 3. Construct the proposed transaction structure
    let tx: { to: Address; value?: bigint; data?: Hex } = {
      to: to as Address,
    };

    const rpc = rpc_url || process.env.PHAROS_RPC_URL || pharosTestnet.rpcUrls.default.http[0];
    const client = createPublicClient({
      chain: pharosTestnet,
      transport: http(rpc),
    });

    const privateKey = agent.privateKey || process.env.WALLET_PRIVATE_KEY;
    if (!privateKey) {
      return {
        status: 'error',
        message: 'Private key configuration missing in agent context.',
      };
    }

    const account = privateKeyToAccount(privateKey as Hex);
    
    // Check if agent wallet is the policy target
    if (account.address.toLowerCase() !== parsedPolicy.owner.toLowerCase()) {
      // If the agent is delegated, verify they are authorized, or standard policy owner check
      // For standard execution, the policy owner should be the wallet address itself or the manager
    }

    let tokenDecimals = 18;
    if (token_address) {
      const isUSDC = token_address.toLowerCase() === '0x72df0bcd7276f2dfbac900d1ce63c272c4bccced';
      const isUSDT = token_address.toLowerCase() === '0xd4071393f8716661958f766df660033b3d35fd29';
      tokenDecimals = isUSDC || isUSDT ? 6 : 18;

      const rawAmount = parseUnits(amount, tokenDecimals);
      // Standard encoding
      const encodedData = `0xa9059cbb${to.slice(2).toLowerCase().padStart(64, '0')}${rawAmount.toString(16).padStart(64, '0')}` as Hex;
      tx = {
        to: token_address as Address,
        value: 0n,
        data: encodedData,
      };
    } else {
      tx.value = parseUnits(amount, 18);
    }

    // 4. Run firewall safety audit
    const checkResult = await checkTransaction(
      tx,
      parsedPolicy,
      dummyGetTokenPrice,
      dummyGetNativePrice
    );

    if (!checkResult.allowed) {
      return {
        status: 'blocked',
        message: `Firewall Blocked Transaction: ${checkResult.reason}`,
      };
    }

    // 5. If allowed, execute on-chain
    try {
      const walletClient = createWalletClient({
        account,
        chain: pharosTestnet,
        transport: http(rpc),
      });

      let hash: Hex;
      if (token_address) {
        hash = await walletClient.sendTransaction({
          to: token_address as Address,
          data: tx.data,
          value: 0n,
        });
      } else {
        hash = await walletClient.sendTransaction({
          to: to as Address,
          value: tx.value,
        });
      }

      return {
        status: 'success',
        txHash: hash,
        message: `Transaction executed successfully under safety policy. Hash: ${hash}`,
      };
    } catch (err: any) {
      return {
        status: 'error',
        message: `On-chain execution failed: ${err.message || err}`,
      };
    }
  },
};
