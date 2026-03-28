"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Clock3, LoaderCircle } from "lucide-react";
import { useWallet } from "@/components/wallet-provider";
import {
  actionLabels,
  escrowConfig,
  formatAddress,
  formatPercent,
  getDeal,
  getDealStatusLabel,
  isAdminAddress,
  raiseDispute,
  refundDeal,
  releaseDeal,
  resolveDispute,
  type DealView,
} from "@/lib/starkgate";

export function DealScreen() {
  const params = useParams<{ id: string }>();
  const dealId = params.id;
  const { account, address, connect, isConnecting } = useWallet();
  const [deal, setDeal] = useState<DealView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const refreshDeal = useCallback(async () => {
    setLoading(true);

    try {
      const nextDeal = await getDeal(dealId);
      setDeal(nextDeal);
      setMessage(null);
    } catch (caught) {
      const nextMessage =
        caught instanceof Error ? caught.message : "Unable to load this deal.";
      setMessage(nextMessage);
      setDeal(null);
    } finally {
      setLoading(false);
    }
  }, [dealId]);

  useEffect(() => {
    void refreshDeal();
  }, [refreshDeal]);

  const runAction = async (
    actionKey: keyof typeof actionLabels,
    handler: () => Promise<void>,
  ) => {
    if (!account) {
      setMessage("Connect the acting wallet first.");
      return;
    }

    setBusyAction(actionKey);
    setMessage(`${actionLabels[actionKey]} transaction submitted...`);

    try {
      await handler();
      await refreshDeal();
      setMessage(`${actionLabels[actionKey]} completed successfully.`);
    } catch (caught) {
      const nextMessage =
        caught instanceof Error ? caught.message : "Transaction failed.";
      setMessage(nextMessage);
    } finally {
      setBusyAction(null);
    }
  };

  const canActAsPayer =
    !!address && !!deal && address.toLowerCase() === deal.payer.toLowerCase();
  const canActAsReceiver =
    !!address && !!deal && address.toLowerCase() === deal.receiver.toLowerCase();
  const canActAsAdmin = !!address && isAdminAddress(address);

  return (
    <main className="section-grid min-h-screen px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-white/70 px-4 py-2 text-sm font-medium transition hover:bg-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to create deal
          </Link>

          {!address ? (
            <button
              type="button"
              onClick={connect}
              disabled={isConnecting}
              className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-60"
            >
              {isConnecting ? "Connecting..." : "Connect wallet"}
            </button>
          ) : (
            <div className="rounded-full border border-[var(--line)] bg-white/70 px-4 py-2 text-sm">
              Active wallet {formatAddress(address)}
            </div>
          )}
        </div>

        {loading ? (
          <div className="glass flex min-h-[18rem] items-center justify-center rounded-[2rem]">
            <div className="inline-flex items-center gap-3 text-sm text-[var(--muted)]">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              Loading deal #{dealId}...
            </div>
          </div>
        ) : !deal ? (
          <div className="glass rounded-[2rem] p-8">
            <h1 className="text-2xl font-semibold">Deal not found</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              Check that the deployed contract address is correct and that deal #
              {dealId} exists on Starknet Mainnet.
            </p>
          </div>
        ) : (
          <>
            <section className="glass rounded-[2rem] p-6 sm:p-8">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-3">
                  <div className="text-sm uppercase tracking-[0.22em] text-[var(--muted)]">
                    Deal dashboard
                  </div>
                  <h1 className="text-3xl font-semibold sm:text-4xl">Deal #{deal.id}</h1>
                  <div className="inline-flex rounded-full border border-[var(--line)] bg-white/75 px-3 py-1 text-sm font-medium">
                    {getDealStatusLabel(deal)}
                  </div>
                </div>

                <div className="grid w-full gap-3 sm:grid-cols-2 lg:max-w-xl">
                  <StatCard label="Payer" value={formatAddress(deal.payer)} />
                  <StatCard label="Receiver" value={formatAddress(deal.receiver)} />
                  <StatCard label="Arbiter" value={formatAddress(deal.arbiter)} />
                  <StatCard
                    label="Amount"
                    value={`${deal.amountFormatted} ${deal.tokenSymbol}`}
                  />
                </div>
              </div>
            </section>

            <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)]">
              <div className="glass rounded-[2rem] p-6">
                <h2 className="text-xl font-semibold">Deal details</h2>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <DetailCard label="Deposited">
                    {deal.deposited ? "Yes" : "No"}
                  </DetailCard>
                  <DetailCard label="Disputed">
                    {deal.disputed ? "Yes" : "No"}
                  </DetailCard>
                  <DetailCard label="Completed">
                    {deal.completed ? "Yes" : "No"}
                  </DetailCard>
                  <DetailCard label="Fee">
                    {formatPercent(Number(deal.feePercent))}
                  </DetailCard>
                </div>

                <div className="mt-6 rounded-[1.5rem] border border-[var(--line)] bg-white/80 p-5">
                  <div className="flex items-center gap-2 text-sm font-medium text-[var(--muted)]">
                    <Clock3 className="h-4 w-4" />
                    Fee breakdown
                  </div>
                  <div className="mt-4 space-y-2 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--muted)]">Escrowed amount</span>
                      <span>
                        {deal.amountFormatted} {deal.tokenSymbol}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--muted)]">
                        Platform fee ({formatPercent(Number(deal.feePercent))})
                      </span>
                      <span>
                        {deal.feeFormatted} {deal.tokenSymbol}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-semibold">
                      <span>Receiver gets on success</span>
                      <span>
                        {deal.receiverAmountFormatted} {deal.tokenSymbol}
                      </span>
                    </div>
                  </div>
                </div>

                {message ? (
                  <div className="mt-6 rounded-[1.35rem] border border-[var(--line)] bg-white/70 px-4 py-3 text-sm text-[var(--muted)]">
                    {message}
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col gap-6">
                <section className="glass rounded-[2rem] p-6">
                  <h2 className="text-xl font-semibold">Payer controls</h2>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Only the payer can release the funds or request a refund while
                    there is no dispute.
                  </p>
                  <div className="mt-5 grid gap-3">
                    <ActionButton
                      disabled={!canActAsPayer || deal.completed || deal.disputed}
                      loading={busyAction === "release"}
                      label="Release funds"
                      onClick={() =>
                        runAction("release", async () => {
                          await releaseDeal(account!, deal.id);
                        })
                      }
                    />
                    <ActionButton
                      disabled={!canActAsPayer || deal.completed || deal.disputed}
                      loading={busyAction === "refund"}
                      label="Refund payer"
                      tone="secondary"
                      onClick={() =>
                        runAction("refund", async () => {
                          await refundDeal(account!, deal.id);
                        })
                      }
                    />
                    <ActionButton
                      disabled={
                        (!canActAsPayer && !canActAsReceiver) ||
                        deal.completed ||
                        deal.disputed
                      }
                      loading={busyAction === "dispute"}
                      label="Raise dispute"
                      tone="danger"
                      onClick={() =>
                        runAction("dispute", async () => {
                          await raiseDispute(account!, deal.id);
                        })
                      }
                    />
                  </div>
                </section>

                <section className="glass rounded-[2rem] p-6">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-5 w-5 text-[var(--brand)]" />
                    <h2 className="text-xl font-semibold">Admin panel</h2>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                    Visible only to the configured arbiter wallet.
                  </p>

                  {canActAsAdmin ? (
                    <div className="mt-5 grid gap-3">
                      <ActionButton
                        disabled={!deal.disputed || deal.completed}
                        loading={busyAction === "resolveRelease"}
                        label="Pay receiver"
                        onClick={() =>
                          runAction("resolveRelease", async () => {
                            await resolveDispute(account!, deal.id, true);
                          })
                        }
                      />
                      <ActionButton
                        disabled={!deal.disputed || deal.completed}
                        loading={busyAction === "resolveRefund"}
                        label="Refund payer"
                        tone="secondary"
                        onClick={() =>
                          runAction("resolveRefund", async () => {
                            await resolveDispute(account!, deal.id, false);
                          })
                        }
                      />
                    </div>
                  ) : (
                    <div className="mt-5 rounded-[1.35rem] border border-dashed border-[var(--line)] px-4 py-4 text-sm text-[var(--muted)]">
                      Connect the arbiter wallet ({formatAddress(escrowConfig.arbiterAddress)}) to
                      resolve disputes.
                    </div>
                  )}
                </section>
              </div>
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.35rem] border border-[var(--line)] bg-white/75 p-4">
      <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
        {label}
      </div>
      <div className="mt-2 font-medium">{value}</div>
    </div>
  );
}

function DetailCard({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[1.35rem] border border-[var(--line)] bg-white/75 p-4">
      <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
        {label}
      </div>
      <div className="mt-2 text-lg font-semibold">{children}</div>
    </div>
  );
}

function ActionButton({
  disabled,
  label,
  loading,
  onClick,
  tone = "primary",
}: {
  disabled: boolean;
  label: string;
  loading: boolean;
  onClick: () => void;
  tone?: "primary" | "secondary" | "danger";
}) {
  const className =
    tone === "primary"
      ? "bg-[var(--brand)] text-white hover:bg-[var(--brand-deep)]"
      : tone === "danger"
        ? "bg-[var(--danger)] text-white hover:opacity-90"
        : "border border-[var(--line)] bg-white/75 text-[var(--foreground)] hover:bg-white";

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      className={`rounded-full px-4 py-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {loading ? "Processing..." : label}
    </button>
  );
}
