import {
  verifyTypedData,
  decodeFunctionData,
  parseAbi,
  type Address,
  type Hex
} from 'viem';
import { pharosTestnet } from '../chains.js';
import { type VelocityLedger } from './velocity.js';

export interface Policy {
  owner: Address;
  maxTxValueUsd: bigint; // per-tx cap in USD (6 decimals, e.g. 500 * 10^6 = $500)
  /** Cumulative cap in USD (6 decimals) over `windowSeconds`. 0 disables velocity limiting. */
  maxWindowValueUsd: bigint;
  /** Rolling window for the cumulative cap, in seconds. 0 disables velocity limiting. */
  windowSeconds: bigint;
  allowedTokens: Address[]; // empty means all tokens allowed
  allowedDestinations: Address[]; // empty means any destination allowed
  validUntil: bigint; // unix timestamp in seconds
}

export const WARDEN_DOMAIN = {
  name: 'PharosWardenFirewall',
  version: '1',
  chainId: pharosTestnet.id,
  verifyingContract: '0x0000000000000000000000000000000000000000' as Address, // Offline validation boundary
} as const;

export const WARDEN_TYPES = {
  Policy: [
    { name: 'owner', type: 'address' },
    { name: 'maxTxValueUsd', type: 'uint256' },
    { name: 'maxWindowValueUsd', type: 'uint256' },
    { name: 'windowSeconds', type: 'uint256' },
    { name: 'allowedTokens', type: 'address[]' },
    { name: 'allowedDestinations', type: 'address[]' },
    { name: 'validUntil', type: 'uint256' },
  ],
} as const;

const ERC20_ABI = parseAbi([
  'function transfer(address to, uint256 amount) external returns (bool)',
  'function approve(address spender, uint256 amount) external returns (bool)',
]);

export async function verifyPolicySignature(policy: Policy, signature: Hex): Promise<boolean> {
  try {
    const isValid = await verifyTypedData({
      address: policy.owner,
      domain: WARDEN_DOMAIN,
      types: WARDEN_TYPES,
      primaryType: 'Policy',
      message: policy,
      signature,
    });
    return isValid;
  } catch (err) {
    console.error('Signature verification failed:', err);
    return false;
  }
}

export async function checkTransaction(
  tx: { to: Address; value?: bigint; data?: Hex },
  policy: Policy,
  getTokenPrice: (tokenAddress: Address) => Promise<number>,
  getNativePrice: () => Promise<number>,
  getTokenDecimals: (tokenAddress: Address) => Promise<number>,
  velocityLedger?: VelocityLedger
): Promise<{ allowed: boolean; reason?: string; valueUsd: number }> {
  const limitUsd = Number(policy.maxTxValueUsd) / 1e6;
  let txValueUsd = 0;

  // 1. Check expiration
  const currentTimestamp = BigInt(Math.floor(Date.now() / 1000));
  if (currentTimestamp > policy.validUntil) {
    return { allowed: false, reason: 'Policy has expired', valueUsd: 0 };
  }

  // 2. Validate native transfer value (in USD)
  const nativeValue = tx.value ?? 0n;
  if (nativeValue > 0n) {
    const nativePrice = await getNativePrice();
    txValueUsd = (Number(nativeValue) / 1e18) * nativePrice;
    if (txValueUsd > limitUsd) {
      return {
        allowed: false,
        reason: `Native transfer value ($${txValueUsd.toFixed(2)}) exceeds per-tx limit ($${limitUsd.toFixed(2)})`,
        valueUsd: txValueUsd,
      };
    }

    // Check allowed destinations for native transfer
    if (policy.allowedDestinations.length > 0) {
      const isAllowedDest = policy.allowedDestinations.some(
        (dest) => dest.toLowerCase() === tx.to.toLowerCase()
      );
      if (!isAllowedDest) {
        return { allowed: false, reason: `Recipient address ${tx.to} is not in allowed destinations list`, valueUsd: txValueUsd };
      }
    }
  }

  // 3. Inspect smart contract calls (e.g. ERC20 transfer/approve)
  if (tx.data && tx.data !== '0x') {
    try {
      const decoded = decodeFunctionData({
        abi: ERC20_ABI,
        data: tx.data,
      });

      const tokenAddress = tx.to;

      // Check if token is allowed
      if (policy.allowedTokens.length > 0) {
        const isAllowedToken = policy.allowedTokens.some(
          (t) => t.toLowerCase() === tokenAddress.toLowerCase()
        );
        if (!isAllowedToken) {
          return { allowed: false, reason: `Token ${tokenAddress} is not in allowed tokens list`, valueUsd: txValueUsd };
        }
      }

      if (decoded.functionName === 'transfer') {
        const [recipient, amount] = decoded.args;

        // Check recipient destination
        if (policy.allowedDestinations.length > 0) {
          const isAllowedDest = policy.allowedDestinations.some(
            (dest) => dest.toLowerCase() === recipient.toLowerCase()
          );
          if (!isAllowedDest) {
            return { allowed: false, reason: `Recipient ${recipient} is not in allowed destinations list`, valueUsd: txValueUsd };
          }
        }

        // Calculate transfer value in USD using on-chain token decimals + real price
        const tokenPrice = await getTokenPrice(tokenAddress);
        const tokenDecimals = await getTokenDecimals(tokenAddress);
        txValueUsd = (Number(amount) / Math.pow(10, tokenDecimals)) * tokenPrice;

        if (txValueUsd > limitUsd) {
          return {
            allowed: false,
            reason: `Transfer value ($${txValueUsd.toFixed(2)}) exceeds per-tx limit ($${limitUsd.toFixed(2)})`,
            valueUsd: txValueUsd,
          };
        }
      } else if (decoded.functionName === 'approve') {
        const [spender] = decoded.args;
        // Check spender
        if (policy.allowedDestinations.length > 0) {
          const isAllowedSpender = policy.allowedDestinations.some(
            (dest) => dest.toLowerCase() === spender.toLowerCase()
          );
          if (!isAllowedSpender) {
            return { allowed: false, reason: `Spender ${spender} is not in allowed destinations/spenders list`, valueUsd: txValueUsd };
          }
        }
      }
    } catch (err) {
      // If we cannot decode the transaction and the policy enforces limits, block unknown contract interactions
      return { allowed: false, reason: 'Unknown smart contract function call blocked by policy safety bounds', valueUsd: txValueUsd };
    }
  }

  // 4. Cumulative velocity limit over a rolling window (rate limiting). A per-tx
  // cap alone is bypassed by many sub-limit transfers; this enforces a ceiling
  // on total USD moved within `windowSeconds`.
  const windowCapUsd = Number(policy.maxWindowValueUsd) / 1e6;
  const windowSeconds = Number(policy.windowSeconds);
  if (velocityLedger && windowCapUsd > 0 && windowSeconds > 0) {
    const spent = velocityLedger.spentInWindow(policy.owner, windowSeconds);
    if (spent + txValueUsd > windowCapUsd) {
      return {
        allowed: false,
        reason: `Cumulative spend ($${(spent + txValueUsd).toFixed(2)}) would exceed window limit ($${windowCapUsd.toFixed(2)} per ${windowSeconds}s; $${spent.toFixed(2)} already spent)`,
        valueUsd: txValueUsd,
      };
    }
  }

  return { allowed: true, valueUsd: txValueUsd };
}
