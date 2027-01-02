# Contract Guard

The `/api/smart-money?mode=contract-guard` endpoint is a conservative, read-only first-pass verifier. It never signs transactions and never submits orders.

## Server configuration

Configure one or more HTTPS RPC endpoints as Vercel server-side environment variables:

- `SOLANA_RPC_URL`
- `ETHEREUM_RPC_URL`
- `BASE_RPC_URL`
- `BSC_RPC_URL`

Do not put provider URLs containing credentials in frontend code or commit them to Git. Redeploy after setting environment variables.

## Current checks

### Solana
- Confirms the mint account exists and is owned by a known SPL Token program.
- Reads mint initialization, supply, decimals, mint authority and freeze authority.
- Samples the largest token accounts and calculates their combined share of supply.

### EVM (Ethereum, Base, BNB Chain)
- Confirms contract bytecode exists.
- Attempts standard `totalSupply()` and `decimals()` calls.

## Deliberate limitations

This is not a full audit. It does not yet verify LP locks/burns, honeypot/sellability, transfer taxes, proxy/admin ownership, all holders, creator/deployer history, wallet clusters, bundled buys or sniper activity. Solana's top-account sample is not a complete holder census.

For that reason, current successful checks return `WARNING`, never `VERIFIED`. Missing RPC configuration or failed checks also cannot approve a token. Only invalid/non-token accounts are marked `BLOCKED`.

## Paper execution policy

A token must not be automatically paper-traded based on discovery scores or this first-pass guard. The frontend displays the check result for manual research; no Contract Guard result currently sets execution eligibility to true. A later implementation must add independent sellability, liquidity, LP and wallet-risk evidence and tests before any approval state can be considered.
