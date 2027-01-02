import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('new demo accounts start armed in paper mode', () => {
  assert.match(html, /startingBalance:MV_PAPER_START,auto:true,autoPauseReason:''/);
  assert.match(html, /const MV_PAPER_SCHEMA_VERSION=3/);
});

test('schema migration preserves the existing explicit auto-trading choice', () => {
  assert.match(html, /x\.auto=x\.auto!==false/);
  assert.doesNotMatch(html, /x\.auto=false;x\.autoPauseReason='Säkerhetsuppdatering installerad/);
});

test('daily loss and loss-streak protections block entries without switching auto off', () => {
  assert.match(html, /s\.dailyStopDate=today;s\.autoPauseReason='Nya entries blockerade resten av dagen/);
  assert.match(html, /if\(mode==='quality'&&lossStreak>=riskCfg\.lossStreak\)\{const latestLoss=/);
  assert.match(html, /Nya entries blockerade i en 4-timmars återhämtningsperiod/);
  assert.doesNotMatch(html, /s\.dailyStopDate=today;s\.auto=false/);
  assert.doesNotMatch(html, /if\(lossStreak>=riskCfg\.lossStreak\)\{s\.auto=false/);
});

test('entry engine ranks qualified candidates using edge, validation and freshness', () => {
  assert.match(html, /const rank=x=>\{const v=x\.validation\|\|\{\}/);
  assert.match(html, /window\.mvPaperEntryDiagnostics=/);
});

test('the best eligible setup may open once per horizon per scan cycle', () => {
  assert.match(html, /const horizon=x\.horizon\|\|'daytrade';if\(openedHorizons\.has\(horizon\)\)continue/);
  assert.match(html, /if\(newTodayCount>=3\|\|Number\(scanCycle\?\.openedCount\|\|0\)>=3\)break; \/\/ Shared cap across all scanners in one manual scan cycle/);
  assert.match(html, /openedHorizons\.add\(horizon\)/);
});

test('news screen covers up to 40 ranked candidates', () => {
  assert.match(html, /const eligible=\(candidates\|\|\[\]\)\.slice\(0,40\)/);
});

test('long-term auto-entry requires verified fundamentals', () => {
  assert.match(html, /horizon==='longterm'&&x\.fundamentalVerified!==true/);
});

test('all trade horizons share one demo balance with different risk rules and clear labels', () => {
  assert.match(html, /daytradeRiskPct:\.75,swingRiskPct:\.5,longtermRiskPct:\.35/);
  assert.match(html, /const horizonRiskPct=riskCfg\[horizon\+'RiskPct'\]/);
  assert.match(html, /trade\.tradeType=horizon==='longterm'\?'LÅNGSIKTIG':horizon==='swing'\?'SWING':'DAYTRADE'/);
  assert.match(html, /mv-trade-type mv-trade-/);
  assert.match(html, /Ett gemensamt demokonto och saldo/);
  assert.match(html, /const MV_PAPER_KEY='mv_auto_paper_account_v1'/);
});

test('manual all-horizon discovery button runs all scanners', () => {
  assert.match(html, /mvPaperScanAll/);
  assert.match(html, /await runScanner\(\);await runStockScanner\(\);await runHorizonScans\(\)/);
});

test('US cash-session equity scanner refreshes every minute during regular hours', () => {
  assert.match(html, /timeZone:'America\/New_York'/);
  assert.match(html, /m>=570&&m<960/);
  assert.match(html, /mvUsCashSessionOpen\(\)\?60\*1000:15\*60\*1000/);
});

test('adaptive analysis is exposed and required before the bot can propose a trade', () => {
  assert.ok(html.includes('window.mvGetAdaptiveTradeAnalysis=()=>analyze()'));
  assert.ok(html.includes('const adaptive=window.mvGetAdaptiveTradeAnalysis?.()'));
  assert.ok(html.includes('!adaptive.plan?.confirmed'));
  assert.ok(html.includes('adaptive.plan.side!==adaptiveSide'));
});

test('adaptive backtest does not present performance statistics from fewer than 30 trades', () => {
  assert.ok(html.includes('r.test.available&&r.test.n>=30'));
  assert.ok(html.includes('Minst 30 krävs för att visa win rate, profit factor och expectancy'));
});

test('bot checks the selected instrument again after asynchronous timeframe refresh', () => {
  assert.ok(html.includes('liveContext=window.mvChartContext?.()||{}'));
  assert.ok(html.includes('liveContext.selected?.[0]===rowSymbol'));
});

test('adaptive analysis blocks confirmation on critical price and volume warnings', () => {
  assert.ok(html.includes('const criticalWarnings=(validation.warnings||[]).filter'));
  assert.ok(html.includes('/Extrem prisförändring|Volym saknas eller är ogiltig/i'));
  assert.ok(html.includes('Datavarningar blockerar en bekräftad trade'));
  assert.ok(html.includes('criticalWarnings,validation') || html.includes('validation,criticalWarnings'));
});

test('manual bot trade plan uses Adaptive Intelligence entry, stop and target', () => {
  assert.ok(html.includes('adaptivePlan=adaptive.plan'));
  assert.ok(html.includes('entry=Number(adaptivePlan.entry),stop=Number(adaptivePlan.stop),target=Number(adaptivePlan.target)'));
  assert.ok(html.includes('rewardDistance/riskDistance>=2.5'));
  assert.ok(html.includes('adaptiveAge<=timeframeSeconds*2'));
  assert.ok(html.includes('adaptiveQuality:adaptive.quality'));
});

test('intraday scanner requires per-symbol Adaptive Intelligence confirmation', () => {
  assert.ok(html.includes('window.mvAnalyzeAdaptiveBars?.(data,\'5m\',id)'));
  assert.ok(html.includes('adaptive.plan.side===signal.side'));
  assert.ok(html.includes("if(!strictCandidate&&!experimentCandidate)return null"));
  assert.ok(html.includes("mvPaperModeRead()==='experiment'&&Number(signal.score)>=70"));
  assert.ok(html.includes('const strictConfirmed=!!(adaptiveConfirmed&&Number(adaptive.quality)>=68&&validation.qualifies)'));
  assert.ok(html.includes('candidate,strictCandidate,rawConfirmed:candidate,confirmed,adaptive:'));
});

test('swing and long-term scanner require daily Adaptive Intelligence confirmation', () => {
  assert.ok(html.includes('window.mvAnalyzeAdaptiveBars?.(bars,\'1d\',id)'));
  assert.ok(html.includes('adaptive.plan.side===result.side'));
  assert.ok(html.includes('validation.qualifies&&adaptiveConfirmed'));
});

test('paper auto-entry refuses candidates without matching adaptive approval', () => {
  assert.ok(html.includes('x?.adaptive?.confirmed===true&&x.adaptive.side===x.side'));
  assert.ok(html.includes('!adaptiveAllows||!signalAllows'));
  assert.ok(html.includes("mode==='experiment'?x?.candidate===true:x?.confirmed===true"));
});

test('swing scanner requires at least 100 daily bars for adaptive analysis', () => {
  assert.ok(html.includes("const minBars=horizon==='longterm'?205:100"));
});

test('expired daily and loss-streak lockouts clear their stale status while auto remains armed', () => {
  assert.ok(html.includes("if(s.auto&&String(s.autoPauseReason||'').startsWith('Nya entries blockerade resten av dagen'))s.autoPauseReason=''"));
  assert.ok(html.includes("if(s.auto&&String(s.autoPauseReason||'').startsWith('Nya entries blockerade i en 4-timmars'))s.autoPauseReason=''"));
});

test('adaptive analysis lists the actual candle warnings, not only their count', () => {
  assert.ok(html.includes('const warningDetails=(r.validation?.warnings||[]).map'));
  assert.ok(html.includes('mv-ai-warning-list'));
  assert.ok(html.includes('mv-adaptive-warning-details-v125'));
});

test('scanner and paper exit monitor are not explicitly paused by hidden-tab checks', () => {
  assert.ok(html.includes('setInterval(()=>runScanner(),5*60*1000)'));
  assert.ok(html.includes('setInterval(()=>mvPaperMonitorOpenPositions(),5000)'));
  assert.ok(html.includes('setInterval(()=>{if(!horizonBusy)runHorizonScans();},5*60*1000)'));
  assert.ok(html.includes('if(stockScannerBusy)return;const now=Date.now(),due=mvUsCashSessionOpen()?60*1000:15*60*1000'));
});

test('emergency kill switch blocks new entries but never disables protective exits', () => {
  assert.ok(html.includes('if(mvPaperExitMonitorBusy)return; // Kill switch blocks new entries, never protective exits.'));
  assert.ok(html.includes('if(!s.auto||window.mvKillSwitchActive)return'));
});

test('company analysis compares daytrade, swing and long-term for the selected symbol', () => {
  assert.ok(html.includes('mv-company-horizons-v126'));
  assert.ok(html.includes('daytrade(companyRow)'));
  assert.ok(html.includes("scanHorizonOne(companyRow,'swing')"));
  assert.ok(html.includes("scanHorizonOne(companyRow,'longterm')"));
  assert.ok(html.includes('Tradeförslag för'));
});

test('company daytrade requires closed 5m candles and sufficient out-of-sample history', () => {
  assert.ok(html.includes("range=3mo&interval=5m&includePrePost=true"));
  assert.ok(html.includes('bars.length<900'));
  assert.ok(html.includes('runMarketWalkForward(bars,false)'));
  assert.ok(html.includes('adaptive.plan.side===signal.side'));
});

test('company horizon comparison shows levels only for fully validated setups', () => {
  assert.ok(html.includes('data.confirmed&&data.entry>0&&data.stop>0&&data.target>0'));
  assert.ok(html.includes('Ingen godkänd trade just nu.'));
  assert.ok(html.includes('Bästa godkända alternativ:'));
});

test('company horizon analysis runs after the full analysis button without changing auto-trading', () => {
  assert.ok(html.includes("button?.addEventListener('click',()=>setTimeout(()=>run()"));
  assert.ok(html.includes("scanHorizonOne(companyRow,'longterm')"));
  assert.doesNotMatch(html.slice(html.indexOf('<script id="mv-company-horizons-v126">'),html.indexOf('</script>',html.indexOf('<script id="mv-company-horizons-v126">'))),/mvPaperOpen|mvPaperConsider|auto=true/);
});

test('manual all-horizon scan shares one three-entry cap across every scanner', () => {
  assert.match(html, /const scanCycle=window\.mvPaperScanCycle\|\|null/);
  assert.match(html, /Number\(scanCycle\?\.openedCount\|\|0\)>=3/);
  assert.match(html, /scanCycle\.openedCount=\(Number\(scanCycle\.openedCount\)\|\|0\)\+1/);
  assert.match(html, /openedHorizons:new Set\(\),opened:\[\],openedCount:0/);
});

test('auto-trading panel displays scan rejection diagnostics and counts blocked news checks', () => {
  assert.ok(html.includes('id="mvPaperDiagnostics"'));
  assert.ok(html.includes("rej.news||0"));
  assert.ok(html.includes("rejected.news=(Number(rejected.news)||0)+1"));
});

test('manual scan diagnostics aggregate candidates, approvals, rejection reasons and opened trades', () => {
  assert.match(html, /candidates:\(Number\(previousDiagnostics\.candidates\)\|\|0\)\+\(candidates\|\|\[\]\)\.length/);
  assert.match(html, /qualified:\(Number\(previousDiagnostics\.qualified\)\|\|0\)\+sorted\.length/);
  assert.match(html, /aggregateRejected\[key\]=\(Number\(previousRejected\[key\]\)\|\|0\)\+\(Number\(rejected\[key\]\)\|\|0\)/);
  assert.match(html, /opened:scanCycle\?scanCycle\.openedCount:newTodayCount/);
  assert.match(html, /cycle\.openedCount\+' öppnade totalt/);
  assert.match(html, /' kandidater totalt · '\+\(d\.qualified\|\|0\)\+' kvalificerade totalt/);
});

test('each horizon risk and position cap can be configured from the UI', () => {
  for (const id of ['mvAutoDayRisk','mvAutoSwingRisk','mvAutoLongRisk','mvAutoDayMax','mvAutoSwingMax','mvAutoLongMax']) {
    assert.ok(html.includes(id), 'missing risk control ' + id);
  }
  assert.match(html, /daytradeRiskPct:'mvAutoDayRisk'/);
  assert.match(html, /swingRiskPct:'mvAutoSwingRisk'/);
  assert.match(html, /longtermRiskPct:'mvAutoLongRisk'/);
  assert.match(html, /daytradeMaxOpen:'mvAutoDayMax'/);
  assert.match(html, /swingMaxOpen:'mvAutoSwingMax'/);
  assert.match(html, /longtermMaxOpen:'mvAutoLongMax'/);
});

test('demo auto-trading is locked to quality-only candidates', () => {
  assert.match(html, /function mvPaperModeRead\(\)\{return 'quality';\}/);
  assert.match(html, /function mvPaperModeSet\(mode\)\{try\{localStorage\.setItem\(MV_PAPER_MODE_KEY,'quality'\)/);
  assert.match(html, /KVALITETSLÄGE · ENDAST GODKÄNDA/);
  assert.match(html, /qualityAllows=v\.qualifies===true&&n>=30/);
  assert.match(html, /pf>=1\.2&&Number\.isFinite\(exp\)&&exp>=\.10/);
});;

test('quality-only demo requires strict strategy validation, adaptive confirmation and fresh levels', () => {
  assert.match(html, /adaptiveAllows&&signalAllows&&x\.liquidityVerified!==false/);
  assert.match(html, /age<=\(x\.horizon==='daytrade'\?600:3\*86400\)/);
  assert.match(html, /entry>0&&stop>0&&target>0&&Math\.abs\(entry-stop\)>0&&rr>=1\.4/);
  assert.match(html, /mode==='quality'&&lossStreak>=riskCfg\.lossStreak/);
});;

test('quality mode enforces strict validation thresholds and loss-streak pause', () => {
  assert.match(html, /mode==='quality'&&lossStreak>=riskCfg\\.lossStreak/);
  assert.match(html, /n>=30&&Number\\.isFinite\\(wr\\)&&wr>=52&&Number\\.isFinite\\(pf\\)&&pf>=1\\.2/);
  assert.match(html, /Number\\.isFinite\\(exp\\)&&exp>=\\.10&&Number\\.isFinite\\(dd\\)&&dd<=8/);
});;


test('experiment mode broadens candidate discovery without weakening quality mode', () => {
  assert.match(html, /experimentCandidate=mvPaperModeRead\(\)==='experiment'&&Number\(signal\.score\)>=70/);
  assert.match(html, /Number\(signal\.edge\)>=18/);
  assert.match(html, /Number\(signal\.adx\)>=16/);
  assert.match(html, /signal\.multiTimeframe\?\.m15\|\|signal\.multiTimeframe\?\.m60/);
  assert.match(html, /signal\.strategyTags\?\.includes\('pullback'\)\|\|signal\.strategyTags\?\.includes\('breakout'\)/);
  assert.match(html, /strictCandidate&&validation\.qualifies&&liquidityVerified&&strictConfirmed/);
});

test('entry diagnostics show completed scans and accumulate news rejections', () => {
  assert.match(html, /checkedAt:Date\.now\(\),candidates:/);
  assert.match(html, /news:\(Number\(previousEntryDiagnostics\.rejected\?\.news\)\|\|0\)\+\(Number\(rejected\.news\)\|\|0\)/);
});

test('quality-only demo uses the previously agreed conservative $10,000 risk limits', () => {
  assert.match(html, /const MV_PAPER_START=10000/);
  assert.match(html, /dailyLossPct:2,maxOpen:3,maxTradesPerDay:5,lossStreak:3,portfolioRiskPct:2,perTradeRiskPct:\.5,daytradeRiskPct:\.5,swingRiskPct:\.5,longtermRiskPct:\.35/);
});
