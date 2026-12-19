export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  tax: number;
  total: number;
}

export function calculateInvoiceTotals(
  items: InvoiceLineItem[],
  taxPct: number,
  discountUsd: number
): InvoiceTotals {
  const safeTaxPct = Number.isFinite(taxPct) ? Math.max(0, Math.min(50, taxPct)) : 0;
  const rawSubtotal = items.reduce((sum, item) => {
    const qty = Number.isFinite(item.quantity) ? Math.max(0, item.quantity) : 0;
    const price = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0;
    return sum + qty * price;
  }, 0);
  const subtotal = Number(rawSubtotal.toFixed(2));
  const safeDiscount = Number.isFinite(discountUsd)
    ? Math.max(0, Math.min(subtotal, discountUsd))
    : 0;
  const discount = Number(safeDiscount.toFixed(2));
  const taxableAmount = Number(Math.max(0, subtotal - discount).toFixed(2));
  const tax = Number(((taxableAmount * safeTaxPct) / 100).toFixed(2));
  const total = Number((taxableAmount + tax).toFixed(2));
  return { subtotal, discount, taxableAmount, tax, total };
}

export interface UnitEconomicsInput {
  unitCost: number;
  shippingOrDelivery: number;
  platformFeePct: number;
  sellingPrice: number;
  fixedMonthlyCost: number;
  monthlyProfitGoal: number;
}

export interface UnitEconomicsResult {
  feePerUnit: number;
  totalCostPerUnit: number;
  netProfitPerUnit: number;
  grossMarginPct: number;
  markupPct: number;
  breakevenUnits: number | null;
  goalUnits: number | null;
  suggestedTiers: Array<{ label: string; marginPct: number; price: number }>;
}

export function calculateUnitEconomics(input: UnitEconomicsInput): UnitEconomicsResult {
  const cost = Number.isFinite(input.unitCost) ? Math.max(0, input.unitCost) : 0;
  const shipping = Number.isFinite(input.shippingOrDelivery)
    ? Math.max(0, input.shippingOrDelivery)
    : 0;
  const feePct = Number.isFinite(input.platformFeePct)
    ? Math.max(0, Math.min(80, input.platformFeePct))
    : 0;
  const price = Number.isFinite(input.sellingPrice) ? Math.max(0, input.sellingPrice) : 0;
  const fixed = Number.isFinite(input.fixedMonthlyCost) ? Math.max(0, input.fixedMonthlyCost) : 0;
  const goal = Number.isFinite(input.monthlyProfitGoal) ? Math.max(0, input.monthlyProfitGoal) : 0;

  const baseCost = cost + shipping;
  const feePerUnit = Number(((price * feePct) / 100).toFixed(2));
  const totalCostPerUnit = Number((baseCost + feePerUnit).toFixed(2));
  const netProfitPerUnit = Number((price - totalCostPerUnit).toFixed(2));
  const grossMarginPct = price > 0 ? Number(((netProfitPerUnit / price) * 100).toFixed(1)) : 0;
  const markupPct = baseCost > 0 ? Number((((price - baseCost) / baseCost) * 100).toFixed(1)) : 0;

  const breakevenUnits =
    netProfitPerUnit > 0 ? Math.ceil(fixed / netProfitPerUnit) : fixed === 0 ? 0 : null;
  const goalUnits =
    netProfitPerUnit > 0 ? Math.ceil((fixed + goal) / netProfitPerUnit) : null;

  const priceForMargin = (targetMarginPct: number) => {
    const denom = 1 - targetMarginPct / 100 - feePct / 100;
    if (denom <= 0.05) return Number((baseCost * 3).toFixed(2));
    return Number((baseCost / denom).toFixed(2));
  };

  return {
    feePerUnit,
    totalCostPerUnit,
    netProfitPerUnit,
    grossMarginPct,
    markupPct,
    breakevenUnits,
    goalUnits,
    suggestedTiers: [
      { label: 'Value Entry', marginPct: 35, price: priceForMargin(35) },
      { label: 'Healthy Growth', marginPct: 55, price: priceForMargin(55) },
      { label: 'Premium Brand', marginPct: 70, price: priceForMargin(70) },
    ],
  };
}

export interface SaasProjectionInput {
  priceMonthly: number;
  startingCustomers: number;
  newPerMonth: number;
  monthlyChurnPct: number;
  monthlyFixedCost: number;
  months: number;
}

export interface SaasMonthPoint {
  month: number;
  customers: number;
  mrr: number;
  profit: number;
}

export interface SaasProjectionResult {
  points: SaasMonthPoint[];
  finalMrr: number;
  finalArr: number;
  totalRevenue: number;
  totalProfit: number;
  estimatedLtv: number;
}

export function projectSaasRevenue(input: SaasProjectionInput): SaasProjectionResult {
  const price = Number.isFinite(input.priceMonthly) ? Math.max(0, input.priceMonthly) : 0;
  let customers = Number.isFinite(input.startingCustomers)
    ? Math.max(0, Math.round(input.startingCustomers))
    : 0;
  const newPerMonth = Number.isFinite(input.newPerMonth) ? Math.max(0, input.newPerMonth) : 0;
  const churnRate = Number.isFinite(input.monthlyChurnPct)
    ? Math.max(0, Math.min(90, input.monthlyChurnPct)) / 100
    : 0;
  const cost = Number.isFinite(input.monthlyFixedCost) ? Math.max(0, input.monthlyFixedCost) : 0;
  const months = Math.max(1, Math.min(24, Math.round(input.months || 6)));

  const points: SaasMonthPoint[] = [];
  let totalRevenue = 0;
  let totalProfit = 0;

  for (let m = 1; m <= months; m++) {
    customers = Math.max(0, customers * (1 - churnRate) + newPerMonth);
    const roundedCust = Math.round(customers);
    const mrr = Number((roundedCust * price).toFixed(2));
    const profit = Number((mrr - cost).toFixed(2));
    totalRevenue += mrr;
    totalProfit += profit;
    points.push({ month: m, customers: roundedCust, mrr, profit });
  }

  const finalMrr = points[points.length - 1]?.mrr ?? 0;
  const finalArr = Number((finalMrr * 12).toFixed(2));
  const effectiveChurn = Math.max(0.02, churnRate);
  const estimatedLtv = Number((price / effectiveChurn).toFixed(2));

  return {
    points,
    finalMrr,
    finalArr,
    totalRevenue: Number(totalRevenue.toFixed(2)),
    totalProfit: Number(totalProfit.toFixed(2)),
    estimatedLtv,
  };
}
