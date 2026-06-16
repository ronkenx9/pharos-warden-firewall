# Pharos Warden Firewall

> An EIP-712 transaction firewall for Pharos agents — fail-closed by default.

A Pharos agent Skill that wraps EVM transfers and approvals behind a **cryptographically signed safety policy**. Every outgoing transaction is checked against owner-signed rules before it can broadcast.

```
TX ──▶ VERIFY POLICY SIG ──▶ DECODE & CHECK ──▶ ALLOW / BLOCK ──▶ broadcast
        EIP-712              limits, tokens,      fail-closed
                             destinations, expiry
```

## What it does
1. **Policy verification** — validates the owner's EIP-712 signature over the policy.
2. **Transaction inspection** — decodes native transfers and ERC-20 `transfer`/`approve`.
3. **Rule enforcement** — USD value caps, allowed tokens, allowed destinations, expiry.
4. **Execution** — broadcasts only if every check passes.

## Invariants
- **Cryptographic enforcement** — every check requires a valid owner signature.
- **Fail-closed** — anything that can't be decoded or doesn't match the policy is **rejected by default**.
- **Accurate valuation** — ERC-20 decimals are resolved on-chain (`decimals()`), not guessed, so USD caps are correct for arbitrary tokens.

## Policy (EIP-712)
`owner, maxTxValueUsd, allowedTokens[], allowedDestinations[], validUntil` — signed under domain `PharosWardenFirewall v1` on chain `688689`.

## Quickstart
```bash
npm install
cp .env.example .env        # PHAROS_RPC_URL, WALLET_PRIVATE_KEY
npm run build

npm run dev                 # CLI demo
npm run mcp                 # MCP server (PHAROS_FIREWALL_TRANSFER)
```

## Network
Pharos Atlantic testnet — chain id `688689`, RPC `https://atlantic.dplabs-internal.com`, explorer `https://atlantic.pharosscan.xyz`.

## Composition (Phase 2)
Wraps settlement from [`pharos-agent-pay`](https://github.com/ronkenx9/pharos-agent-pay) under a signed policy, and consumes allowlists informed by [`pharos-identity-auditor`](https://github.com/ronkenx9/pharos-identity-auditor).

See [SKILL.md](./SKILL.md) for the full action reference. MIT.
