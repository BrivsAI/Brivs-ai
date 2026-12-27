import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTradingViewAlertPayload,
  buildTradingViewUrls,
  mapToTradingViewInterval,
  mapToTradingViewSymbol,
} from './tradingView.ts';

test('mapToTradingViewSymbol maps equities, crypto, FX, futures, and indices accurately', () => {
  assert.equal(mapToTradingViewSymbol('spy'), 'AMEX:SPY');
  assert.equal(mapToTradingViewSymbol('BTC-USD'), 'BINANCE:BTCUSDT');
  assert.equal(mapToTradingViewSymbol('EURUSD=X'), 'FX:EURUSD');
  assert.equal(mapToTradingViewSymbol('GC=F'), 'COMEX:GC1!');
  assert.equal(mapToTradingViewSymbol('^GSPC'), 'SP:SPX');
  assert.equal(mapToTradingViewSymbol('NASDAQ:MSFT'), 'NASDAQ:MSFT');
  assert.equal(mapToTradingViewSymbol('PLTR'), 'PLTR');
});

test('mapToTradingViewInterval and buildTradingViewUrls construct safe https deep links', () => {
  assert.equal(mapToTradingViewInterval('1H'), '60');
  assert.equal(mapToTradingViewInterval('4h'), '240');
  assert.equal(mapToTradingViewInterval('1D'), 'D');
  assert.equal(mapToTradingViewInterval('unknown'), 'D');

  const mapped = buildTradingViewUrls('BTC-USD', '4H');
  assert.equal(mapped.tvSymbol, 'BINANCE:BTCUSDT');
  assert.equal(mapped.interval, '240');
  assert.equal(
    mapped.chartUrl,
    'https://www.tradingview.com/chart/?symbol=BINANCE%3ABTCUSDT&interval=240'
  );
  assert.equal(
    mapped.symbolPageUrl,
    'https://www.tradingview.com/symbols/BINANCE-BTCUSDT/'
  );
});

test('buildTradingViewAlertPayload returns valid JSON with TradingView placeholders', () => {
  const raw = buildTradingViewAlertPayload({
    symbol: 'NVDA',
    timeframe: '1H',
    event: 'Breakout above resistance',
    bias: 'bullish',
    note: 'Check volume confirmation',
  });
  const parsed = JSON.parse(raw) as Record<string, string>;
  assert.equal(parsed.source, 'tradingview');
  assert.equal(parsed.symbol, '{{ticker}}');
  assert.equal(parsed.exchangeSymbol, 'NASDAQ:NVDA');
  assert.equal(parsed.bias, 'bullish');
  assert.equal(parsed.price, '{{close}}');
  assert.equal(parsed.note, 'Check volume confirmation');
});
