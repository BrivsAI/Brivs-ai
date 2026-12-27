import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Check,
  Copy,
  FileSpreadsheet,
  MessageSquare,
  Plus,
  Printer,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  calculateInvoiceTotals,
  calculateUnitEconomics,
  projectSaasRevenue,
  type InvoiceLineItem,
} from '../utils/businessMath';
const formatUsd = (amount: number): string =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);

type ToolsTab = 'invoice' | 'margin' | 'mrr' | 'hooks';

interface CopyTemplate {
  id: string;
  category: 'TikTok / Reels Hooks' | 'Client DM Openers' | 'Landing Headlines' | 'Objection Handlers';
  title: string;
  template: string;
}

const COPY_TEMPLATES: CopyTemplate[] = [
  {
    id: 'hk_1',
    category: 'TikTok / Reels Hooks',
    title: 'Before / After Chart Breakdown',
    template:
      'I stopped guessing trades the second my chart gave me an exact entry, stop, and trap warning on my second screen. Watch this live on [TICKER]...',
  },
  {
    id: 'hk_2',
    category: 'TikTok / Reels Hooks',
    title: 'Contrarian Curiosity Hook',
    template:
      'Most people pay $50–$100/mo for bloated AI subscriptions they barely touch. Here is how I run charts, invoices, and content from one $25 workstation.',
  },
  {
    id: 'hk_3',
    category: 'TikTok / Reels Hooks',
    title: '60-Second Build Proof',
    template:
      'Watch me turn one rough idea into a priced offer, client invoice, and 7-day launch plan in under 60 seconds without opening five tabs.',
  },
  {
    id: 'dm_1',
    category: 'Client DM Openers',
    title: 'Value-First Trading Community DM',
    template:
      'Hey [Name] — saw you post about [TICKER]. I built a free dual-screen chart copilot that grades setups (A+ to Wait) and flags fakeout traps live. Want the link to test it tonight?',
  },
  {
    id: 'dm_2',
    category: 'Client DM Openers',
    title: 'Direct Freelance / Service Outreach',
    template:
      'Quick question [Name] — I mapped out 2 simple ways [Company] could save [X hours/week] on [pain point]. Mind if I send a 3-bullet breakdown? Zero pitch.',
  },
  {
    id: 'dm_3',
    category: 'Client DM Openers',
    title: 'Warm Follow-Up (No Pressure)',
    template:
      'Bumping this up briefly [Name] — still happy to hold that spot for [deliverable] this week. Let me know if timing shifted and I will circle back next month.',
  },
  {
    id: 'lp_1',
    category: 'Landing Headlines',
    title: 'Speed + Outcome Formula',
    template: 'Go from [raw input] to [measurable outcome] in [timeframe]—without [common frustration].',
  },
  {
    id: 'lp_2',
    category: 'Landing Headlines',
    title: 'All-In-One Cost Anchor',
    template: 'Replace [Tool A], [Tool B], and [Tool C] with one fast workspace built for people who actually execute.',
  },
  {
    id: 'ob_1',
    category: 'Objection Handlers',
    title: '"It is too expensive"',
    template:
      'Totally fair to watch costs. That is why Standard is just $10/mo—if it saves you even one bad trade or one hour of client admin this month, it paid for itself several times over.',
  },
  {
    id: 'ob_2',
    category: 'Objection Handlers',
    title: '"Let me think about it"',
    template:
      'Of course. What is the main piece you want to be sure about—results, setup time, or pricing? Happy to clear that up right now so you can decide cleanly.',
  },
];

export function ToolsWorkspace() {
  const { launchChatWithPrompt } = useWorkspace();
  const [tab, setTab] = useState<ToolsTab>('invoice');

  // 1. Invoice & Quote Builder state
  const [bizName, setBizName] = useState('BRIVS Creative Studio');
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState(`INV-${new Date().getFullYear()}-001`);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [taxPct, setTaxPct] = useState('0');
  const [discountUsd, setDiscountUsd] = useState('0');
  const [paymentNote, setPaymentNote] = useState('Pay via Venmo @Brivs44 or reply for bank link.');
  const [items, setItems] = useState<InvoiceLineItem[]>([
    { id: 'li_1', description: 'Strategy & Setup Package', quantity: 1, unitPrice: 250 },
    { id: 'li_2', description: 'Custom Deliverables & Review', quantity: 2, unitPrice: 125 },
  ]);
  const [copiedInvoice, setCopiedInvoice] = useState(false);

  // 2. Profit & Margin Calculator state
  const [unitCost, setUnitCost] = useState('18');
  const [shippingCost, setShippingCost] = useState('6');
  const [feePct, setFeePct] = useState('5');
  const [sellingPrice, setSellingPrice] = useState('58');
  const [fixedCost, setFixedCost] = useState('300');
  const [profitGoal, setProfitGoal] = useState('2500');

  // 3. MRR & Revenue Simulator state
  const [saasPrice, setSaasPrice] = useState('15');
  const [startCust, setStartCust] = useState('12');
  const [newPerMonth, setNewPerMonth] = useState('15');
  const [churnPct, setChurnPct] = useState('6');
  const [saasCost, setSaasCost] = useState('50');
  const [months, setMonths] = useState('6');

  // 4. Viral Hooks & Copy Lab state
  const [hookCategory, setHookCategory] = useState<'All' | CopyTemplate['category']>('All');
  const [copiedHookId, setCopiedHookId] = useState<string | null>(null);

  const invoiceTotals = useMemo(
    () =>
      calculateInvoiceTotals(
        items,
        Number.parseFloat(taxPct) || 0,
        Number.parseFloat(discountUsd) || 0
      ),
    [discountUsd, items, taxPct]
  );

  const unitEcon = useMemo(
    () =>
      calculateUnitEconomics({
        unitCost: Number.parseFloat(unitCost) || 0,
        shippingOrDelivery: Number.parseFloat(shippingCost) || 0,
        platformFeePct: Number.parseFloat(feePct) || 0,
        sellingPrice: Number.parseFloat(sellingPrice) || 0,
        fixedMonthlyCost: Number.parseFloat(fixedCost) || 0,
        monthlyProfitGoal: Number.parseFloat(profitGoal) || 0,
      }),
    [feePct, fixedCost, profitGoal, sellingPrice, shippingCost, unitCost]
  );

  const saasResult = useMemo(
    () =>
      projectSaasRevenue({
        priceMonthly: Number.parseFloat(saasPrice) || 0,
        startingCustomers: Number.parseFloat(startCust) || 0,
        newPerMonth: Number.parseFloat(newPerMonth) || 0,
        monthlyChurnPct: Number.parseFloat(churnPct) || 0,
        monthlyFixedCost: Number.parseFloat(saasCost) || 0,
        months: Number.parseInt(months, 10) || 6,
      }),
    [churnPct, months, newPerMonth, saasCost, saasPrice, startCust]
  );

  const maxMrr = Math.max(100, ...saasResult.points.map((p) => p.mrr));

  const copyInvoiceSummary = async () => {
    const lines = [
      `${bizName} — ${invoiceNumber}`,
      `Bill To: ${clientName || 'Client'}${clientEmail ? ` (${clientEmail})` : ''}`,
      `Due Date: ${dueDate}`,
      '',
      ...items.map(
        (it) => `- ${it.description} (${it.quantity} × ${formatUsd(it.unitPrice)}) = ${formatUsd(it.quantity * it.unitPrice)}`
      ),
      '',
      `Subtotal: ${formatUsd(invoiceTotals.subtotal)}`,
      invoiceTotals.discount > 0 ? `Discount: -${formatUsd(invoiceTotals.discount)}` : null,
      invoiceTotals.tax > 0 ? `Tax (${taxPct}%): ${formatUsd(invoiceTotals.tax)}` : null,
      `TOTAL DUE: ${formatUsd(invoiceTotals.total)}`,
      '',
      paymentNote,
    ].filter(Boolean);
    await navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    setCopiedInvoice(true);
    window.setTimeout(() => setCopiedInvoice(false), 2000);
  };

  const visibleTemplates =
    hookCategory === 'All'
      ? COPY_TEMPLATES
      : COPY_TEMPLATES.filter((t) => t.category === hookCategory);

  const TABS: Array<{ id: ToolsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'invoice', label: 'Invoice & Quote Builder', icon: FileSpreadsheet },
    { id: 'margin', label: 'Profit & Pricing Calc', icon: Calculator },
    { id: 'mrr', label: 'MRR & Growth Sim', icon: TrendingUp },
    { id: 'hooks', label: 'Hooks & Sales Scripts', icon: Zap },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <div className="space-y-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Money &amp; Business Tools
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Instant client invoices, profit/margin math, recurring revenue projections, and conversion scripts—100% instant with zero AI wait time.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 max-w-full print:hidden">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: INVOICE & QUOTE BUILDER */}
      {tab === 'invoice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Your Business / Name</label>
                <input
                  type="text"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Invoice #</label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Client Name</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Due Date</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Line Items</h2>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      { id: `li_${Date.now()}`, description: '', quantity: 1, unitPrice: 100 },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Item</span>
                </button>
              </div>
              <div className="space-y-2">
                {items.map((item) => (
                  <div key={item.id} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={item.description}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === item.id ? { ...x, description: e.target.value } : x))
                        )
                      }
                      placeholder="Service or product description"
                      className="col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min="0"
                      value={item.quantity}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, quantity: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      aria-label="Quantity"
                      className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-2 text-xs font-mono tabular-nums text-right text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.unitPrice}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === item.id ? { ...x, unitPrice: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      aria-label="Unit price"
                      className="col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-2 text-xs font-mono tabular-nums text-right text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      aria-label="Remove line item"
                      onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
                      className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Tax %</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.5"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Discount ($)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={discountUsd}
                  onChange={(e) => setDiscountUsd(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Client Email</label>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  placeholder="client@email.com"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Payment Instructions</label>
              <input
                type="text"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Live Printable Preview Card */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-medium text-blue-600 dark:text-blue-400">INVOICE</p>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5">{bizName || 'Your Business'}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Bill to: {clientName || 'Client Name'}
                </p>
              </div>
              <div className="text-right font-mono text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">{invoiceNumber}</p>
                <p>Due {dueDate}</p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              {items.map((it) => (
                <div key={it.id} className="flex items-center justify-between gap-3">
                  <span className="text-slate-700 dark:text-slate-300 truncate">
                    {it.description || 'Item'} × {it.quantity}
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                    {formatUsd(it.quantity * it.unitPrice)}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatUsd(invoiceTotals.subtotal)}</span>
              </div>
              {invoiceTotals.discount > 0 && (
                <div className="flex justify-between text-green-600 dark:text-green-400">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">-{formatUsd(invoiceTotals.discount)}</span>
                </div>
              )}
              {invoiceTotals.tax > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Tax ({taxPct}%)</span>
                  <span className="font-mono tabular-nums">{formatUsd(invoiceTotals.tax)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold text-slate-900 dark:text-slate-100 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>Total Due</span>
                <span className="font-mono tabular-nums">{formatUsd(invoiceTotals.total)}</span>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded-lg p-3 border border-slate-200 dark:border-slate-800">
              {paymentNote}
            </p>

            <div className="flex flex-wrap gap-2 print:hidden">
              <button
                type="button"
                onClick={() => void copyInvoiceSummary()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
              >
                {copiedInvoice ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>{copiedInvoice ? 'Copied Summary' : 'Copy Invoice Text'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PROFIT, MARGIN & PRICING CALCULATOR */}
      {tab === 'margin' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Product / Offer Numbers
            </h2>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Unit / Delivery Cost ($)', value: unitCost, setter: setUnitCost },
                { label: 'Shipping / Fulfillment ($)', value: shippingCost, setter: setShippingCost },
                { label: 'Platform / Card Fee (%)', value: feePct, setter: setFeePct },
                { label: 'Selling Price ($)', value: sellingPrice, setter: setSellingPrice },
                { label: 'Fixed Monthly Cost ($)', value: fixedCost, setter: setFixedCost },
                { label: 'Monthly Profit Goal ($)', value: profitGoal, setter: setProfitGoal },
              ].map((field) => (
                <div key={field.label} className="space-y-1">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    {field.label}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={field.value}
                    onChange={(e) => field.setter(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Profit / Sale</p>
                <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${unitEcon.netProfitPerUnit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                  {formatUsd(unitEcon.netProfitPerUnit)}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Gross Margin</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {unitEcon.grossMarginPct}%
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Breakeven Sales</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {unitEcon.breakevenUnits !== null ? `${unitEcon.breakevenUnits}/mo` : '—'}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Goal Sales</p>
                <p className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                  {unitEcon.goalUnits !== null ? `${unitEcon.goalUnits}/mo` : '—'}
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recommended Price Tiers
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {unitEcon.suggestedTiers.map((tier) => (
                  <button
                    key={tier.label}
                    type="button"
                    onClick={() => setSellingPrice(tier.price.toFixed(2))}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/70 bg-slate-50 dark:bg-slate-950 p-3.5 transition-colors"
                  >
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{tier.label}</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {formatUsd(tier.price)}
                    </p>
                    <p className="text-[11px] text-blue-600 dark:text-blue-400 mt-1">
                      {tier.marginPct}% net margin · Click to apply
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MRR & REVENUE SIMULATOR */}
      {tab === 'mrr' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Subscription Assumptions
            </h2>
            {[
              { label: 'Avg Monthly Price ($)', value: saasPrice, setter: setSaasPrice },
              { label: 'Starting Customers', value: startCust, setter: setStartCust },
              { label: 'New Customers / Month', value: newPerMonth, setter: setNewPerMonth },
              { label: 'Monthly Churn (%)', value: churnPct, setter: setChurnPct },
              { label: 'Monthly Tool / Ad Cost ($)', value: saasCost, setter: setSaasCost },
              { label: 'Forecast Horizon (Months)', value: months, setter: setMonths },
            ].map((f) => (
              <div key={f.label} className="space-y-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">{f.label}</label>
                <input
                  type="number"
                  min="0"
                  value={f.value}
                  onChange={(e) => f.setter(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>
            ))}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Ending MRR</p>
                <p className="text-xl font-bold font-mono tabular-nums text-green-600 dark:text-green-400 mt-1">
                  {formatUsd(saasResult.finalMrr)}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Projected ARR</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {formatUsd(saasResult.finalArr)}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Est. Customer LTV</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {formatUsd(saasResult.estimatedLtv)}
                </p>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">Cumulative Profit</p>
                <p className="text-xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                  {formatUsd(saasResult.totalProfit)}
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Monthly Recurring Revenue Curve
              </h3>
              <div className="grid grid-flow-col auto-cols-fr gap-2 items-end h-44 pt-4">
                {saasResult.points.map((pt) => {
                  const pct = Math.max(4, Math.round((pt.mrr / maxMrr) * 100));
                  return (
                    <div key={pt.month} className="flex flex-col items-center gap-1.5 h-full justify-end">
                      <span className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        ${Math.round(pt.mrr)}
                      </span>
                      <div
                        className="w-full max-w-[44px] rounded-t-md bg-blue-600 transition-all"
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        M{pt.month}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: VIRAL HOOKS & SALES COPY LAB */}
      {tab === 'hooks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              ['All', 'TikTok / Reels Hooks', 'Client DM Openers', 'Landing Headlines', 'Objection Handlers'] as const
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setHookCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  hookCategory === cat
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-500/60'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                    {tpl.category}
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.title}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {tpl.template}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(tpl.template).then(() => {
                        setCopiedHookId(tpl.id);
                        window.setTimeout(() => setCopiedHookId(null), 1800);
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {copiedHookId === tpl.id ? (
                      <Check className="w-3.5 h-3.5 text-green-600" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedHookId === tpl.id ? 'Copied' : 'Copy Template'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      launchChatWithPrompt(
                        `Customize this ${tpl.category} template for my offer and give me 3 punchy variations:\n\n"${tpl.template}"`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
                  >
                    <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Customize with AI</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
