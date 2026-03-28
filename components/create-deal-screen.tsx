"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowRight, Landmark, Scale, ShieldCheck, Wallet } from "lucide-react";
import { useWallet } from "@/components/wallet-provider";
import {
  createAndDepositDeal,
  escrowConfig,
  formatAddress,
  formatPercent,
  getExplorerContractUrl,
  supportedTokens,
  type SupportedTokenSymbol,
} from "@/lib/starkgate";
import { addRecentDeal, getRecentDeals } from "@/lib/storage";

export function CreateDealScreen() {
  const router = useRouter();
  const { account, address, username, connect, disconnect, isConnecting, error } =
    useWallet();
  const [receiver, setReceiver] = useState("");
  const [amount, setAmount] = useState("");
  const [tokenSymbol, setTokenSymbol] = useState<SupportedTokenSymbol>("STRK");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [recentDeals, setRecentDeals] = useState(() => getRecentDeals());
  const explorerUrl = getExplorerContractUrl();
  const selectedToken = supportedTokens[tokenSymbol];

  const amountValue = Number(amount || "0");
  const feeAmount = Number.isFinite(amountValue)
    ? (amountValue * escrowConfig.feePercent) / 100
    : 0;
  const receiverAmount = Math.max(amountValue - feeAmount, 0);

  const stats = useMemo(
    () => [
      { label: "Network", value: "Starknet Mainnet", icon: ShieldCheck },
      {
        label: "Assets",
        value: "STRK",
        icon: Landmark,
      },
      {
        label: "Dispute arbiter",
        value: formatAddress(escrowConfig.arbiterAddress),
        icon: Scale,
      },
    ],
    [],
  );

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!account || !address) {
      setNotice("Connect Argent X or Braavos before creating a deal.");
      return;
    }

    if (!receiver || !amount) {
      setNotice("Receiver address and amount are both required.");
      return;
    }

    setPending(true);
    setNotice(
      `Creating deal, approving ${selectedToken.symbol}, and depositing funds...`,
    );

    try {
      const result = await createAndDepositDeal({
        account,
        receiver,
        amount,
        token: selectedToken,
      });

      addRecentDeal({
        dealId: result.dealId,
        receiver,
        amount,
        tokenSymbol: selectedToken.symbol,
      });

      setRecentDeals(getRecentDeals());
      setNotice(`Deal #${result.dealId} funded successfully.`);
      router.push(`/deal/${result.dealId}`);
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Failed to create the deal.";
      setNotice(message);
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="section-grid min-h-screen px-4 py-6 text-[var(--foreground)] sm:px-6 lg:px-10">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <section className="glass relative overflow-hidden rounded-[2rem] p-6 sm:p-8">
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-r from-[rgba(199,90,32,0.18)] via-transparent to-[rgba(11,110,79,0.12)]" />
          <div className="relative flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl space-y-5">
              <span className="inline-flex rounded-full border border-[var(--line)] bg-white/70 px-3 py-1 text-xs font-medium tracking-[0.24em] uppercase text-[var(--muted)]">
                Starkgate Escrow
              </span>
              <div className="space-y-3">
                <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl">
                  Lock STRK on Starknet, release only when both sides are ready.
                </h1>
                <p className="max-w-2xl text-base leading-7 text-[var(--muted)] sm:text-lg">
                  Create a peer-to-peer escrow deal in STRK, hold funds
                  inside a Cairo contract, and let an arbiter step in only when
                  there is a dispute.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {stats.map(({ label, value, icon: Icon }) => (
                  <div
                    key={label}
                    className="rounded-[1.5rem] border border-[var(--line)] bg-white/70 p-4"
                  >
                    <Icon className="mb-3 h-5 w-5 text-[var(--brand)]" />
                    <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                      {label}
                    </div>
                    <div className="mt-1 text-sm font-semibold sm:text-base">
                      {value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass w-full max-w-md rounded-[1.75rem] border-white/70 p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm uppercase tracking-[0.22em] text-[var(--muted)]">
                    Wallet
                  </div>
                  <div className="mt-1 font-medium">
                    {address ? formatAddress(address) : "Not connected"}
                  </div>
                  {username ? (
                    <div className="mt-1 text-sm text-[var(--muted)]">
                      Signed in as {username}
                    </div>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={address ? disconnect : connect}
                  disabled={isConnecting}
                  className="inline-flex items-center gap-2 rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Wallet className="h-4 w-4" />
                  {isConnecting
                    ? "Connecting..."
                    : address
                      ? "Disconnect"
                      : "Connect wallet"}
                </button>
              </div>
              {error ? (
                <p className="mt-4 rounded-2xl bg-[rgba(159,18,57,0.08)] px-4 py-3 text-sm text-[var(--danger)]">
                  {error}
                </p>
              ) : null}
              <div className="mt-5 rounded-[1.4rem] border border-[var(--line)] bg-[var(--card-strong)] p-4 text-sm text-[var(--muted)]">
                Wallet connection uses browser extensions on Starknet Mainnet
                with explicit RPC and chain validation, so fetch errors from other
                app calls do not block connect.
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
          <form onSubmit={submit} className="glass rounded-[2rem] p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-2xl font-semibold">Create Deal</h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--muted)]">
                  One transaction handles the full opening flow: approve the
                  STRK, create the deal, and deposit the funds into escrow.
                </p>
              </div>
              {explorerUrl ? (
                <a
                  href={explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-[var(--line)] px-4 py-2 text-sm font-medium transition hover:bg-white/60"
                >
                  View contract
                </a>
              ) : (
                <div className="rounded-full border border-dashed border-[var(--line)] px-4 py-2 text-sm text-[var(--muted)]">
                  Add contract env to enable on-chain actions
                </div>
              )}
            </div>

            <div className="mt-8 grid gap-5">
              <label className="space-y-2">
                <span className="text-sm font-medium text-[var(--muted)]">
                  Receiver address
                </span>
                <input
                  value={receiver}
                  onChange={(event) => setReceiver(event.target.value)}
                  placeholder="0xReceiver..."
                  className="w-full rounded-[1.2rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-sm outline-none transition focus:border-[var(--brand)]"
                />
              </label>

              <label className="space-y-2">
                <span className="text-sm font-medium text-[var(--muted)]">
                  Token
                </span>
                <select
                  value={tokenSymbol}
                  onChange={(event) =>
                    setTokenSymbol(event.target.value as SupportedTokenSymbol)
                  }
                  className="w-full rounded-[1.2rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-sm outline-none transition focus:border-[var(--brand)]"
                >
                  {Object.values(supportedTokens).map((token) => (
                    <option key={token.address} value={token.symbol}>
                      {token.symbol}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-2">
                <span className="text-sm font-medium text-[var(--muted)]">
                  Amount ({selectedToken.symbol})
                </span>
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="100"
                  inputMode="decimal"
                  className="w-full rounded-[1.2rem] border border-[var(--line)] bg-white/80 px-4 py-3 text-sm outline-none transition focus:border-[var(--brand)]"
                />
              </label>

              <div className="rounded-[1.5rem] border border-[var(--line)] bg-white/80 p-5">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[var(--muted)]">Amount</span>
                  <span>
                    {amountValue || 0} {selectedToken.symbol}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="text-[var(--muted)]">
                    Fee ({formatPercent(escrowConfig.feePercent)})
                  </span>
                  <span>
                    {feeAmount.toFixed(4)} {selectedToken.symbol}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm font-semibold">
                  <span>Receiver gets</span>
                  <span>
                    {receiverAmount.toFixed(4)} {selectedToken.symbol}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={pending}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand)] px-5 py-3 font-medium text-white transition hover:bg-[var(--brand-deep)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {pending ? "Submitting..." : `Create + Deposit ${selectedToken.symbol}`}
                <ArrowRight className="h-4 w-4" />
              </button>

              {notice ? (
                <div className="rounded-[1.3rem] border border-[var(--line)] bg-white/75 px-4 py-3 text-sm text-[var(--muted)]">
                  {notice}
                </div>
              ) : null}
            </div>
          </form>

          <div className="flex flex-col gap-6">
            <section className="glass rounded-[2rem] p-6">
              <h2 className="text-xl font-semibold">How it works</h2>
              <div className="mt-5 grid gap-4">
                {[
                  `Payer creates a deal and deposits ${selectedToken.symbol} into the escrow contract.`,
                  "Receiver delivers the item or service off-chain.",
                  "Payer can release the funds, refund the deal, or open a dispute.",
                  "The arbiter only steps in after a dispute is raised.",
                ].map((item, index) => (
                  <div
                    key={item}
                    className="flex gap-3 rounded-[1.35rem] border border-[var(--line)] bg-white/70 p-4"
                  >
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[rgba(199,90,32,0.12)] font-mono text-sm font-semibold text-[var(--brand)]">
                      0{index + 1}
                    </div>
                    <p className="text-sm leading-6 text-[var(--muted)]">{item}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="glass rounded-[2rem] p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">Recent deals</h2>
                <span className="text-sm text-[var(--muted)]">
                  Stored in your browser
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {recentDeals.length ? (
                  recentDeals.map((deal) => (
                    <Link
                      key={deal.dealId}
                      href={`/deal/${deal.dealId}`}
                      className="flex items-center justify-between rounded-[1.3rem] border border-[var(--line)] bg-white/70 px-4 py-3 transition hover:bg-white"
                    >
                      <div>
                        <div className="text-sm font-semibold">Deal #{deal.dealId}</div>
                        <div className="mt-1 text-xs text-[var(--muted)]">
                          Receiver {formatAddress(deal.receiver)}
                        </div>
                      </div>
                      <div className="text-sm font-medium">
                        {deal.amount} {deal.tokenSymbol}
                      </div>
                    </Link>
                  ))
                ) : (
                  <div className="rounded-[1.3rem] border border-dashed border-[var(--line)] px-4 py-5 text-sm text-[var(--muted)]">
                    Your newly created deals will appear here for quick access.
                  </div>
                )}
              </div>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}
