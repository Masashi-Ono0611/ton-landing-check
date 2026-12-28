import { parseAbi } from 'viem';
import type { Hex } from './evm';

/** Aave v3 pools, one per chain. */
export const AAVE: Record<string, Hex> = {
  ethereum: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2', base: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5', bsc: '0x6807dc923806fE8Fd134338EABCA509979a7e0cB',
  arbitrum: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', optimism: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', polygon: '0x794a61358D6845594F94dc1DB02A252b5b4814aD', avalanche: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
};
/** Compound v3 markets by chain and lent token. */
export const COMPOUND: Record<string, Record<string, Hex>> = {
  ethereum: { USDC: '0xc3d688B66703497DAA19211EEdff47f25384cdc3', WETH: '0xA17581A9E3356d9A858b789D68B4d866e593aE94', USDT: '0x3Afdc9BCA9213A35503b077a6072F3D0d5AB0840' },
  base: { USDC: '0xb125E6687d4313864e53df431d5425969c15Eb2F', WETH: '0x46e6b214b524310239732D51387075E0e70970bf' },
  arbitrum: { USDC: '0x9c4ec768c28520B50860ea7a15bd7213a9fF58bf' }, optimism: { USDC: '0x2e44e174f7D53F0212823acC11C01A11d58c5bCB' },
};

export const LEND_ABI = parseAbi([
  'function getReservesList() view returns (address[])',
  'function getReserveData(address) view returns ((uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress, address stableDebtTokenAddress, address variableDebtTokenAddress, address interestRateStrategyAddress, uint128 accruedToTreasury, uint128 unbacked, uint128 isolationModeTotalDebt))',
  'function getUtilization() view returns (uint256)',
  'function getSupplyRate(uint256) view returns (uint64)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
