import { defineChain } from 'viem';

export const pharosTestnet = defineChain({
  id: 688689,
  name: 'Pharos Atlantic Testnet',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://atlantic.dplabs-internal.com'] },
    public: { http: ['https://atlantic.dplabs-internal.com'] },
  },
  blockExplorers: {
    default: {
      name: 'Pharos Scan',
      url: 'https://atlantic.pharosscan.xyz',
    },
  },
  testnet: true,
});

export const pharosMainnet = defineChain({
  id: 1672,
  name: 'Pharos',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.PHAROS_MAINNET_RPC_URL ?? ''] },
    public: { http: [process.env.PHAROS_MAINNET_RPC_URL ?? ''] },
  },
  testnet: false,
});

// Common ERC20 tokens on Pharos Atlantic testnet
export const KNOWN_TOKENS = [
  { symbol: 'USDC', address: '0x72df0bcd7276f2dFbAc900D1CE63c272C4BCcCED' as const, decimals: 6 },
  { symbol: 'USDT', address: '0xD4071393f8716661958F766DF660033b3d35fD29' as const, decimals: 6 },
  { symbol: 'WETH', address: '0x4E28826d32F1C398DED160DC16Ac6873357d048f' as const, decimals: 18 },
  { symbol: 'WBTC', address: '0x8275c526d1bCEc59a31d673929d3cE8d108fF5c7' as const, decimals: 8 },
  { symbol: 'WPHRS', address: '0x3019B247381c850ab53Dc0EE53bCe7A07Ea9155f' as const, decimals: 18 },
];
