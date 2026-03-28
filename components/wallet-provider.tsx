"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { PropsWithChildren } from "react";
import { connect as openWalletModal, disconnect as disconnectWalletModal } from "@starknet-io/get-starknet";
import getStarknet from "@starknet-io/get-starknet-core";
import type { StarknetWindowObject } from "@starknet-io/get-starknet";
import { WalletAccount } from "starknet";
import { assertMainnetChain, getMainnetProvider } from "@/lib/starkgate";

type WalletContextValue = {
  wallet: StarknetWindowObject | null;
  account: WalletAccount | null;
  address: string | null;
  username: string | null;
  chainId: string | null;
  isConnecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
};

type ConnectedWalletState = {
  wallet: StarknetWindowObject;
  account: WalletAccount;
  address: string;
  username: string | null;
  chainId: string;
};

const WalletContext = createContext<WalletContextValue | null>(null);
const STORAGE_KEY = "starkgate:wallet-state";

async function enableWallet(wallet: StarknetWindowObject) {
  const enabledWallet = await getStarknet.enable(wallet);

  console.log("[wallet] enabled wallet object", enabledWallet);
  return enabledWallet;
}

async function buildConnectedState(wallet: StarknetWindowObject) {
  const enabledWallet = await enableWallet(wallet);
  const walletMeta = enabledWallet as StarknetWindowObject & {
    selectedAddress?: string;
    isConnected?: boolean;
    name?: string;
  };

  const chainId = await assertMainnetChain(
    enabledWallet as Parameters<typeof assertMainnetChain>[0],
  );

  const account = await WalletAccount.connect(
    getMainnetProvider(),
    enabledWallet as Parameters<typeof WalletAccount.connect>[1],
  );
  const address = walletMeta.selectedAddress ?? account.address;

  console.log("[wallet] selectedAddress", address);
  console.log("[wallet] connection status", walletMeta.isConnected);

  return {
    wallet: enabledWallet,
    account,
    address,
    username: walletMeta.name ?? null,
    chainId,
  } satisfies ConnectedWalletState;
}

export function WalletProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<ConnectedWalletState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const saveState = useCallback((nextState: ConnectedWalletState | null) => {
    if (typeof window === "undefined") {
      return;
    }

    if (!nextState) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        address: nextState.address,
        chainId: nextState.chainId,
        walletName: nextState.username,
      }),
    );
  }, []);

  const connect = useCallback(async () => {
    try {
      setIsConnecting(true);
      setError(null);

      const availableWallets = await getStarknet.getAvailableWallets();
      console.log("[wallet] available wallets", availableWallets);

      if (!availableWallets.length) {
        throw new Error(
          "No Starknet wallet detected. Install Argent X or Braavos, then refresh the page.",
        );
      }

      const selectedWallet = await openWalletModal({
        modalMode: "alwaysAsk",
        modalTheme: "system",
      });

      console.log("[wallet] selected wallet object", selectedWallet);

      if (!selectedWallet) {
        throw new Error("Wallet connection was cancelled.");
      }

      const nextState = await buildConnectedState(selectedWallet);
      setState(nextState);
      saveState(nextState);
    } catch (caught) {
      console.error("[wallet] connect error", caught);
      const message =
        caught instanceof Error ? caught.message : "Unable to connect wallet.";
      setError(message);
      setState(null);
      saveState(null);
    } finally {
      setIsConnecting(false);
    }
  }, [saveState]);

  const disconnect = useCallback(async () => {
    try {
      console.log("[wallet] disconnect");
      await disconnectWalletModal({ clearLastWallet: true });
    } catch (caught) {
      console.error("[wallet] disconnect error", caught);
    } finally {
      setState(null);
      setError(null);
      saveState(null);
    }
  }, [saveState]);

  useEffect(() => {
    let cancelled = false;

    const reconnect = async () => {
      try {
        setIsConnecting(true);
        const remembered = window.localStorage.getItem(STORAGE_KEY);
        if (!remembered) {
          return;
        }

        const lastWallet = await getStarknet.getLastConnectedWallet();
        console.log("[wallet] last connected wallet", lastWallet);

        if (!lastWallet) {
          saveState(null);
          return;
        }

        const nextState = await buildConnectedState(lastWallet);
        if (!cancelled) {
          setState(nextState);
          setError(null);
          saveState(nextState);
        }
      } catch (caught) {
        console.error("[wallet] auto reconnect error", caught);
        if (!cancelled) {
          setState(null);
          saveState(null);
        }
      } finally {
        if (!cancelled) {
          setIsConnecting(false);
        }
      }
    };

    void reconnect();

    return () => {
      cancelled = true;
    };
  }, [saveState]);

  const value = useMemo<WalletContextValue>(
    () => ({
      wallet: state?.wallet ?? null,
      account: state?.account ?? null,
      address: state?.address ?? null,
      username: state?.username ?? null,
      chainId: state?.chainId ?? null,
      isConnecting,
      error,
      connect,
      disconnect,
    }),
    [connect, disconnect, error, isConnecting, state],
  );

  return (
    <WalletContext.Provider value={value}>{children}</WalletContext.Provider>
  );
}

export function useWallet() {
  const context = useContext(WalletContext);

  if (!context) {
    throw new Error("useWallet must be used inside WalletProvider.");
  }

  return context;
}
