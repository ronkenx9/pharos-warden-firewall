import axios from 'axios';
import { type Address } from 'viem';
import { KNOWN_TOKENS } from '../chains.js';

/**
 * Real USD price feed. The firewall's USD caps are only meaningful if prices
 * are real — a hardcoded 1.0 would value a WBTC transfer at $1 and wave it
 * through. We use DeFiLlama's free coins API (no key) keyed by CoinGecko id,
 * with a conservative static fallback only if the network is unreachable.
 */
const COINGECKO_IDS: Record<string, string> = {
  ETH: 'ethereum',
  WETH: 'ethereum',
  USDC: 'usd-coin',
  USDT: 'tether',
  WBTC: 'bitcoin',
  WPHRS: 'pharos',
  PHRS: 'pharos',
};

// Fallback only — used when the price API is unreachable. Stablecoins are safe
// to pin; volatile assets fall back to 0 so the firewall fails closed (a $0
// valuation never *passes* a positive cap by inflating it).
const FALLBACK_USD: Record<string, number> = {
  USDC: 1.0,
  USDT: 1.0,
  ETH: 0,
  WETH: 0,
  WBTC: 0,
  WPHRS: 0,
  PHRS: 0,
};

const priceCache = new Map<string, { price: number; at: number }>();
const TTL_MS = 30_000;

async function priceBySymbol(symbol: string): Promise<number> {
  const sym = symbol.toUpperCase();
  const cached = priceCache.get(sym);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.price;

  const id = COINGECKO_IDS[sym];
  if (id) {
    try {
      const url = `https://coins.llama.fi/prices/current/coingecko:${id}`;
      const res = await axios.get(url, { timeout: 3000 });
      const price = res.data?.coins?.[`coingecko:${id}`]?.price;
      if (typeof price === 'number') {
        priceCache.set(sym, { price, at: Date.now() });
        return price;
      }
    } catch {
      // fall through to fallback
    }
  }
  const fallback = FALLBACK_USD[sym] ?? 0;
  priceCache.set(sym, { price: fallback, at: Date.now() });
  return fallback;
}

/** USD price for a token address (resolves symbol via KNOWN_TOKENS). */
export async function getTokenPriceUsd(tokenAddress: Address): Promise<number> {
  const known = KNOWN_TOKENS.find((t) => t.address.toLowerCase() === tokenAddress.toLowerCase());
  if (!known) return 0; // unknown token -> fail closed
  return priceBySymbol(known.symbol);
}

/** USD price for the native gas token (ETH on Pharos). */
export async function getNativePriceUsd(): Promise<number> {
  return priceBySymbol('ETH');
}
