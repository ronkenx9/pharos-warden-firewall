---
name: pharos-warden-firewall
version: 1.0.0
description: Validates and executes EVM transactions on Pharos Network behind EIP-712 security policies.
authors:
  - roninxx
tags:
  - pharos
  - security
  - firewall
  - compliance
  - wallet
frameworks:
  - claude-code
  - codex
  - mcp
---

# Pharos Warden Firewall

A transaction firewall and EVM action wrapper for Pharos Network agents. It intercepts transactions (native or ERC20 transfers/approvals) and verifies them against cryptographic rules signed by the owner before execution.

## Trigger Phrases
- "Securely send [amount] [token] to [recipient]"
- "Send transaction under policy [policy]"
- "Verify firewall rules for [address]"
- "Transfer safely on Pharos"

## Invariants
- **Cryptographic Enforcement:** Every policy check validates the signature of the owner.
- **Fail-Closed:** If a transaction can't be decoded or doesn't match safety parameters, it is rejected by default.
