"use client";

import {
  CallData,
  Contract,
  RpcProvider,
  WalletAccount,
  cairo,
  constants,
  validateAndParseAddress,
} from "starknet";
import { Amount, fromAddress, mainnetTokens, type Token } from "starkzap";
import { starkgateEscrowAbi } from "@/lib/abi/starkgate-escrow";

const FALLBACK_LAVA_RPC_URL = "https://rpc.starknet.lava.build";
const ZERO_ADDRESS =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

const rawRpcUrl =
  process.env.NEXT_PUBLIC_STARKGATE_RPC_URL ?? FALLBACK_LAVA_RPC_URL;

export const supportedTokens = {
  STRK: mainnetTokens.STRK,
} as const satisfies Record<string, Token>;

export type SupportedTokenSymbol = keyof typeof supportedTokens;

export const escrowConfig = {
  rpcUrl: rawRpcUrl,
  escrowAddress: process.env.NEXT_PUBLIC_STARKGATE_ESCROW_ADDRESS ?? ZERO_ADDRESS,
  arbiterAddress: process.env.NEXT_PUBLIC_STARKGATE_ARBITER_ADDRESS ?? ZERO_ADDRESS,
  platformAddress:
    process.env.NEXT_PUBLIC_STARKGATE_PLATFORM_ADDRESS ?? ZERO_ADDRESS,
  feePercent: Number(process.env.NEXT_PUBLIC_STARKGATE_FEE_PERCENT ?? "2"),
  chainId: constants.StarknetChainId.SN_MAIN,
};

export const provider = new RpcProvider({ nodeUrl: escrowConfig.rpcUrl });

export type DealView = {
  id: string;
  payer: string;
  receiver: string;
  tokenAddress: string;
  token: Token;
  arbiter: string;
  platform: string;
  amount: bigint;
  amountFormatted: string;
  deposited: boolean;
  disputed: boolean;
  completed: boolean;
  feePercent: bigint;
  feeFormatted: string;
  receiverAmountFormatted: string;
  tokenSymbol: string;
};

export const actionLabels = {
  release: "Release",
  refund: "Refund",
  dispute: "Raise dispute",
  resolveRelease: "Admin payout",
  resolveRefund: "Admin refund",
} as const;

function normalizeRpcError(caught: unknown): never {
  const message =
    caught instanceof Error ? caught.message : typeof caught === "string" ? caught : "";

  if (message.includes("Contract not found")) {
    throw new Error(
      "The configured escrow contract is not deployed on Starknet Mainnet. Update NEXT_PUBLIC_STARKGATE_ESCROW_ADDRESS to the real deployed contract address.",
    );
  }

  if (message.includes("Failed to fetch")) {
    throw new Error(
      "Unable to reach the Starknet RPC right now. Check your internet connection or switch to another mainnet RPC.",
    );
  }

  throw caught instanceof Error ? caught : new Error("Unexpected Starknet error.");
}

function assertConfiguredAddress(value: string, label: string) {
  if (!value || /^0x0+$/i.test(value) || value === "0x") {
    throw new Error(
      `${label} is not configured. Set the matching NEXT_PUBLIC_ env var first.`,
    );
  }

  return validateAndParseAddress(value);
}

function getEscrowContract(account?: RpcProvider) {
  const target = account ?? provider;
  const address = assertConfiguredAddress(
    escrowConfig.escrowAddress,
    "Escrow contract address",
  );

  return new Contract({
    abi: starkgateEscrowAbi,
    address,
    providerOrAccount: target,
  });
}

function assertAbiFunction(name: string) {
  const hasFunction = starkgateEscrowAbi.some(
    (item) => item.type === "function" && item.name === name,
  );

  if (!hasFunction) {
    throw new Error(
      `The configured escrow ABI does not include "${name}". Rebuild the Cairo contract and refresh the frontend ABI.`,
    );
  }
}

export function getMainnetProvider() {
  return provider;
}

export async function assertMainnetChain(walletProvider: {
  request: (call: {
    type: "wallet_requestChainId";
    params?: { api_version?: string };
  }) => Promise<string>;
}) {
  const chainId = await walletProvider.request({
    type: "wallet_requestChainId",
  });

  if (chainId !== escrowConfig.chainId) {
    throw new Error(
      "Wallet is connected to the wrong Starknet network. Please switch to Starknet Mainnet in Argent X or Braavos.",
    );
  }

  return chainId;
}

function toBigIntValue(
  value:
    | bigint
    | number
    | string
    | { low: bigint | number | string; high: bigint | number | string },
) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (typeof value === "string") return BigInt(value);

  const low = BigInt(value.low);
  const high = BigInt(value.high);
  return low + (high << 128n);
}

function toBool(value: boolean | number | string) {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  return value === "0x1" || value === "1" || value.toLowerCase() === "true";
}

export function getTokenByAddress(address: string): Token {
  const normalized = address.toLowerCase();
  const knownToken = Object.values(supportedTokens).find(
    (token) => token.address.toLowerCase() === normalized,
  );

  if (knownToken) {
    return knownToken;
  }

  return {
    name: "ERC20 Token",
    address: fromAddress(address),
    decimals: 18,
    symbol: "TOKEN",
  };
}

function parseDealView(id: string, rawDeal: Record<string, unknown>): DealView {
  const tokenAddress = String(rawDeal.token);
  const token = getTokenByAddress(tokenAddress);
  const amountBase = toBigIntValue(
    rawDeal.amount as { low: bigint | string; high: bigint | string },
  );
  const feePercent = toBigIntValue(
    rawDeal.fee_percent as { low: bigint | string; high: bigint | string },
  );
  const feeBase = (amountBase * feePercent) / 100n;
  const receiverBase = amountBase - feeBase;

  return {
    id,
    payer: String(rawDeal.payer),
    receiver: String(rawDeal.receiver),
    tokenAddress,
    token,
    arbiter: String(rawDeal.arbiter),
    platform: String(rawDeal.platform),
    amount: amountBase,
    amountFormatted: Amount.fromRaw(amountBase, token).toUnit(),
    deposited: toBool(rawDeal.deposited as boolean | number | string),
    disputed: toBool(rawDeal.disputed as boolean | number | string),
    completed: toBool(rawDeal.completed as boolean | number | string),
    feePercent,
    feeFormatted: Amount.fromRaw(feeBase, token).toUnit(),
    receiverAmountFormatted: Amount.fromRaw(receiverBase, token).toUnit(),
    tokenSymbol: token.symbol,
  };
}

export async function getDeal(id: string) {
  try {
    assertAbiFunction("get_deal");
    const contract = getEscrowContract();
    const rawDeal = (await contract.get_deal(BigInt(id))) as Record<string, unknown>;
    return parseDealView(id, rawDeal);
  } catch (caught) {
    normalizeRpcError(caught);
  }
}

export async function getNextDealId() {
  try {
    assertAbiFunction("get_next_deal_id");
    const contract = getEscrowContract();
    const response = await contract.get_next_deal_id();
    return BigInt(response).toString();
  } catch (caught) {
    normalizeRpcError(caught);
  }
}

export async function createAndDepositDeal({
  account,
  receiver,
  amount,
  token,
}: {
  account: WalletAccount;
  receiver: string;
  amount: string;
  token: Token;
}) {
  const contractAddress = assertConfiguredAddress(
    escrowConfig.escrowAddress,
    "Escrow contract address",
  );
  const receiverAddress = fromAddress(validateAndParseAddress(receiver.trim()));
  const amountValue = Amount.parse(amount, token);
  const dealId = await getNextDealId();

  if (token.address.toLowerCase() !== supportedTokens.STRK.address.toLowerCase()) {
    throw new Error("This deployed Starknet escrow contract currently supports STRK only.");
  }

  await assertMainnetChain(
    account.walletProvider as Parameters<typeof assertMainnetChain>[0],
  );

  const tx = await account.execute([
    {
      contractAddress: token.address,
      entrypoint: "approve",
      calldata: CallData.compile({
        spender: fromAddress(contractAddress),
        amount: cairo.uint256(amountValue.toBase()),
      }),
    },
    {
      contractAddress,
      entrypoint: "create_deal",
      calldata: CallData.compile({
        receiver: receiverAddress,
        token: fromAddress(token.address),
        amount: cairo.uint256(amountValue.toBase()),
      }),
    },
    {
      contractAddress,
      entrypoint: "deposit",
      calldata: CallData.compile({
        deal_id: BigInt(dealId),
      }),
    },
  ]);

  try {
    await provider.waitForTransaction(tx.transaction_hash);
    return { dealId, txHash: tx.transaction_hash };
  } catch (caught) {
    normalizeRpcError(caught);
  }
}

async function executeEscrowAction(
  account: WalletAccount,
  entrypoint: "release" | "refund" | "raise_dispute",
  dealId: string,
) {
  const contractAddress = assertConfiguredAddress(
    escrowConfig.escrowAddress,
    "Escrow contract address",
  );

  await assertMainnetChain(
    account.walletProvider as Parameters<typeof assertMainnetChain>[0],
  );
  try {
    const tx = await account.execute([
      {
        contractAddress,
        entrypoint,
        calldata: CallData.compile({
          deal_id: BigInt(dealId),
        }),
      },
    ]);

    await provider.waitForTransaction(tx.transaction_hash);
  } catch (caught) {
    normalizeRpcError(caught);
  }
}

export async function releaseDeal(account: WalletAccount, dealId: string) {
  await executeEscrowAction(account, "release", dealId);
}

export async function refundDeal(account: WalletAccount, dealId: string) {
  await executeEscrowAction(account, "refund", dealId);
}

export async function raiseDispute(account: WalletAccount, dealId: string) {
  await executeEscrowAction(account, "raise_dispute", dealId);
}

export async function resolveDispute(
  account: WalletAccount,
  dealId: string,
  releaseToReceiver: boolean,
) {
  const contractAddress = assertConfiguredAddress(
    escrowConfig.escrowAddress,
    "Escrow contract address",
  );

  await assertMainnetChain(
    account.walletProvider as Parameters<typeof assertMainnetChain>[0],
  );
  try {
    const tx = await account.execute([
      {
        contractAddress,
        entrypoint: "resolve_dispute",
        calldata: CallData.compile({
          deal_id: BigInt(dealId),
          seller_wins: releaseToReceiver,
        }),
      },
    ]);

    await provider.waitForTransaction(tx.transaction_hash);
  } catch (caught) {
    normalizeRpcError(caught);
  }
}

export function getDealStatusLabel(deal: DealView) {
  if (deal.completed && deal.disputed) return "Resolved";
  if (deal.completed) return "Completed";
  if (deal.disputed) return "Disputed";
  if (deal.deposited) return "Funded";
  return "Created";
}

export function formatAddress(address: string) {
  if (!address || address.length < 12) return address;
  return `${address.slice(0, 8)}...${address.slice(-6)}`;
}

export function isAdminAddress(address: string) {
  return address.toLowerCase() === escrowConfig.arbiterAddress.toLowerCase();
}

export function formatPercent(percent: number) {
  return `${percent}%`;
}

export function getExplorerContractUrl() {
  if (
    !escrowConfig.escrowAddress ||
    /^0x0+$/i.test(escrowConfig.escrowAddress) ||
    escrowConfig.escrowAddress === "0x"
  ) {
    return null;
  }

  return `https://voyager.online/contract/${escrowConfig.escrowAddress}`;
}
