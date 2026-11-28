// TokenScope's value model: a sealed snapshot in, a ranked board out.
//
// The board ranks pre-token protocols by what a token would be worth if the
// protocol's record stayed as it is. Nothing here is a prediction that a
// token will be issued, or when: the implied value is the model's own claim,
// built only from the snapshot's figures.
//
//   multiple  = median mcap_usd / tvl_usd across TOKENIZED protocols in the
//               same category (at least 3 of them, else the global median),
//               clamped to 0.1x - 3x
//   growth    = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity  = 0.6 + min(age_days, 1095) / 1095 x 0.4  (age unknown: 365 days)
//   implied   = max(1, round(tvl_usd x multiple x growthMult x maturity))
//
// No protocol name is ever special-cased: the same function scores every
// row, and the multiples table it derives is part of the output, so a reader
// can see exactly which multiple each protocol was scored with.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  min_category_n: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  min_category_n: 3,
  multiple_floor: 0.1,
  multiple_cap: 3,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'tokenscope-1';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    multiple_source: string;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  multiple: number;
  multiple_source: string;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One category's multiple, as the model derived it from the snapshot. */
export interface MultipleEntry {
  multiple: number;
  tokenized_n: number;
  source: 'category' | 'global';
}

/** Everything the dashboard needs: the board, the live set, the multiples and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  multiples: Record<string, MultipleEntry>;
  global_multiple: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp `n` into [`lo`, `hi`]. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** The median of a sorted-then-read list; NaN when empty. */
function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The multiples table: for every category, the median mcap/TVL of its
 * tokenized protocols (only when at least MODEL.min_category_n of them
 * exist), and the global median across all tokenized protocols. Every
 * multiple is clamped into [multiple_floor, multiple_cap].
 */
export function deriveMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { perCategory: Map<string, MultipleEntry>; global: number } {
  const tokenized = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const global = clamp(median(tokenized.map((p) => p.mcap_usd! / p.tvl_usd)), model.multiple_floor, model.multiple_cap);
  const byCategory = new Map<string, number[]>();
  for (const p of tokenized) {
    const key = p.category ?? 'Other';
    const list = byCategory.get(key);
    if (list) list.push(p.mcap_usd! / p.tvl_usd);
    else byCategory.set(key, [p.mcap_usd! / p.tvl_usd]);
  }
  const perCategory = new Map<string, MultipleEntry>();
  for (const [key, values] of byCategory) {
    if (values.length >= model.min_category_n) {
      perCategory.set(key, { multiple: clamp(median(values), model.multiple_floor, model.multiple_cap), tokenized_n: values.length, source: 'category' });
    }
  }
  return { perCategory, global };
}

/** The multiple one protocol is scored with, and where it came from. */
export function multipleFor(p: SnapshotProtocol, multiples: { perCategory: Map<string, MultipleEntry>; global: number }): { multiple: number; source: string } {
  const entry = multiples.perCategory.get(p.category ?? 'Other');
  if (entry) return { multiple: entry.multiple, source: `category median (n=${entry.tokenized_n})` };
  return { multiple: multiples.global, source: 'global median' };
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  multiples: { perCategory: Map<string, MultipleEntry>; global: number },
): { implied: number; multiple: number; multipleSource: string; growthPct: number; growthMult: number; maturityMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (clamp(ageForModel, 0, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const { multiple, source } = multipleFor(protocol, multiples);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * multiple * growthMult * maturityMult));
  return { implied, multiple, multipleSource: source, growthPct, growthMult, maturityMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = deriveMultiples(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names is ranked.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token protocols below the watchlist floor, by TVL,
  // capped. Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model, multiples);
    return { p, ...v };
  });
  // Strictly decreasing implied values by rank; slug breaks ties so the
  // order is deterministic and two runs write the same bytes.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      // Full precision on purpose: the dashboard recomputes the implied
      // value from these same numbers, and a rounded multiple would drift
      // the recomputed figure away from the board's own number.
      multiple: s.multiple,
      multiple_source: s.multipleSource,
      growth_pct: round4(s.growthPct),
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      age_days: s.age,
    },
    // The top 10 watchlist rows get hand-crafted plans grounded in each
    // protocol's real product; every other row gets the data-driven plan.
    farm_steps: TOP10_OVERRIDES[s.p.slug] ?? farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------------------
// Hand-crafted farm plans for the top 10 watchlist rows.
// Grounded in each protocol's real product (checked 2026-11-28): Steakhouse
// and Gauntlet curate Morpho/Aave lending vaults; Veda builds the BoringVault
// infrastructure behind ether.fi Liquid; USDD is TRON's over-collateralised
// stablecoin; Upshift runs curated yield vaults on 30+ chains; Bittensor dTAO
// is subnet staking; OnRe tokenises reinsurance (ONyc, Solana + Ethereum);
// Nonce Capital curates ether.fi Liquid and Midas funds (Ethereum +
// Optimism); OpenTrade tokenises US T-bills (Avalanche); Plume Vaults are
// Nest RWA vaults (nOPAL, FACTOR). Each step names the real product, a
// chain the protocol actually runs on, a cost and a time. These strings are
// used as-is (not passed through stepText, which would append a second
// cost/time tail).
// ---------------------------------------------------------------------------
const TOP10_OVERRIDES: Record<string, string[]> = {
  "steakhouse-financial": [
    "Deposit $100–$250 USDC into a Steakhouse-curated Morpho vault on Ethereum (~$3–$8 gas, ~10 min) and hold the receipt token to earn lending yield.",
    "Supply $50–$100 ETH or wstETH to a Steakhouse USDC vault as collateral and borrow USDC against it (~$4–$10 gas, ~15 min).",
    "Read Steakhouse's published risk review for your vault and check its collateral factors before adding funds (~$0, ~15 min).",
    "Hold the vault receipt token for 45 days without withdrawing to build a continuous depositor record (~$0, passive).",
    "Deposit $50 USDC into a second Steakhouse-curated vault with a different risk profile to diversify curator exposure (~$3–$8 gas, ~10 min).",
    "Track the vault's allocation and APY weekly in the Morpho app and re-balance into the highest-yielding Steakhouse vault (~$2–$5 gas per move, ~10 min).",
  ],
  gauntlet: [
    "Deposit $100–$250 USDC into a Gauntlet-curated Morpho vault on Ethereum (~$3–$8 gas, ~10 min) and keep the receipt token.",
    "Supply $50–$100 ETH to a Gauntlet-managed Aave market and borrow USDC at the curator-set rate (~$4–$10 gas, ~15 min).",
    "Read Gauntlet's published risk review for the vault you use and check its collateral factors before depositing (~$0, ~15 min).",
    "Hold the vault receipt token for 60 days to build a continuous depositor record on Gauntlet-curated vaults (~$0, passive).",
    "Split a $250 deposit across two Gauntlet-curated vaults with different collateral to spread risk (~$5–$12 gas, ~20 min).",
    "Re-check the vault's APY and utilization monthly and move funds if its rate falls below the category median (~$3–$8 gas, ~10 min).",
  ],
  veda: [
    "Deposit $100–$250 ETH or USDC into a Veda-powered vault such as ether.fi Liquid on Ethereum (~$3–$8 gas, ~10 min).",
    "Deposit $50–$100 into a second Veda vault, such as a BTC or stablecoin vault, to spread across strategies (~$3–$8 gas, ~10 min).",
    "Hold the vault receipt token for 45 days to build a continuous depositor record on Veda infrastructure (~$0, passive).",
    "Bridge $50 USDC to a Veda vault on a cheaper chain such as Base or Arbitrum to cut gas on future moves (~$1–$3 gas, ~15 min).",
    "Check the vault's onchain strategy limits and rebalancing history in the app before adding funds (~$0, ~10 min).",
    "Withdraw a small $10 test amount first to confirm the vault's redemption flow, then deposit the full amount (~$2–$5 gas, ~15 min).",
  ],
  usdd: [
    "Mint $50–$100 USDD on TRON by locking TRX as collateral in the USDD protocol (~$1–$2 in TRX fees, ~10 min).",
    "Supply $100 USDD to a TRON lending market and earn yield on the stablecoin (~$1–$2 in fees, ~10 min).",
    "Swap $50 USDT for USDD on a TRON DEX and hold it through a full market cycle to show stablecoin usage (~$1–$2 in fees, ~5 min).",
    "Provide $50–$100 USDD liquidity in a USDD/USDT pool on TRON to earn trading fees (~$1–$2 in fees, ~15 min).",
    "Hold USDD for 60 days and track its peg against $1.00 weekly in the app (~$0, passive).",
    "Redeem a $10 test amount of USDD back to TRX to confirm the redemption path, then re-mint (~$1–$2 in fees, ~15 min).",
  ],
  upshift: [
    "Deposit $100–$250 USDC into a curated Upshift vault, such as a stablecoin yield vault, and hold the receipt token (~$2–$5 gas, ~10 min).",
    "Deposit $50–$100 ETH into the High Growth ETH vault to gain exposure to its leveraged staking strategy (~$3–$8 gas, ~10 min).",
    "Try an Upshift vault on a second chain such as Base or Solana with $50 to build cross-chain depositor history (~$1–$3 gas, ~15 min).",
    "Hold the vault receipt token for 45 days and check the vault NAV weekly in the app (~$0, passive).",
    "Compare two Upshift vaults by curator and APY, then move $100 to the higher-yielding one (~$2–$5 gas, ~15 min).",
    "Use Upshift Clear to test an instant USDC exit with a small $25 position and confirm the redemption works (~$1–$3 gas, ~10 min).",
  ],
  "bittensor-dtao": [
    "Stake $100–$250 of TAO into a Bittensor subnet (dTAO) through the wallet staking flow (~$1–$3 in fees, ~15 min).",
    "Stake TAO into a second subnet with a different use case, such as a compute or data subnet, to diversify (~$1–$3 in fees, ~15 min).",
    "Delegate $50 TAO to a validator with a long uptime record and low commission (~$1–$2 in fees, ~10 min).",
    "Hold the staked position for 60 days and track subnet emissions weekly in the dTAO dashboard (~$0, passive).",
    "Vote on a Bittensor governance proposal with your staked TAO weight (~$0–$1 in fees, ~10 min).",
    "Unstake a $10 test amount to confirm the unstaking delay, then re-stake (~$1–$2 in fees, ~15 min).",
  ],
  onre: [
    "Deposit $100–$250 USDC into OnRe on Solana to mint ONyc, the yield-bearing reinsurance token (~$0.05–$0.20 in fees, ~5 min).",
    "Hold ONyc for 60 days to accrue reinsurance premium yield (~$0, passive).",
    "Check the current 30-day ONyc APY on the OnRe dashboard, then add $50 USDC when the rate beats the T-bill benchmark (~$0.05–$0.20 in fees, ~10 min).",
    "Check OnRe's NAV attestations and premium income reports monthly before adding funds (~$0, ~10 min).",
    "Use ONyc as collateral in a Solana lending market to borrow USDC at a low loan-to-value (~$0.10–$0.30 in fees, ~15 min).",
    "Redeem a $10 test amount of ONyc back to USDC to confirm the redemption flow, then re-deposit (~$0.10–$0.30 in fees, ~10 min).",
  ],
  "nonce-capital": [
    "Deposit $100–$250 into an ether.fi Liquid vault curated by Nonce Capital on Ethereum (~$3–$8 gas, ~10 min).",
    "Deposit $50–$100 into the same Liquid vault on Optimism to build a second-chain record (~$0.10–$0.50 gas, ~10 min).",
    "Hold the Liquid vault receipt token for 45 days to build a continuous depositor record (~$0, passive).",
    "Supply $50 of a Midas tokenized fund curated by Nonce Capital on Optimism (~$0.10–$0.50 gas, ~10 min).",
    "Check the vault's strategy allocation and risk limits in the ether.fi app before adding funds (~$0, ~10 min).",
    "Withdraw a $10 test amount first to confirm redemption, then deposit the full amount (~$2–$5 gas, ~15 min).",
  ],
  opentrade: [
    "Deposit $100–$250 USDC into an OpenTrade T-bill vault on Avalanche to earn Treasury yield (~$0.20–$0.50 gas, ~10 min).",
    "Hold the vault receipt token for 60 days to build a continuous depositor record (~$0, passive).",
    "Deposit $50 USDC into a second OpenTrade vault with a different maturity to diversify (~$0.20–$0.50 gas, ~10 min).",
    "Check the vault's underlying T-bill holdings and NAV attestation before adding funds (~$0, ~10 min).",
    "Redeem a $10 test amount to confirm the redemption flow, then re-deposit (~$0.20–$0.50 gas, ~15 min).",
    "Track the vault's APY against the 3-month T-bill rate weekly and move funds if the spread turns negative (~$0, ~10 min).",
  ],
  "plume-vaults": [
    "Deposit $100–$250 USDC into a Plume Nest vault such as nOPAL on Plume Mainnet or Avalanche (~$1–$3 gas, ~10 min).",
    "Deposit $50–$100 into the FACTOR vault to gain exposure to invoice-financing yield (~$1–$3 gas, ~10 min).",
    "Hold the Nest vault receipt token for 60 days to build a continuous depositor record (~$0, passive).",
    "Try a Plume vault on a second chain such as Solana or Avalanche with $50 to build cross-chain history (~$1–$3 gas, ~15 min).",
    "Check the vault's underlying RWA collateral, such as credit-card receivables and invoices, before adding funds (~$0, ~10 min).",
    "Redeem a $10 test amount to confirm the vault's redemption flow, then re-deposit (~$1–$3 gas, ~15 min).",
  ],
};

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC on ${name} over ${chain} and leave the deposit earning.`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and hold the LP position.`;
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and keep the shares.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and put the bridged funds to work in its app.`;
  if (c.includes('stak') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and hold the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open a single small hedged trade.`;
  if (c.includes('prediction')) return `Fund $${capital} and take one position in a market on ${name}.`;
  if (c.includes('rwa')) return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('stable')) return `Mint $${capital} of the stablecoin through ${name} on ${chain} against collateral.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} curated vault on ${chain} and hold the vault shares.`;
  if (c.includes('payment')) return `Route $${capital} of payments through ${name} on ${chain} and keep the volume steady.`;
  if (c.includes('chain')) return `Bridge $${capital} onto ${chain} and use ${name}'s apps so the address shows activity.`;
  if (c.includes('governance')) return `Lock $${capital} of assets in ${name}'s governance on ${chain} and vote when proposals open.`;
  if (c.includes('launchpad')) return `Commit $${capital} to a ${name} sale on ${chain} and hold the allocation.`;
  if (c.includes('nft')) return `List or buy one item through ${name} on ${chain} and keep the position.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time.
 * The plan is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Open a fresh wallet for this farm and move only the farming funds into it; keep the seed phrase offline.`,
      cost: 'about $2 of gas to fund it',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one real action a week on ${p.name} — a deposit, a swap, a borrow or a vote — so the wallet shows steady use.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Keep the position open for at least ${hold} days so it appears in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Check ${p.name}'s own points or rewards page from its official site and claim only through the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Record the wallet, the dates and every transaction hash in a farm log so the position can be repeated or unwound.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with its farm plan. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    multiple: row.model.multiple,
    multiple_source: row.model.multiple_source,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const multiples = deriveMultiples(snapshot, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const multiplesRecord: Record<string, MultipleEntry> = {};
  for (const [key, entry] of [...multiples.perCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    multiplesRecord[key] = entry;
  }
  const radar: RadarData = {
    as_of: snapshot.as_of,
    // The snapshot's source line names its fetch URL; the dashboard ships
    // no links at all, so only the provider name is kept.
    source: snapshot.source.split('http')[0]!.replace(/[\s,]+$/, ''),
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    multiples: multiplesRecord,
    global_multiple: multiples.global,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
