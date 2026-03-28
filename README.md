# Starkgate Escrow

Starkgate Escrow is a demo-ready P2P escrow app for Starknet Mainnet built with Next.js App Router, TypeScript, Tailwind CSS, starknet.js, get-starknet, and a Cairo smart contract.

## What it does

- Lets a buyer create a STRK escrow for a seller.
- Locks STRK inside the escrow contract after `deposit`.
- Lets the buyer release funds in the happy path.
- Lets either side raise a dispute.
- Lets the arbiter resolve the dispute and choose the winner.
- Deducts a platform fee on seller payouts.

## Stack

- Next.js 16 App Router
- React 19
- Tailwind CSS 4
- starknet.js 9.x
- @starknet-io/get-starknet
- Cairo / Scarb smart contract package

## Project structure

```text
app/                    Next.js routes
components/             Client UI and wallet provider
lib/                    Starknet, wallet, ABI, and local helpers
cairo/                  Starknet Cairo contract package
```

## Environment setup

Copy `.env.example` to `.env.local` and fill in your deployed values:

```bash
cp .env.example .env.local
```

Required frontend variables:

- `NEXT_PUBLIC_STARKGATE_ESCROW_ADDRESS`
- `NEXT_PUBLIC_STARKGATE_ARBITER_ADDRESS`
- `NEXT_PUBLIC_STARKGATE_PLATFORM_ADDRESS`

Optional:

- `NEXT_PUBLIC_STARKGATE_RPC_URL`
- `NEXT_PUBLIC_STARKGATE_FEE_PERCENT`

## Run the frontend

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Wallet integration

This app uses browser extension wallets on Starknet Mainnet:

- `@starknet-io/get-starknet` for Argent X / Braavos discovery and reconnect
- `WalletAccount.connect(...)` for the mainnet account object
- `account.execute(...)` for create, deposit, release, refund, and dispute actions

## Smart contract

The production Cairo contract lives at [cairo/src/lib.cairo](/Users/shuhaib s/OneDrive/Documents/escrow/cairo/src/lib.cairo). It exposes:

- `create_escrow(buyer, seller, amount)`
- `deposit(escrow_id)`
- `release_funds(escrow_id)`
- `raise_dispute(escrow_id)`
- `resolve_dispute(escrow_id, seller_wins)`
- `get_escrow(escrow_id)`
- `get_next_escrow_id()`
- `get_strk_token()`
- `get_platform_fee_bps()`

### Contract rules enforced

- Funds are transferred into the contract only during `deposit`.
- Double release is blocked by strict status transitions.
- Buyer and arbiter permissions are checked on every state-changing path.
- Disputes can only be resolved by the configured arbiter.
- A non-reentrancy lock wraps token transfers.
- Platform fee is only charged when the seller wins.

## Compile the Cairo contract

Install Scarb and Starkli first, then from the `cairo/` directory run:

```bash
scarb build
```

## Deploy to Starknet Mainnet

Example flow with `starkli` after building:

```bash
starkli declare target/dev/starkgate_escrow_production_escrow.contract_class.json \
  --rpc https://api.cartridge.gg/x/starknet/mainnet \
  --account <ACCOUNT_ALIAS> \
  --keystore <PATH_TO_KEYSTORE>

starkli deploy <CLASS_HASH> \
  <ARBITER_ADDRESS> \
  <PLATFORM_ADDRESS> \
  <STRK_TOKEN_ADDRESS> \
  200 \
  --rpc https://api.cartridge.gg/x/starknet/mainnet \
  --account <ACCOUNT_ALIAS> \
  --keystore <PATH_TO_KEYSTORE>
```

The constructor arguments are:

1. `arbiter`
2. `platform`
3. `strk_token`
4. `platform_fee_bps`

After deployment, place the deployed contract address and matching actor addresses into `.env.local`.

## Example test flow

1. Connect the payer wallet on `/`.
2. Enter the seller address and amount.
3. Buyer creates the escrow and calls `deposit`.
4. Confirm the batched transaction.
5. Open `/deal/<id>`.
6. To complete successfully, buyer calls `release_funds`.
7. To test disputes, buyer or seller calls `raise_dispute`.
8. Arbiter calls `resolve_dispute(escrow_id, true)` to pay the seller.
9. Arbiter calls `resolve_dispute(escrow_id, false)` to refund the buyer.

## Notes

- The UI reads deal state directly from the Starknet contract.
- Recent deal links are cached in browser local storage for convenience.
- If `scarb` or `starkli` are not installed locally yet, install them before compiling or deploying the contract.

## Resources used

- [Starknet Docs](https://docs.starknet.io/)
- [The Cairo Book](https://book.cairo-lang.org/)
- [starknet.js](https://www.starknetjs.com/)
- [Starkli](https://github.com/xJonathanLEI/starkli)
- [Scarb](https://docs.swmansion.com/scarb/)
- [Next.js Docs](https://nextjs.org/docs)
- [Tailwind CSS Docs](https://tailwindcss.com/docs)
