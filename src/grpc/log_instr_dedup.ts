import type { DexEvent } from "../core/dex_event.js";
import { defaultPubkey } from "../core/dex_event.js";

type EventName = keyof DexEvent & string;
type EventPayload = Record<string, any>;

const ZERO = defaultPubkey();

const PUMPFUN_TRADE_NAMES = new Set([
  "PumpFunTrade",
  "PumpFunBuy",
  "PumpFunSell",
  "PumpFunBuyExactSolIn",
]);

function eventName(ev: DexEvent): string {
  return Object.keys(ev)[0] ?? "";
}

function payload(ev: DexEvent): EventPayload | null {
  const key = eventName(ev) as EventName;
  return key ? ((ev as any)[key] as EventPayload) : null;
}

function isDefaultPubkey(v: unknown): boolean {
  return v === "" || v === ZERO || v == null;
}

function fillString(to: EventPayload, key: string, from: EventPayload): void {
  const value = from[key];
  if (isDefaultPubkey(to[key]) && !isDefaultPubkey(value)) {
    to[key] = value;
  }
}

function fillNonZero(to: EventPayload, key: string, from: EventPayload): void {
  const value = from[key];
  if ((to[key] == null || to[key] === 0n || to[key] === 0) && value != null && value !== 0n && value !== 0) {
    to[key] = value;
  }
}

function fillNestedString(
  to: EventPayload,
  parent: string,
  key: string,
  from: EventPayload
): void {
  const srcParent = from[parent];
  if (!srcParent || typeof srcParent !== "object") return;
  if (!to[parent] || typeof to[parent] !== "object") to[parent] = {};
  fillString(to[parent], key, srcParent);
}

function fillIxName(to: EventPayload, from: EventPayload): void {
  if ((to.ix_name ?? "") === "" && (from.ix_name ?? "") !== "") {
    to.ix_name = from.ix_name;
  }
}

function ixLane(ixName: unknown): number {
  switch (ixName) {
    case "sell":
    case "sell_v2":
    case "sell_v3":
      return 1;
    case "buy_exact_sol_in":
    case "buy_exact_quote_in":
    case "buy_exact_quote_in_v2":
    case "buy_exact_quote_in_v3":
      return 2;
    default:
      return 0;
  }
}

function nextOccurrence(base: string, counts: Map<string, number>): number {
  const current = counts.get(base) ?? 0;
  counts.set(base, current + 1);
  return current;
}

function dedupeKey(
  ev: DexEvent,
  occurrenceCounts: Map<string, number>
): string | null {
  const name = eventName(ev);
  const data = payload(ev);
  if (!data) return null;

  if (PUMPFUN_TRADE_NAMES.has(name)) {
    const lane = ixLane(data.ix_name);
    const base = `${data.mint}|${data.user}|${Boolean(data.is_buy)}|${lane}`;
    const occurrence = nextOccurrence(`PumpFun|${base}`, occurrenceCounts);
    return `PumpFunTrade|${base}|${occurrence}`;
  }

  switch (name) {
    case "PumpFunComplete":
      return `PumpFunComplete|${data.mint}|${data.bonding_curve}|${data.user}`;
    case "PumpFunPostCompleteBuy":
      return `PumpFunPostCompleteBuy|${data.mint}|${data.bonding_curve}|${data.user}|${data.base_out}|${data.quote_in}`;
    case "PumpFunCreate":
      return `PumpFunCreate|${data.mint}`;
    case "PumpFunCreateV2":
      return `PumpFunCreate|${data.mint}`;
    case "PumpFunMigrate":
      return `PumpFunMigrate|${data.mint}|${data.pool}|${data.user}`;
    case "RaydiumLaunchlabTrade": {
      const base = `RaydiumLaunchlabTrade|${data.pool_state}|${data.user}|${Boolean(data.is_buy)}`;
      return `${base}|${nextOccurrence(base, occurrenceCounts)}`;
    }
    case "MeteoraPoolsPoolCreated":
      return isDefaultPubkey(data.pool) ? null : `MeteoraPoolsPoolCreated|${data.pool}`;
    case "RaydiumLaunchlabPoolCreate":
      return `RaydiumLaunchlabPoolCreate|${data.pool_state}`;
    case "RaydiumLaunchlabMigrateAmm":
      return `RaydiumLaunchlabMigrateAmm|${data.old_pool}|${data.new_pool}|${data.user}`;
    case "PumpSwapTrade":
      return `PumpSwapTrade|${data.mint}|${data.user}|${Boolean(data.is_buy)}|${ixLane(data.ix_name)}`;
    case "PumpSwapBuy": {
      const base = `PumpSwapBuy|${data.pool}|${data.user}`;
      return `${base}|${nextOccurrence(base, occurrenceCounts)}`;
    }
    case "PumpSwapSell": {
      const base = `PumpSwapSell|${data.pool}|${data.user}`;
      return `${base}|${nextOccurrence(base, occurrenceCounts)}`;
    }
    case "PumpSwapCreatePool":
      return `PumpSwapCreatePool|${data.pool}|${data.base_mint}|${data.quote_mint}`;
    case "PumpSwapLiquidityAdded":
      return `PumpSwapLiquidityAdded|${data.pool}|${data.user}`;
    case "PumpSwapLiquidityRemoved":
      return `PumpSwapLiquidityRemoved|${data.pool}|${data.user}`;
    case "RaydiumClmmIncreaseLiquidity":
    case "RaydiumClmmDecreaseLiquidity": {
      if (isDefaultPubkey(data.personal_position)) return null;
      const base = `${name}|${data.personal_position}`;
      return `${base}|${nextOccurrence(base, occurrenceCounts)}`;
    }
    case "RaydiumClmmSwap": {
      const base = String(data.pool_state);
      return `RaydiumClmmSwap|${base}|${nextOccurrence(`RaydiumClmm|${base}`, occurrenceCounts)}`;
    }
    case "RaydiumCpmmSwap": {
      const base = String(data.pool_id);
      return `RaydiumCpmmSwap|${base}|${nextOccurrence(`RaydiumCpmm|${base}`, occurrenceCounts)}`;
    }
    case "RaydiumAmmV4Swap": {
      const base = data.max_amount_in !== 0n && data.max_amount_in !== 0
        ? `out|${data.amount_out}`
        : `in|${data.amount_in}`;
      return `RaydiumAmmV4Swap|${base}|${nextOccurrence(`RaydiumAmmV4|${base}`, occurrenceCounts)}`;
    }
    case "OrcaWhirlpoolLiquidityIncreased":
    case "OrcaWhirlpoolLiquidityDecreased": {
      const base = `${name}|${data.whirlpool}|${data.position}|${data.liquidity}`;
      return `${base}|${nextOccurrence(base, occurrenceCounts)}`;
    }
    case "OrcaWhirlpoolSwap": {
      const base = String(data.whirlpool);
      return `OrcaWhirlpoolSwap|${base}|${nextOccurrence(`OrcaWhirlpool|${base}`, occurrenceCounts)}`;
    }
    case "MeteoraDlmmSwap": {
      const base = `${data.pool}|${data.from}|${Boolean(data.swap_for_y)}`;
      return `MeteoraDlmmSwap|${base}|${nextOccurrence(`MeteoraDlmm|${base}`, occurrenceCounts)}`;
    }
    default:
      return null;
  }
}

function mergePumpfunTrade(log: EventPayload, ix: EventPayload): void {
  for (const key of [
    "bonding_curve",
    "bonding_curve_v2",
    "associated_bonding_curve",
    "associated_user",
    "system_program",
    "token_program",
    "quote_token_program",
    "associated_token_program",
    "creator_vault",
    "fee_recipient",
    "associated_quote_fee_recipient",
    "buyback_fee_recipient",
    "associated_quote_buyback_fee_recipient",
    "associated_quote_bonding_curve",
    "associated_quote_user",
    "associated_creator_vault",
    "sharing_config",
    "event_authority",
    "program",
    "global_volume_accumulator",
    "user_volume_accumulator",
    "associated_user_volume_accumulator",
    "fee_config",
    "fee_program",
    "global",
    "quote_mint",
    "creator",
  ]) {
    fillString(log, key, ix);
  }
  if (log.account == null && ix.account != null) log.account = ix.account;
  for (const key of [
    "amount",
    "max_sol_cost",
    "min_sol_output",
    "spendable_sol_in",
    "spendable_quote_in",
    "min_tokens_out",
    "quote_amount",
    "virtual_quote_reserves",
    "real_quote_reserves",
    "creator_fee_unclaimed", "quote_transfer_fee", "block0_fee",
    "holder_rewards_bps",
    "holder_rewards",
  ]) {
    fillNonZero(log, key, ix);
  }
  if (/_v[23]$/.test(ix.ix_name ?? "")) log.ix_name = ix.ix_name;
  else fillIxName(log, ix);
  log.is_created_buy = Boolean(log.is_created_buy) || Boolean(ix.is_created_buy);
}

function mergePumpfunCreate(log: EventPayload, ix: EventPayload): void {
  for (const key of [
    "name",
    "symbol",
    "uri",
    "mint",
    "bonding_curve",
    "user",
    "creator",
    "token_program",
    "quote_mint",
    "quote_vault",
    "quote_token_program",
  ]) {
    fillString(log, key, ix);
  }
  for (const key of [
    "timestamp",
    "virtual_token_reserves",
    "virtual_sol_reserves",
    "real_token_reserves",
    "token_total_supply",
    "virtual_quote_reserves",
    "creator_fee_bps",
  ]) {
    fillNonZero(log, key, ix);
  }
  fillIxName(log, ix);
  log.is_mayhem_mode = Boolean(log.is_mayhem_mode) || Boolean(ix.is_mayhem_mode);
  log.is_cashback_enabled =
    Boolean(log.is_cashback_enabled) || Boolean(ix.is_cashback_enabled);
  log.is_holder_reward = Boolean(log.is_holder_reward) || Boolean(ix.is_holder_reward);
}

function mergePumpfunCreateV2(log: EventPayload, ix: EventPayload): void {
  mergePumpfunCreate(log, ix);
  for (const key of [
    "mint_authority",
    "associated_bonding_curve",
    "global",
    "system_program",
    "associated_token_program",
    "mayhem_program_id",
    "global_params",
    "sol_vault",
    "mayhem_state",
    "mayhem_token_vault",
    "event_authority",
    "program",
    "observed_fee_recipient",
  ]) {
    fillString(log, key, ix);
  }
  fillNonZero(log, "creator_fee_bps", ix);
  log.is_holder_reward = Boolean(log.is_holder_reward) || Boolean(ix.is_holder_reward);
}

function mergePumpfunMigrate(log: EventPayload, ix: EventPayload): void {
  for (const key of ["bonding_curve", "pool", "user"]) {
    fillString(log, key, ix);
  }
}

function mergePumpSwapBuySell(log: EventPayload, ix: EventPayload, includeIxName: boolean): void {
  for (const key of [
    "user_base_token_account",
    "user_quote_token_account",
    "protocol_fee_recipient",
    "protocol_fee_recipient_token_account",
    "coin_creator",
    "base_mint",
    "quote_mint",
    "pool_base_token_account",
    "pool_quote_token_account",
    "coin_creator_vault_ata",
    "coin_creator_vault_authority",
    "base_token_program",
    "quote_token_program",
    "pool_v2",
    "fee_recipient",
    "fee_recipient_quote_token_account",
  ]) {
    fillString(log, key, ix);
  }
  if (includeIxName) fillIxName(log, ix);
}

function mergePumpSwapCreatePool(log: EventPayload, ix: EventPayload): void {
  for (const key of [
    "creator",
    "pool",
    "lp_mint",
    "user_base_token_account",
    "user_quote_token_account",
    "coin_creator",
  ]) {
    fillString(log, key, ix);
  }
}

function mergePumpSwapLiquidity(log: EventPayload, ix: EventPayload): void {
  for (const key of [
    "user_base_token_account",
    "user_quote_token_account",
    "user_pool_token_account",
  ]) {
    fillString(log, key, ix);
  }
}

function mergeRaydiumClmmSwap(log: EventPayload, ix: EventPayload): void {
  if (ix.ix_name === "swap" || ix.ix_name === "swap_v2") {
    for (const key of ["ix_name", "amount", "other_amount_threshold", "sqrt_price_limit_x64", "is_base_input"]) log[key] = ix[key];
  }
  for (const key of ["token_account_0", "token_account_1", "sender"]) {
    fillString(log, key, ix);
  }
}

function mergeRaydiumAmmV4Swap(log: EventPayload, ix: EventPayload): void {
  for (const key of [
    "token_program",
    "amm_authority",
    "amm_open_orders",
    "amm_target_orders",
    "pool_coin_token_account",
    "pool_pc_token_account",
    "serum_program",
    "serum_market",
    "serum_bids",
    "serum_asks",
    "serum_event_queue",
    "serum_coin_vault_account",
    "serum_pc_vault_account",
    "serum_vault_signer",
    "user_source_token_account",
    "user_destination_token_account",
    "user_source_owner",
    "amm",
  ]) {
    fillString(log, key, ix);
  }
}

function mergeRaydiumLaunchlabPoolCreate(log: EventPayload, ix: EventPayload): void {
  fillString(log, "creator", ix);
  for (const key of ["name", "symbol", "uri"]) {
    fillNestedString(log, "base_mint_param", key, ix);
  }
}

function mergeRaydiumLaunchlabMigrateAmm(log: EventPayload, ix: EventPayload): void {
  for (const key of ["old_pool", "new_pool", "user"]) {
    fillString(log, key, ix);
  }
}

function mergeGrpcInstructionIntoLog(logEvent: DexEvent, ixEvent: DexEvent): void {
  const logName = eventName(logEvent);
  const ixName = eventName(ixEvent);
  const log = payload(logEvent);
  const ix = payload(ixEvent);
  if (!log || !ix) return;

  if (PUMPFUN_TRADE_NAMES.has(logName) && PUMPFUN_TRADE_NAMES.has(ixName)) {
    mergePumpfunTrade(log, ix);
    return;
  }

  if (logName === "PumpFunCreate" && ixName === "PumpFunCreateV2") {
    mergePumpfunCreate(log, ix);
    return;
  }
  if (logName === "PumpFunCreateV2" && ixName === "PumpFunCreate") {
    mergePumpfunCreateV2(log, ix);
    return;
  }

  switch (logName) {
    case "PumpFunCreate":
      if (ixName === "PumpFunCreate") mergePumpfunCreate(log, ix);
      break;
    case "PumpFunCreateV2":
      if (ixName === "PumpFunCreateV2") mergePumpfunCreateV2(log, ix);
      break;
    case "PumpFunMigrate":
      if (ixName === "PumpFunMigrate") mergePumpfunMigrate(log, ix);
      break;
    case "PumpSwapTrade":
      if (ixName === "PumpSwapTrade") fillIxName(log, ix);
      break;
    case "PumpSwapBuy":
      if (ixName === "PumpSwapBuy") mergePumpSwapBuySell(log, ix, true);
      break;
    case "PumpSwapSell":
      if (ixName === "PumpSwapSell") mergePumpSwapBuySell(log, ix, false);
      break;
    case "PumpSwapCreatePool":
      if (ixName === "PumpSwapCreatePool") mergePumpSwapCreatePool(log, ix);
      break;
    case "PumpSwapLiquidityAdded":
      if (ixName === "PumpSwapLiquidityAdded") mergePumpSwapLiquidity(log, ix);
      break;
    case "PumpSwapLiquidityRemoved":
      if (ixName === "PumpSwapLiquidityRemoved") mergePumpSwapLiquidity(log, ix);
      break;
    case "RaydiumClmmIncreaseLiquidity":
    case "RaydiumClmmDecreaseLiquidity":
      for (const key of ["pool", "user", "personal_position"]) fillString(log, key, ix);
      for (const key of logName === "RaydiumClmmIncreaseLiquidity" ? ["amount0_max", "amount1_max"] : ["amount0_min", "amount1_min"]) log[key] = ix[key];
      return;
    case "RaydiumClmmSwap":
      if (ixName === "RaydiumClmmSwap") mergeRaydiumClmmSwap(log, ix);
      break;
    case "RaydiumAmmV4Swap":
      if (ixName === "RaydiumAmmV4Swap") mergeRaydiumAmmV4Swap(log, ix);
      break;
    case "MeteoraPoolsPoolCreated":
      if (ixName === "MeteoraPoolsPoolCreated") for (const key of ["pool", "lp_mint", "token_a_mint", "token_b_mint"]) fillString(log, key, ix);
      break;
    case "RaydiumLaunchlabPoolCreate":
      if (ixName === "RaydiumLaunchlabPoolCreate") mergeRaydiumLaunchlabPoolCreate(log, ix);
      break;
    case "RaydiumLaunchlabMigrateAmm":
      if (ixName === "RaydiumLaunchlabMigrateAmm") mergeRaydiumLaunchlabMigrateAmm(log, ix);
      break;
    default:
      break;
  }
}

export function dedupeLogInstructionEvents(
  logEvents: DexEvent[],
  instructionEvents: DexEvent[]
): DexEvent[] {
  const out: DexEvent[] = [];
  const indexByKey = new Map<string, number>();
  const logOccurrenceCounts = new Map<string, number>();
  const ixOccurrenceCounts = new Map<string, number>();

  for (const ev of logEvents) {
    const key = dedupeKey(ev, logOccurrenceCounts);
    if (key) indexByKey.set(key, out.length);
    out.push(ev);
  }

  // Ordinal pairing is ambiguous when one source has lost an invocation.
  const instructionKeys = instructionEvents.map(ev => dedupeKey(ev, ixOccurrenceCounts));
  for (const [base, count] of logOccurrenceCounts) {
    if (count === ixOccurrenceCounts.get(base)) continue;
    const aliases: Record<string, string> = {PumpFun: 'PumpFunTrade', RaydiumClmm: 'RaydiumClmmSwap', RaydiumCpmm: 'RaydiumCpmmSwap', RaydiumAmmV4: 'RaydiumAmmV4Swap', OrcaWhirlpool: 'OrcaWhirlpoolSwap', MeteoraDlmm: 'MeteoraDlmmSwap'};
    const prefix = `${base.replace(/^[^|]+/, name => aliases[name] ?? name)}|`;
    for (let occurrence = 0; occurrence < count; occurrence++) indexByKey.delete(`${prefix}${occurrence}`);
  }

  for (const [i, ev] of instructionEvents.entries()) {
    const key = instructionKeys[i];
    if (!key) {
      out.push(ev);
      continue;
    }
    const existing = indexByKey.get(key);
    if (existing === undefined) {
      indexByKey.set(key, out.length);
      out.push(ev);
      continue;
    }
    mergeGrpcInstructionIntoLog(out[existing], ev);
  }

  // Instruction-only creates must precede their mint's first trade, while
  // retaining the relative order of every trade in a multi-hop transaction.
  for (let i = 1; i < out.length; i++) {
    const event = out[i];
    const create = "PumpFunCreate" in event ? event.PumpFunCreate
      : "PumpFunCreateV2" in event ? event.PumpFunCreateV2 : undefined;
    if (!create || create.mint === defaultPubkey()) continue;
    const first = out.findIndex((candidate, index) => index < i
      && PUMPFUN_TRADE_NAMES.has(eventName(candidate))
      && payload(candidate)?.mint === create.mint);
    if (first >= 0) out.splice(first, 0, out.splice(i, 1)[0]);
  }
  return preferCurrentDbcEvents(out);
}

// Old and current DBC events can describe the same execution. Keep occurrence counts.
function preferCurrentDbcEvents(events: DexEvent[]): DexEvent[] {
  const groups = new Map<string, [number[], number[]]>();
  for (const [i, event] of events.entries()) {
    if (!('MeteoraDbcSwap' in event)) continue;
    const e = event.MeteoraDbcSwap;
    const key = [e.pool,e.config,e.trade_direction,e.amount_in,e.output_amount,e.next_sqrt_price,e.trading_fee,e.protocol_fee,e.referral_fee,e.current_timestamp].join('|');
    let group = groups.get(key);
    if (!group) {group=[[],[]];groups.set(key,group);}
    group[e.event_version===2?1:0].push(i);
  }
  const removed = new Set<number>();
  for (const [old,current] of groups.values()) {
    if (old.length !== current.length) continue;
    old.forEach((index,i)=>{events[index]=events[current[i]!]!;removed.add(current[i]!);});
  }
  return removed.size ? events.filter((_,i)=>!removed.has(i)) : events;
}
