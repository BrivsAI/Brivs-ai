export type GuideCategory = 'Trading Desks' | 'Core AI & Files' | 'TradingView & Account';

export interface ToolGuideItem {
  id: string;
  title: string;
  category: GuideCategory;
  summary: string;
  steps: string[];
  tip: string;
  planNote?: string;
  imageSrc?: string;
  imageAlt?: string;
  target:
    | { kind: 'view'; view: 'chat' | 'trading' | 'research' | 'files' | 'plans' | 'hub' | 'workflows' | 'tools' | 'make' | 'images' | 'copilot' }
    | {
        kind: 'tradingTab';
        tab:
          | 'analyzer'
          | 'replay'
          | 'paper'
          | 'playbook'
          | 'trackrecord'
          | 'scanner'
          | 'backtest'
          | 'options'
          | 'montecarlo'
          | 'risk'
          | 'journal'
          | 'watchlist'
          | 'tradingview';
      };
}

export const TOOL_GUIDES: ToolGuideItem[] = [
  {
    id: 'analyzer',
    title: 'Market Terminal & AI Analyst',
    category: 'Trading Desks',
    summary: 'Interactive live candlestick charts for stocks, ETFs, crypto, forex, indices, and futures with a built-in AI analyst.',
    steps: [
      'Search any symbol (SPY, NVDA, BTC-USD, EURUSD=X, GC=F) or pick from the left watchlist.',
      'Choose a timeframe (5m to 1M), toggle indicators (SMA, EMA, RSI, MACD), or draw horizontal/trend levels.',
      'Click Explain this move, Key levels, or type a custom question to run the server-grounded AI readout.',
      'Every fresh directional call logs automatically into the Track Record scoreboard.',
    ],
    tip: 'Use the Screenshot Reader strip below the chart to upload a TradingView screenshot for a quick second opinion.',
    planNote: 'Free includes limited AI chart analyses per month plus an instant no-signup Sample Demo; paid plans unlock higher caps and all 12 Pro desks.',
    target: { kind: 'tradingTab', tab: 'analyzer' },
  },
  {
    id: 'replay',
    title: 'Chart Replay Game',
    category: 'Trading Desks',
    summary: 'Practice reading real price action with zero AI calls — hide the next bars, call Up or Down, watch the reveal, and track your streak.',
    steps: [
      'Pick any quick ticker (SPY, QQQ, NVDA, BTC, EURUSD, Gold) or type a custom symbol.',
      'Choose how many future candles to hide (5, 10, or 20) and toggle animated or instant reveal.',
      'Click Guess Up / Guess Down (or press ↑ / ↓) to reveal what actually happened.',
      'Hit Share Streak to download a branded brivsai.com PNG card for clips and social posts.',
    ],
    tip: 'Zero AI calls or sign-in required — your streak and best run auto-save on this device.',
    target: { kind: 'tradingTab', tab: 'replay' },
  },
  {
    id: 'paper',
    title: 'Paper Trading Account',
    category: 'Trading Desks',
    summary: 'Practice trades with a custom virtual starting balance ($1k–$1M presets or any dollar amount), live quotes, open positions, unrealized P&L, and closed history.',
    steps: [
      'Click Start: $100k in the top right to pick a preset ($1k–$1M) or type your own starting equity.',
      'Enter any ticker (or tap a quick symbol), pick Long or Short, enter shares/units, and submit.',
      'Track live unrealized P&L in Open Positions and click Close to lock in realized gains or losses.',
      'Use Reset anytime to restart fresh at your chosen starting balance — saved locally and in JSON backups.',
    ],
    tip: 'Pair Paper Trading with Live Lens or the Chart Replay Game to test rules before risking real money.',
    target: { kind: 'tradingTab', tab: 'paper' },
  },
  {
    id: 'trackrecord',
    title: 'AI Analysis Track Record',
    category: 'Trading Desks',
    summary: 'Live hit/miss scoreboard tracking every AI chart call against real market prices using a strict ±0.5% directional band.',
    steps: [
      'Switch between Global Live (all logged platform calls) and My Calls (your personal history).',
      'Bullish calls score Hit above +0.5% and Miss below −0.5% (inverted for Bearish). Neutral calls stay excluded from Hit Rate %.',
      'Pro, Ultimate, and Admin accounts can hit Re-score Live to refresh quotes across all tracked tickers at once.',
      'Click Open on any row to jump straight back to that ticker chart.',
    ],
    tip: 'Sign in with Google so your personal call log syncs to your account across devices.',
    planNote: 'Free: KPIs + 3 latest calls. Standard: 15 calls + ticker search. Pro+: full history, breakdowns, live re-score & CSV export.',
    target: { kind: 'tradingTab', tab: 'trackrecord' },
  },
  {
    id: 'playbook',
    title: 'AI Playbook & Signals',
    category: 'Trading Desks',
    summary: '6-factor confluence grader (A+ to Wait) with Bull/Base/Bear scenarios, entry/stop/target levels, and an if-then trade plan.',
    steps: [
      'Load a live ticker in the Market Terminal first so candle metrics are active.',
      'Open Playbook to inspect trend, momentum, volume, and moving-average confluence.',
      'Choose Day Trade, Swing, or Position style and generate a written War Room game plan.',
      'Send the levels straight into Position & Risk to size the setup accurately.',
    ],
    tip: 'Treat lower grades (C / Wait) as a signal to stay patient instead of forcing a trade.',
    target: { kind: 'tradingTab', tab: 'playbook' },
  },
  {
    id: 'scanner',
    title: 'Live Scanner',
    category: 'Trading Desks',
    summary: 'Multi-ticker table scoring price change, RSI(14), SMA alignment, and volume ratio to spot movers fast.',
    steps: [
      'Enter comma-separated tickers (e.g., SPY, QQQ, NVDA, BTC-USD, AMD).',
      'Click Run Scanner to fetch fresh metrics and automated bullish/bearish scores.',
      'Check the highlighted top bullish and bearish setups at the top of the desk.',
    ],
    tip: 'Trim your scanner list to 6–10 liquid names you actually trade so each scan is crisp and fast.',
    target: { kind: 'tradingTab', tab: 'scanner' },
  },
  {
    id: 'backtest',
    title: 'Backtest Lab',
    category: 'Trading Desks',
    summary: 'Test rule-based strategies (SMA Cross, EMA Pullback, RSI Reversion, Bollinger Breakout) on historical candles.',
    steps: [
      'Load live data or upload a CSV OHLC file (including exports from TradingView).',
      'Pick a strategy, starting capital, ATR stop multiplier, and take-profit R target.',
      'Review win rate, drawdown, profit factor, and the simulated equity curve.',
      'Compare all 4 strategies side by side and ask AI for a critique of weaknesses.',
    ],
    tip: 'Check max drawdown before celebrating total return — smooth equity curves are easier to stick with.',
    target: { kind: 'tradingTab', tab: 'backtest' },
  },
  {
    id: 'options',
    title: 'Options Lab',
    category: 'Trading Desks',
    summary: 'Build multi-leg options payoff diagrams to visualize max profit, max loss, and breakeven prices at expiration.',
    steps: [
      'Set the current spot price of the underlying asset.',
      'Add or edit long/short call and put legs with strike, premium, and contract count.',
      'Inspect the payoff chart to verify downside risk and breakeven zones before entering.',
    ],
    tip: 'Always model spreads with realistic mid-price premiums rather than optimistic fills.',
    target: { kind: 'tradingTab', tab: 'options' },
  },
  {
    id: 'montecarlo',
    title: 'Monte Carlo & Kelly',
    category: 'Trading Desks',
    summary: 'Simulate random equity curves from your win rate, average win/loss R, and risk-per-trade %.',
    steps: [
      'Enter your starting account size, historical win rate, avg win R, and avg loss R.',
      'Adjust risk per trade % to see how losing streaks affect drawdowns.',
      'Use half-Kelly as an upper bound reference — most disciplined traders risk far less.',
    ],
    tip: 'Pull your real win rate from the Paper Journal tab instead of guessing.',
    target: { kind: 'tradingTab', tab: 'montecarlo' },
  },
  {
    id: 'risk',
    title: 'Position & Risk Calculator',
    category: 'Trading Desks',
    summary: 'Calculate exact share/unit size from your account balance, max risk %, entry price, and stop loss.',
    steps: [
      'Choose Long or Short and enter account size, risk %, entry, stop, and target.',
      'Read exact dollar risk, position size, and reward-to-risk (R:R) ratio.',
      'Send the planned setup straight to your Watchlist or Paper Journal in one click.',
    ],
    tip: 'Keeping risk per trade at 0.5%–1.5% keeps normal losing streaks survivable.',
    target: { kind: 'tradingTab', tab: 'risk' },
  },
  {
    id: 'journal',
    title: 'Paper Journal',
    category: 'Trading Desks',
    summary: 'Log completed or simulated trades with setups, notes, checklist discipline, and AI pattern reviews.',
    steps: [
      'Enter ticker, direction, entry/exit price, quantity, setup tag, and brief notes.',
      'Filter by Long/Short or search by ticker and setup to find recurring mistakes.',
      'Run the AI Journal Review to spot edge leaks and export your trades as CSV anytime.',
    ],
    tip: 'Write one honest sentence about *why* you entered while the trade is still fresh.',
    target: { kind: 'tradingTab', tab: 'journal' },
  },
  {
    id: 'watchlist',
    title: 'Watchlist & Gameplan',
    category: 'Trading Desks',
    summary: 'Track key support, resistance, bias, and invalidation levels for your top setups and generate a daily session plan.',
    steps: [
      'Add each symbol you are stalking with clear invalidation levels.',
      'Include brief macro or catalyst notes for the upcoming session.',
      'Generate a structured gameplan so you execute pre-defined triggers instead of reacting emotionally.',
    ],
    tip: 'Pair each watchlist name with a TradingView alert from the TradingView tab.',
    target: { kind: 'tradingTab', tab: 'watchlist' },
  },
  {
    id: 'tradingview',
    title: 'TradingView Bridge',
    category: 'TradingView & Account',
    summary: 'Open any ticker straight in TradingView charts, copy alert webhook JSON payloads, and bring charts back into BRIVS.',
    steps: [
      'Type or pick a symbol and timeframe to generate an exact TradingView deep link.',
      'Click Open in TradingView to launch Supercharts, Screeners, or the Economic Calendar.',
      'Use the Alert JSON Builder to standardize TradingView alert payloads.',
      'Bring TradingView charts back via Screenshot Reader or CSV OHLC export.',
    ],
    tip: 'Crypto (BTC-USD → BINANCE:BTCUSDT), FX (EURUSD=X → FX:EURUSD), and futures map automatically.',
    target: { kind: 'tradingTab', tab: 'tradingview' },
  },
  {
    id: 'chat',
    title: 'Main AI Chat',
    category: 'Core AI & Files',
    summary: 'Full conversational AI workspace with live market pulse starters, saved chat history, and custom reply style.',
    steps: [
      'Type any trading, strategy, coding, writing, or business question directly.',
      'Click a live ticker pill or starter prompt to open a guided analysis fast.',
      'Use Personalize AI in the Tools drawer to set your preferred reply style and goals.',
    ],
    tip: 'Press ⌘K (or Ctrl+K) anywhere to jump between tools, chats, and this Help guide instantly.',
    target: { kind: 'view', view: 'chat' },
  },
  {
    id: 'research',
    title: 'Market Research',
    category: 'Core AI & Files',
    summary: 'Focused research workspace for macro topics, earnings previews, catalysts, and saveable briefs.',
    steps: [
      'Enter a ticker, sector theme, or macro question (e.g., FOMC rate path).',
      'Review the structured brief and save important summaries to your workspace.',
    ],
    tip: 'Save key macro briefs before major events so you can compare expectations against the actual move.',
    target: { kind: 'view', view: 'research' },
  },
  {
    id: 'files',
    title: 'Work With Files',
    category: 'Core AI & Files',
    summary: 'Upload CSVs, earnings docs, PDFs, or chart screenshots to summarize and extract actionable takeaways.',
    steps: [
      'Drop or select a supported document or chart image.',
      'Ask targeted questions about numbers, risks, or structure.',
    ],
    tip: 'CSV market exports can also be dropped straight into the Backtest Lab.',
    target: { kind: 'view', view: 'files' },
  },
  {
    id: 'plans',
    title: 'Plans, Sign-In & Cloud Sync',
    category: 'TradingView & Account',
    summary: 'Sign in with Google to save chats, trades, workflows, and Track Record history across devices, or upgrade your tier.',
    steps: [
      'Click Sign in in the header to link your Google account.',
      'Check Saved locally / Cloud synced in the sidebar footer anytime to back up JSON data.',
      'Compare Free, Standard ($10), Pro ($25), Ultimate ($50), and Team ($250/yr) plans inside Plans & Usage.',
    ],
    tip: 'Even before signing in, your workspace auto-saves safely on this device.',
    target: { kind: 'view', view: 'plans' },
  },
];

export const GUIDE_CATEGORIES: Array<GuideCategory | 'All'> = [
  'All',
  'Trading Desks',
  'Core AI & Files',
  'TradingView & Account',
];
