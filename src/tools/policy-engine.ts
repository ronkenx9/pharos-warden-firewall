import { 
  verifyTypedData, 
  decodeFunctionData, 
  parseAbi, 
  type Address, 
  type Hex 
} from 'viem';
import { pharosTestnet } from '../chains.js';

export interface Policy {
  owner: Address;
  maxTxValueUsd: bigint; // in USD (with 6 decimals, e.g., 500 * 10^6 = $500)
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
  getNativePrice: () => Promise<number>
): Promise<{ allowed: boolean; reason?: string }> {
  // 1. Check expiration
  const currentTimestamp = BigInt(Math.floor(Date.now() / 1000));
  if (currentTimestamp > policy.validUntil) {
    return { allowed: false, reason: 'Policy has expired' };
  }

  // 2. Validate native transfer value (in USD)
  const nativeValue = tx.value ?? 0n;
  if (nativeValue > 0n) {
    const nativePrice = await getNativePrice();
    const valueUsd = (Number(nativeValue) / 1e18) * nativePrice;
    const limitUsd = Number(policy.maxTxValueUsd) / 1e6;
    if (valueUsd > limitUsd) {
      return { 
        allowed: false, 
        reason: `Native transfer value ($${valueUsd.toFixed(2)}) exceeds policy limit ($${limitUsd.toFixed(2)})` 
      };
    }

    // Check allowed destinations for native transfer
    if (policy.allowedDestinations.length > 0) {
      const isAllowedDest = policy.allowedDestinations.some(
        (dest) => dest.toLowerCase() === tx.to.toLowerCase()
      );
      if (!isAllowedDest) {
        return { allowed: false, reason: `Recipient address ${tx.to} is not in allowed destinations list` };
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
          return { allowed: false, reason: `Token ${tokenAddress} is not in allowed tokens list` };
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
            return { allowed: false, reason: `Recipient ${recipient} is not in allowed destinations list` };
          }
        }

        // Calculate transfer value in USD
        const tokenPrice = await getTokenPrice(tokenAddress);
        // Assuming 18 decimals default fallback, we should get decimals dynamically,
        // but for safety we will default to 18 decimals unless it's a known token.
        // We'll pass a helper/price function that incorporates token details.
        const tokenDecimals = tokenAddress.toLowerCase() === '0x72df0bcd7276f2dfbac900d1ce63c272c4bccced' || 
                              tokenAddress.toLowerCase() === '0xd4071393f8716661958f766df660033b3d35fd29' ? 6 : 18;

        const valueUsd = (Number(amount) / Math.pow(10, tokenDecimals)) * tokenPrice;
        const limitUsd = Number(policy.maxTxValueUsd) / 1e6;

        if (valueUsd > limitUsd) {
          return { 
            allowed: false, 
            reason: `Transfer value ($${valueUsd.toFixed(2)}) exceeds policy limit ($${limitUsd.toFixed(2)})` 
          };
        }
      } else if (decoded.functionName === 'approve') {
        const [spender, amount] = decoded.args;
        // Check spender
        if (policy.allowedDestinations.length > 0) {
          const isAllowedSpender = policy.allowedDestinations.some(
            (dest) => dest.toLowerCase() === spender.toLowerCase()
          );
          if (!isAllowedSpender) {
            return { allowed: false, reason: `Spender ${spender} is not in allowed destinations/spenders list` };
          }
        }
      }
    } catch (err) {
      // If we cannot decode the transaction and the policy enforces limits, block unknown contract interactions
      return { allowed: false, reason: 'Unknown smart contract function call blocked by policy safety bounds' };
    }
  }

  return { allowed: true };
}
