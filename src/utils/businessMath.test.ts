import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateInvoiceTotals,
  calculateUnitEconomics,
  projectSaasRevenue,
} from './businessMath.ts';

test('calculateInvoiceTotals computes subtotal, capped discount, tax, and total accurately', () => {
  const res = calculateInvoiceTotals(
    [
      { id: '1', description: 'Strategy Session', quantity: 2, unitPrice: 150 },
      { id: '2', description: 'Setup Package', quantity: 1, unitPrice: 200 },
    ],
    10,
    50
  );
  assert.equal(res.subtotal, 500);
  assert.equal(res.discount, 50);
  assert.equal(res.taxableAmount, 450);
  assert.equal(res.tax, 45);
  assert.equal(res.total, 495);

  const capped = calculateInvoiceTotals(
    [{ id: '1', description: 'Small Item', quantity: 1, unitPrice: 20 }],
    0,
    999
  );
  assert.equal(capped.discount, 20);
  assert.equal(capped.total, 0);
});

test('calculateUnitEconomics computes profit, margin, breakeven, and tiered prices', () => {
  const res = calculateUnitEconomics({
    unitCost: 18,
    shippingOrDelivery: 7,
    platformFeePct: 5,
    sellingPrice: 60,
    fixedMonthlyCost: 640,
    monthlyProfitGoal: 1920,
  });
  assert.equal(res.feePerUnit, 3);
  assert.equal(res.totalCostPerUnit, 28);
  assert.equal(res.netProfitPerUnit, 32);
  assert.equal(res.grossMarginPct, 53.3);
  assert.equal(res.breakevenUnits, 20);
  assert.equal(res.goalUnits, 80);
  assert.equal(res.suggestedTiers.length, 3);
  assert.ok(res.suggestedTiers[2].price > res.suggestedTiers[0].price);
});

test('projectSaasRevenue projects growth curves, MRR, ARR, and LTV cleanly', () => {
  const res = projectSaasRevenue({
    priceMonthly: 15,
    startingCustomers: 10,
    newPerMonth: 10,
    monthlyChurnPct: 5,
    monthlyFixedCost: 100,
    months: 6,
  });
  assert.equal(res.points.length, 6);
  assert.ok(res.finalMrr > res.points[0].mrr);
  assert.equal(res.finalArr, Number((res.finalMrr * 12).toFixed(2)));
  assert.equal(res.estimatedLtv, 300);
  assert.ok(res.totalProfit > 0);
});
