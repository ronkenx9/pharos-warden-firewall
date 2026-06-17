import dotenv from 'dotenv';
import minimist from 'minimist';
import { privateKeyToAccount } from 'viem/accounts';
import { type Hex, type Address } from 'viem';
import { verifyPolicySignature, checkTransaction, type Policy, WARDEN_DOMAIN, WARDEN_TYPES } from './tools/policy-engine.js';

dotenv.config();

async function main() {
  const args = minimist(process.argv.slice(2), {
    string: ['key', 'to', 'amount', 'token'],
  });

  const cmd = args._[0];

  if (cmd === 'sign-policy') {
    const key = args.key || process.env.WALLET_PRIVATE_KEY;
    if (!key) {
      console.error('Error: Private key is required to sign the policy. Use --key <privateKey>');
      process.exit(1);
    }

    const account = privateKeyToAccount(key as Hex);
    const validUntil = BigInt(Math.floor(Date.now() / 1000) + 86400 * 30); // 30 days limit
    
    const policy: Policy = {
      owner: account.address,
      maxTxValueUsd: 500n * 1000000n, // $500 per-tx limit
      maxWindowValueUsd: 2000n * 1000000n, // $2000 cumulative limit...
      windowSeconds: 86400n, // ...per 24h rolling window
      allowedTokens: [], // all tokens allowed
      allowedDestinations: [], // all destinations allowed
      validUntil,
    };

    console.log('\n--- Policy Definition ---');
    console.log(JSON.stringify(policy, (k, v) => typeof v === 'bigint' ? v.toString() : v, 2));

    const signature = await account.signTypedData({
      domain: WARDEN_DOMAIN,
      types: WARDEN_TYPES,
      primaryType: 'Policy',
      message: policy,
    });

    console.log('\n--- Cryptographic Signature ---');
    console.log(signature);
    console.log('\nUse these parameters to authorize transactions in MCP or API calls.\n');
  } else {
    console.log('Pharos Warden Firewall CLI');
    console.log('Commands:');
    console.log('  sign-policy --key <private_key>   - Generates a signed $500 safety policy');
    console.log('Example:');
    console.log('  npm run dev sign-policy');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
