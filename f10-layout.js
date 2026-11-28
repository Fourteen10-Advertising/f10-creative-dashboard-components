/**
 * f10-layout.js — F10 Creative Dashboard markup generator
 * Load via: <script src="https://cdn.jsdelivr.net/gh/fourteen10-advertising/f10-creative-dashboard-components@v1.5.1/f10-layout.js"></script>
 *
 * Must be loaded AFTER f10-utils.js (it reads HR_SPEND/HR_CPA/... for the
 * Production benchmark copy). Renders the sidebar, controls bar, and all seven
 * tab panels into <div id="app"></div> so dashboards no longer hand-maintain the
 * markup. The Production thresholds shown to users are derived from the same
 * constants the SQL and charts use, so the copy can never drift from the data.
 *
 * Config read from globals (define before this script runs):
 *   CLIENT_NAME   — sidebar client label (required)
 *   REPORT_NAME   — sidebar sub-label (optional, default 'Creative Reporting')
 *   GROUP_FILTERS — group dropdowns are injected by f10-weekly.js at init
 *
 * Entrypoint — call before wireControls():
 *   renderLayout();
 */

/* Production threshold copy — built from the live HR_SPEND/HR_CPA/... globals so
 * it can be regenerated whenever a user tunes the thresholds in the UI. */
/* The three tier bands for one threshold set, optionally prefixed with a product
 * name. ROAS is higher-is-better (good grades clear the target); CPA is
 * lower-is-better and keeps the legacy wording. */
function _benchTiersHTML(th, prefix){
  const p = prefix ? prefix + ' ' : '';
  const cls = prefix ? ' bm-group' : '';
  if (targetMetric() === 'roas'){
    return `<span class="bm-item${cls}"><strong>${p}Home Run:</strong> Spend &ge; ${fmt$(th.HR_SPEND)} &amp; ROAS &ge; ${fmtRatio(th.HR_ROAS)}</span>` +
      `<span class="bm-item${cls}"><strong>${p}On Base:</strong> Spend &ge; ${fmt$(th.OB_SPEND)} &amp; ROAS &ge; ${fmtRatio(th.OB_ROAS)}</span>` +
      `<span class="bm-item${cls}"><strong>${p}Strike Out:</strong> Spend &ge; ${fmt$(th.SO_SPEND)} &amp; ROAS &lt; ${fmtRatio(th.SO_ROAS)}</span>`;
  }
  return `<span class="bm-item${cls}"><strong>${p}Home Run:</strong> Spend &ge; ${fmt$(th.HR_SPEND)} &amp; CPA &lt; ${fmt$(th.HR_CPA)}</span>` +
    `<span class="bm-item${cls}"><strong>${p}On Base:</strong> Spend &ge; ${fmt$(th.OB_SPEND)} &amp; CPA &lt; ${fmt$(th.OB_CPA)}</span>` +
    `<span class="bm-item${cls}"><strong>${p}Strike Out:</strong> Spend &ge; ${fmt$(th.SO_SPEND)} &amp; CPA &gt; ${fmt$(th.SO_CPA)}</span>`;
}

/* Threshold copy for the Ad Production tab, filter-aware:
 *   - Product on a configured group  -> that group's three tiers only.
 *   - Product = All with per-group thresholds -> base three tiers, then every
 *     group's full three tiers (all three, so nothing is half-shown).
 *   - No per-group thresholds -> the base three tiers, exactly as before. */
function prodBenchmarkHTML(){
  const hasGroups = (typeof thresholdGroups === 'function') && thresholdGroups();
  const active = hasGroups ? activeThresholdGroup() : null;
  if (active) return _benchTiersHTML(getGroupThresholds(active), active);
  const base = _benchTiersHTML(_baseThresholdObj(), '');
  if (!hasGroups) return base;
  const groups = Object.keys(hasGroups.groups)
    .map((name) => _benchTiersHTML(getGroupThresholds(name), name)).join('');
  return base + groups;
}
/* Scale & Cut tab (confidence-lines US-003, reworked in US-008). Every helper
 * below returns '' without CONFIDENCE_LINES, so the layout is unchanged. */
function confidenceVerdictHover(){
  const cfg = confidenceLinesConfig();
  if (!cfg) return '';
  return `Judged against your last ${cfg.baselineDays} days for this product and campaign type, using Meta-reported results, at ${Math.round(cfg.confidence * 100)}% confidence.`;
}
function scaleCutNavHTML(){
  return confidenceLinesEnabled() ? `
      <a href="#" class="nav-link" data-tab="scalecut">Scale &amp; Cut</a>` : '';
}
/* Conversion noun from a "Cost per X" label: "Cost per plan" -> "Plans". */
function confidenceConvNoun(label){
  const n = String(label || '').replace(/^cost per /i, '').trim() || 'conversion';
  return n.charAt(0).toUpperCase() + n.slice(1) + 's';
}
/* Movement Map lens select (Scale & Cut round 2). Empty without CONFIDENCE_LINES
 * so the weekly layout stays byte-identical for every other dashboard. */
function mapLensHTML(){
  if (!confidenceLinesConfig()) return '';
  return `
        <div class="cl-toggles"><label for="map-lens">Lens</label><select id="map-lens" class="f10-ctl"><option value="all" selected>All ads</option><option value="older">Older ads (launched over 90 days ago)</option></select></div>
        <div class="tc-note cl-lines-note" id="map-lens-note"></div>`;
}
/* Scale & Cut filter bar. Sits in the global controls bar between Product
 * (#ctrl-groups) and Search, and only shows on the Scale & Cut tab. Empty
 * without CONFIDENCE_LINES so every other dashboard is byte-identical. */
function scaleCutControlsHTML(){
  const cfg = confidenceLinesConfig();
  if (!cfg) return '';
  const e = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `
      <div id="sc-controls" class="ctrl-groups sc-controls" style="display:none;">
        <div class="ctrl"><label for="ctrl-segment">Campaign type</label><select id="ctrl-segment" class="f10-ctl"><option value="${GROUP_ALL}" selected>All campaign types</option></select></div>
        <div class="ctrl"><label for="sc-launch-preset">Launched</label><select id="sc-launch-preset" class="f10-ctl"><option value="30">Last 30 days</option><option value="60">Last 60 days</option><option value="90" selected>Last 90 days</option><option value="custom">Custom</option></select></div>
        <div class="ctrl sc-custom" id="sc-launch-custom" hidden><label for="sc-launch-from">From</label><input type="date" id="sc-launch-from" class="f10-ctl"></div>
        <div class="ctrl sc-custom" id="sc-launch-custom-to" hidden><label for="sc-launch-to">To</label><input type="date" id="sc-launch-to" class="f10-ctl"></div>
        <div class="ctrl"><label>Judge on</label><div class="seg" id="sc-judge" role="group" aria-label="Judge on"><button type="button" id="sc-judge-kill" data-judge="kill" class="active" aria-pressed="true">${e(confidenceConvNoun(cfg.killLabel))}</button><button type="button" id="sc-judge-scale" data-judge="scale" aria-pressed="false">${e(confidenceConvNoun(cfg.scaleLabel))}</button></div></div>
      </div>`;
}
function scaleCutPanelHTML(){
  const cfg = confidenceLinesConfig();
  if (!cfg) return '';
  const e = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const days = cfg.baselineDays;
  const chip = (cls, label, id) => `<span class="cl-chip"><span class="cl-swatch ${cls}"></span>${label} <strong id="${id}">0</strong></span>`;
  const qchip = (cls, label) => `<span class="cl-chip"><span class="cl-swatch ${cls}"></span>${label}</span>`;
  return `
    <!-- MONTHLY: SCALE & CUT (CONFIDENCE_LINES only) -->
    <div class="tab-panel" id="tab-scalecut">
      ${howToNote('scalecut')}
      <div class="sc-targets" id="sc-baseline-controls" data-days="${days}">
        <div class="sc-targets-line" id="sc-targets-line"><span class="tc-note">Loading baseline&hellip;</span></div>
        <div class="sc-targets-edit" id="sc-targets-edit" hidden>
          <div id="sc-baseline-body"></div>
          <button type="button" class="f10-ctl" id="cl-reset">Reset to baseline</button>
        </div>
        <div id="sc-baseline-unmatched"></div>
        <div class="tc-note">Launch date is the first day with spend. Launched picks which ads show; spend, results and verdicts stay counted from each ad's launch. Target edits last for this session only.</div>
      </div>
      <div class="two-col">
        <div class="chart-card" style="margin-bottom:0;"><h3>Kill and scale lines</h3>
          <div class="cl-sub" id="sc-lines-sub">Spend (log) against ${e(cfg.killLabel).toLowerCase()}</div>
          <div class="cl-legend" id="sc-lines-legend">${chip('cl-sw-scale', 'Scale', 'sc-count-scale')}${chip('cl-sw-testing', 'Testing', 'sc-count-testing')}${chip('cl-sw-cut', 'Cut', 'sc-count-cut')}<span class="cl-chip tc-note" id="sc-live-note">Filled = live, hollow = paused</span></div>
          <div class="tc-note cl-lines-note" id="sc-lines-note"></div>
          <div id="sc-lines-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="sc-lines-wrapper" style="display:none; height:340px;"><canvas id="sc-lines-chart"></canvas></div>
        </div>
        <div class="chart-card" style="margin-bottom:0;"><h3>Reach cost</h3>
          <div class="cl-sub">Bubble = reach, split at the medians</div>
          <div class="cl-legend">${qchip('cl-sw-eff', 'Efficient growth')}${qchip('cl-sw-reach', 'Reach play')}${qchip('cl-sw-prec', 'Precision')}${qchip('cl-sw-cut', 'Cut candidate')}</div>
          <div class="tc-note cl-reach-empty" id="sc-reach-empty">Reach data is not loaded yet.</div>
          <div id="sc-reach-loading" class="loading" style="display:none;"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="sc-reach-wrapper" style="display:none; height:340px;"><canvas id="sc-reach-chart"></canvas></div>
          <div class="tc-note cl-lines-note cl-reach-note" id="sc-reach-note"></div>
          <div class="tc-note cl-lines-note cl-reach-missing" id="sc-reach-missing"></div>
        </div>
      </div>
      <div class="sc-play" id="sc-play-controls">
        <button type="button" class="f10-ctl" id="sc-play">Play</button>
        <input type="range" id="sc-play-date" min="0" max="0" value="0" step="1" aria-label="Playback date">
        <span id="sc-play-label"></span>
        <label for="sc-play-speed">Speed</label><select class="f10-ctl" id="sc-play-speed"><option value="1" selected>1x</option><option value="2">2x</option><option value="4">4x</option></select>
        <label><input type="checkbox" id="sc-trails"> Trails</label>
      </div>
      <div class="tc-note cl-lines-note" id="sc-play-cap"></div>
      <div class="sc-look" id="sc-look">Needs a look:
        <button type="button" class="f10-ctl sc-look-btn" id="sc-look-paused-testing" data-look="pausedTesting" aria-pressed="false"><strong id="sc-count-paused-testing">0</strong> paused while Testing</button>
        <button type="button" class="f10-ctl sc-look-btn" id="sc-look-live-cut" data-look="liveCut" aria-pressed="false"><strong id="sc-count-live-cut">0</strong> live in Cut</button>
      </div>
      <div class="table-card" style="margin-top:20px;"><h3>Ads by verdict</h3>
        <div class="table-scroll">
          <div id="sc-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="sc-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th>Campaign type</th><th>Lifetime spend</th><th id="sc-th-conv">${e(confidenceConvNoun(cfg.killLabel))}</th><th id="sc-th-cpa">${e(cfg.killLabel)}</th><th title="Latest Meta delivery status in the data. It can lag Meta by up to a day.">Status</th><th${defAttr(confidenceVerdictHover())}>Verdict</th></tr></thead>
            <tbody id="sc-table-body"></tbody>
          </table>
        </div>
      </div>
      <div class="table-card" id="sc-flow" style="margin-top:20px;"><h3>New ad flow</h3>
        <div class="cl-sub">One row per launch week. Verdicts are as of today; days and spend to first verdict use each ad's own history.</div>
        <div class="table-scroll">
          <table id="sc-flow-table">
            <thead><tr><th>Launch week</th><th>Ads launched</th><th>Now Scale</th><th>Now Testing</th><th>Now Cut</th><th>% with a verdict</th><th>Spend on ads now Cut</th><th>Median days to first verdict</th><th>Median spend to first verdict</th></tr></thead>
            <tbody id="sc-flow-body"><tr><td colspan="9" class="tc-note">Loading&hellip;</td></tr></tbody>
          </table>
        </div>
      </div>
    </div>
`;
}

function prodThresholdLegendHTML(){
  const th = getProductionThresholds();
  if (targetMetric() === 'roas'){
    return `<span class="tl-item"><span class="tl-line dashed" style="color:#727272;"></span> ROAS Target (${fmtRatio(th.HR_ROAS)})</span><span class="tl-item"><span class="tl-line dashed" style="color:#4a90e2;"></span> Ad Hit (${fmt$(th.HR_SPEND)})</span>`;
  }
  return `<span class="tl-item"><span class="tl-line dashed" style="color:#727272;"></span> CPA Limit (${fmt$(th.HR_CPA)})</span><span class="tl-item"><span class="tl-line dashed" style="color:#4a90e2;"></span> Ad Hit (${fmt$(th.HR_SPEND)})</span>`;
}
/* Live threshold-tuning inputs for the Ad Production tab, metric-aware. The three
 * spend floors are shared across metrics; the efficiency band flips with the
 * active target metric — CPA is a ceiling ("max CPA", th-*-cpa) while ROAS is a
 * floor ("min ROAS", th-*-roas), except Strike Out which inverts ("min CPA" vs
 * "max ROAS"). The id set here must match productionInputMap() in f10-monthly.js
 * so Apply/Reset read the right inputs and re-run the production load. */
function prodThresholdFieldsHTML(){
  const spend = `<div class="tc-field"><label for="th-hr-spend">Home Run — min spend ($)</label><input type="number" id="th-hr-spend" min="0" step="100" /></div>` +
    `<div class="tc-field"><label for="th-ob-spend">On Base — min spend ($)</label><input type="number" id="th-ob-spend" min="0" step="100" /></div>` +
    `<div class="tc-field"><label for="th-so-spend">Strike Out — min spend ($)</label><input type="number" id="th-so-spend" min="0" step="100" /></div>`;
  if (targetMetric() === 'roas'){
    return spend +
      `<div class="tc-field"><label for="th-hr-roas">Home Run — min ROAS (x)</label><input type="number" id="th-hr-roas" min="0" step="0.1" /></div>` +
      `<div class="tc-field"><label for="th-ob-roas">On Base — min ROAS (x)</label><input type="number" id="th-ob-roas" min="0" step="0.1" /></div>` +
      `<div class="tc-field"><label for="th-so-roas">Strike Out — max ROAS (x)</label><input type="number" id="th-so-roas" min="0" step="0.1" /></div>`;
  }
  return spend +
    `<div class="tc-field"><label for="th-hr-cpa">Home Run — max CPA ($)</label><input type="number" id="th-hr-cpa" min="0" step="1" /></div>` +
    `<div class="tc-field"><label for="th-ob-cpa">On Base — max CPA ($)</label><input type="number" id="th-ob-cpa" min="0" step="1" /></div>` +
    `<div class="tc-field"><label for="th-so-cpa">Strike Out — min CPA ($)</label><input type="number" id="th-so-cpa" min="0" step="1" /></div>`;
}
/* Refresh every piece of threshold-derived copy in the Ad Production tab from the
 * current threshold values. Safe to call before the tab exists (guards on null). */
function refreshProductionThresholdCopy(){
  const bench = document.getElementById('prod-benchmark');
  if (bench) bench.innerHTML = prodBenchmarkHTML();
  const legend = document.getElementById('prod-threshold-legend');
  if (legend) legend.innerHTML = prodThresholdLegendHTML();
  const hit = document.getElementById('prod-hit-spend');
  if (hit) hit.textContent = fmt$(getProductionThresholds().HR_SPEND);
}

/* Efficiency-metric <option> set, metric-aware and shared by the Meta and TikTok
 * controls bars so the two dropdowns never drift. In ROAS mode ROAS leads and is
 * selected by default; CPA/CPC/CPM/CTR remain available. In CPA mode the option
 * set is exactly the legacy list, so existing dashboards are byte-for-byte
 * unchanged. */
function efficiencyMetricOptionsHTML(){
  return targetMetric() === 'roas'
    ? `<option value="ROAS" selected>ROAS (revenue / spend)</option><option value="CPA">CPA (cost / conversion)</option><option value="CPC">CPC (cost / click)</option><option value="CPM">CPM (cost / 1k impr)</option><option value="CTR">CTR (clicks / impr)</option>`
    : `<option value="CPA" selected>CPA (cost / conversion)</option><option value="CPC">CPC (cost / click)</option><option value="CPM">CPM (cost / 1k impr)</option><option value="CTR">CTR (clicks / impr)</option>`;
}
/* Noise-floor "× target CPA" mode labels. That mode is a minimum-spend gate
 * expressed as a multiple of a reference cost — a CPA-specific concept — so in
 * ROAS mode (no target CPA) the button + input relabel to a plain spend target.
 * The control KEYS (data-floor, ids) never change, so f10-weekly.js reads them
 * unchanged; only the display copy flips. CPA mode returns the byte-for-byte
 * legacy strings. */
function noiseFloorMultLabels(){
  return targetMetric() === 'roas'
    ? { btn: '&times; spend target', label: 'Spend target / Mult', title: 'Spend target ($)' }
    : { btn: '&times; target CPA',   label: 'Target CPA / Mult',   title: 'Target CPA ($)' };
}
/* TikTok Ad Production benchmark copy — same polarity rules as the Meta
 * prodBenchmarkHTML() but built from the TikTok thresholds (ttTh) rather than the
 * global HR_SPEND/... The CPA branch is byte-identical to the legacy inline copy,
 * so CPA dashboards are unchanged; ROAS mode flips to the "floor to clear /
 * ceiling to fall under" wording. */
function ttProdBenchmarkHTML(ttTh){
  /* Custom TikTok metric (TIKTOK.METRIC): lower-is-better ceilings HR/OB/SO_METRIC. */
  if (ttTargetMetricKey()){
    const m = ttMetricDef(), f = (v) => fmtMetric(v, m);
    return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(ttTh.HR_SPEND)} &amp; ${m.label} &lt; ${f(ttTh.HR_METRIC)}</span>` +
      `<span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(ttTh.OB_SPEND)} &amp; ${m.label} &lt; ${f(ttTh.OB_METRIC)}</span>` +
      `<span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(ttTh.SO_SPEND)} &amp; ${m.label} &gt; ${f(ttTh.SO_METRIC)}</span>`;
  }
  if (targetMetric() === 'roas'){
    return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(ttTh.HR_SPEND)} &amp; ROAS &ge; ${fmtRatio(ttTh.HR_ROAS)}</span>` +
      `<span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(ttTh.OB_SPEND)} &amp; ROAS &ge; ${fmtRatio(ttTh.OB_ROAS)}</span>` +
      `<span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(ttTh.SO_SPEND)} &amp; ROAS &lt; ${fmtRatio(ttTh.SO_ROAS)}</span>`;
  }
  return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(ttTh.HR_SPEND)} &amp; CPA &lt; ${fmt$(ttTh.HR_CPA)}</span><span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(ttTh.OB_SPEND)} &amp; CPA &lt; ${fmt$(ttTh.OB_CPA)}</span><span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(ttTh.SO_SPEND)} &amp; CPA &gt; ${fmt$(ttTh.SO_CPA)}</span>`;
}

/* TikTok section markup (controls bar + four panels), rendered only when a
 * TIKTOK config object is present. Mirrors the Meta panels with tt- ids and the
 * TikTok metric columns (Hook 2s / Hold 6s). f10-tiktok.js drives these. */
/* TikTok efficiency dropdown. With a custom TIKTOK.METRIC it leads (selected) and
 * the legacy options follow unselected; otherwise it is the shared list unchanged. */
function ttEfficiencyMetricOptionsHTML(){
  const k = ttTargetMetricKey();
  if (!k) return efficiencyMetricOptionsHTML();
  return `<option value="${k}" selected>${METRICS[k].label}</option>` +
    efficiencyMetricOptionsHTML().replace(' selected>', '>');
}
function ttControlsMarkup(){
  return `<div class="controls-bar" id="tt-controls-bar" style="display:none;">
      <div class="ctrl-groups">
        <div class="ctrl"><label>Search ad</label><input type="search" id="tt-ctrl-adsearch" class="ctrl-search" placeholder="Ad or campaign name&hellip;" autocomplete="off" /></div>
      </div>
      <div class="weekly-controls" id="tt-weekly-controls" style="display:flex;">
        <div class="ctrl"><label>Window length</label>
          <select id="tt-ctrl-length"><option value="7" selected>7 days</option><option value="14">14 days</option><option value="28">28 days</option></select>
        </div>
        <div class="ctrl"><label>Current window ends</label><input type="date" id="tt-ctrl-enddate" /></div>
        <div class="ctrl"><label>Efficiency metric</label>
          <select id="tt-ctrl-metric">${ttEfficiencyMetricOptionsHTML()}</select>
        </div>
        <div class="ctrl"><label>Min spend ($)</label><input type="number" id="tt-ctrl-minspend" value="1" min="0" step="50" /></div>
      </div>
    </div>`;
}
function ttPanelsMarkup(ttTh){
  return `
    <!-- TIKTOK: WEEKLY SUMMARY -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-summary">
      <div class="insight-box"><strong>TikTok Weekly Summary:</strong> spend, conversions and blended efficiency this window vs the previous equal-length window, plus the account-level <strong>2s hook</strong> and <strong>6s hold</strong> rates &mdash; the early-attention signal TikTok exposes and Meta cannot.</div>
      <div class="window-note" id="tt-summary-window-note"></div>
      <div id="tt-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="tt-summary-body" style="display:none;">
        ${targetMetric() === 'roas' ? '<div id="tt-summary-revenue-guard"></div>\n        ' : ''}<div class="scorecard-grid" id="tt-summary-scorecards"></div>
        <div class="chart-card">
          <h3>Blended Metric Decomposition &mdash; Prior &rarr; Current</h3>
          <div class="legend-row"><span class="li"><span class="dot" style="background:var(--good)"></span> Improves the metric</span><span class="li"><span class="dot" style="background:var(--bad)"></span> Worsens the metric</span></div>
          <div class="chart-wrapper" style="height:360px;"><canvas id="tt-decomp-chart"></canvas></div>
          <div class="window-note" id="tt-decomp-note" style="margin-top:12px;"></div>
        </div>
      </div>
    </div>

    <!-- TIKTOK: MOVEMENT BOARD -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-board">
      <div class="insight-box"><strong>TikTok Movement Board:</strong> every ad that cleared the spend floor in either window, current vs previous, tagged by what it did. <strong>Hook (2s)</strong> and <strong>Hold (6s)</strong> show early attention. Sorted by current spend.</div>
      <div class="window-note" id="tt-board-window-note"></div>
      <div class="legend-row" id="tt-board-legend"></div>
      <div class="table-card">
        <h3 id="tt-board-title">Ad Movement</h3>
        <div class="table-scroll">
          <div id="tt-board-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-board-table" style="display:none;">
            <thead><tr><th>Ad</th><th>State</th><th class="num">Spend</th><th class="num">&Delta; Spend</th><th class="num" id="tt-board-m-head">Metric</th><th class="num">&Delta; Metric</th><th class="num">Conv.</th><th class="num">Impr.</th><th class="num">Hook %</th><th class="num">Hold %</th><th>Preview</th></tr></thead>
            <tbody id="tt-board-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TIKTOK: MOVEMENT MAP -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-map">
      <div class="insight-box"><strong>TikTok Movement Map:</strong> each qualifying ad plotted by current spend (x, how much it carries) against how its efficiency changed versus the prior window (y, up = better). Bubble size = current spend. Heroes sit top-right, drags bottom-right. Same window and floor as the Movement Board &mdash; one fetch feeds both.</div>
      <div class="window-note" id="tt-map-window-note"></div>
      <div class="chart-card"><h3>Spend vs Efficiency Change</h3>
        <div id="tt-map-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-map-wrapper" style="display:none; height:440px;"><canvas id="tt-map-chart"></canvas></div>
      </div>
    </div>

    <!-- TIKTOK: AD POWER LAW -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-powerlaw">
      <div class="insight-box"><strong>TikTok Ad Power Law:</strong> a small number of ads drive the majority of spend. This view ranks every ad by its share of total TikTok spend in the last 90 days, with a rolling cumulative line to visualise concentration. A steep drop-off early in the chart confirms the power law effect &mdash; your top ads are pulling most of the weight.</div>
      <div class="chart-card"><h3>Spend Concentration &mdash; % of Total &amp; Cumulative</h3>
        <div id="tt-powerlaw-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-powerlaw-chart-wrapper" style="display:none; min-height:320px;"><canvas id="tt-powerlaw-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Spend Ranking &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="tt-powerlaw-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-powerlaw-table" style="display:none;">
            <thead><tr><th>#</th><th>Campaign</th><th>Ad Group</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend</th><th>Spend %</th><th>Rolling %</th><th>${ttMetricDef().label}</th></tr></thead>
            <tbody id="tt-powerlaw-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TIKTOK: AD PRODUCTION -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-production">
      <div class="insight-box"><strong>TikTok Ad Production:</strong> how many ads were launched and the share that become hits (lifetime spend &ge; the Home Run threshold ${ttTargetMetricKey() ? 'at an efficient ' + ttMetricDef().label.toLowerCase() : targetMetric() === 'roas' ? 'at a strong ROAS' : 'at an efficient CPA'}). Aim for a 10&ndash;15% hit rate.<br/><br/><strong>Thresholds:</strong>
        <div class="benchmark">${ttProdBenchmarkHTML(ttTh)}</div>
      </div>
      ${targetMetric() === 'roas' ? '<div id="tt-production-revenue-guard"></div>\n      ' : ''}<div id="tt-production-scorecards-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="tt-production-scorecards" style="display:none;">
        <div class="scorecard-grid">
          <div class="scorecard"><div class="scorecard-label">Ads Produced</div><div class="scorecard-value" id="tt-sc-ads-produced">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Runs</div><div class="scorecard-value" id="tt-sc-home-runs">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Run Rate</div><div class="scorecard-value" id="tt-sc-hr-rate">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base</div><div class="scorecard-value" id="tt-sc-on-base">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base Rate</div><div class="scorecard-value" id="tt-sc-ob-rate">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Outs</div><div class="scorecard-value" id="tt-sc-strike-outs">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Out Rate</div><div class="scorecard-value" id="tt-sc-so-rate">&ndash;</div></div>
        </div>
      </div>
      <div class="two-col">
        <div class="chart-card" style="margin-bottom:0;"><h3>Lifetime Spend vs ${ttMetricDef().label} &mdash; All Ads</h3>
          <div id="tt-scatter-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="tt-scatter-wrapper" style="display:none; height:320px;"><canvas id="tt-scatter-chart"></canvas></div>
        </div>
        <div class="chart-card" style="margin-bottom:0;"><h3>Ads Launched &amp; Hit Rates by Month</h3>
          <div id="tt-production-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="tt-production-chart-wrapper" style="display:none; height:320px;"><canvas id="tt-production-chart"></canvas></div>
        </div>
      </div>
      <div class="table-card"><h3>Ad-Level Classification</h3>
        <div class="table-scroll">
          <div id="tt-scatter-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-scatter-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th>Ad Group</th><th>Launch Date</th><th>Lifetime Spend</th><th>Lifetime ${ttMetricDef().label}</th><th>Conversions</th><th class="num">Hook %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th>Preview</th><th>Classification</th><th>Creative Score</th></tr></thead>
            <tbody id="tt-scatter-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TIKTOK: AD DECAY -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-decay">
      <div class="insight-box"><strong>Why it's important:</strong> This chart tracks how long it takes for ads launched in a specific month (cohorts) to churn. It helps in projecting future ad needs by understanding the churn rate of existing creatives.<br/><br/><strong>How to interpret it:</strong> Look at each month's cohort to see the decline in spend over time. This helps in forecasting the volume of new ads required to maintain or scale the total spend level.</div>
      <div class="table-card" style="margin-bottom:20px;"><h3>Cohort Summary</h3>
        <div class="table-scroll">
          <div id="tt-decay-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-decay-summary-table" style="display:none;">
            <thead><tr><th>Launch Month</th><th>Ads Launched</th><th>Avg Days Running</th><th>Spend</th><th>${ttMetricDef().label}</th></tr></thead>
            <tbody id="tt-decay-summary-body"></tbody>
          </table>
        </div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort &mdash; Absolute ($)</h3>
        <div id="tt-decay-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-decay-chart-wrapper" style="display:none;"><canvas id="tt-decay-chart"></canvas></div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort &mdash; % Share</h3>
        <div id="tt-decay-pct-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-decay-pct-wrapper" style="display:none;"><canvas id="tt-decay-pct-chart"></canvas></div>
      </div>
    </div>

    <!-- TIKTOK: AD AGE -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-age">
      <div class="insight-box"><strong>Why it's important:</strong> This chart shows the age distribution of creatives contributing to daily TikTok spend. It highlights how much of the performance is driven by new ads versus long-standing winners.<br/><br/><strong>How to interpret it:</strong> A high reliance on older ads (&gt;90 days) indicates a need for more frequent and effective testing &mdash; especially on TikTok, where creative fatigue is fast. Conversely, a healthy mix shows the testing process is successfully identifying new winners.<br/><br/><strong>Healthy Mix:</strong>
        <div class="benchmark"><span class="bm-item"><strong>0&ndash;14 Days:</strong> 10&ndash;20%</span><span class="bm-item"><strong>15&ndash;90 Days:</strong> 20&ndash;40%</span><span class="bm-item"><strong>90+ Days:</strong> 40&ndash;50%</span></div>
      </div>
      <div class="chart-card"><h3>Daily Spend by Creative Age (%)</h3>
        <div id="tt-age-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-age-chart-wrapper" style="display:none;"><canvas id="tt-age-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Library &mdash; Sorted by Spend</h3>
        <div class="table-scroll">
          <div id="tt-age-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-age-table" style="display:none;">
            <thead><tr><th>Campaign</th><th>Ad Group</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend &darr;</th><th>${ttMetricDef().label}</th><th>Conversions</th></tr></thead>
            <tbody id="tt-age-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- TIKTOK: CREATIVE EFFECTIVENESS -->
    <div class="tab-panel tt-tab-panel" id="panel-tt-creative">
      <div class="insight-box"><strong>TikTok Creative Effectiveness:</strong> attention beyond ${ttMetricDef().label}. <strong>Hook rate</strong> is the share of impressions watched to 2 seconds (did the ad stop the scroll?); <strong>Hold rate</strong> reached 6 seconds; <strong>completion</strong> watched to the end; the <strong>retention curve</strong> (25 &rarr; 100%) shows where viewers drop off. Rates cover the last 90 days.</div>
      <div class="scorecard-grid" style="margin-bottom:16px;">
        <div class="scorecard highlight"><div class="scorecard-label">Avg Hook Rate (2s)</div><div class="scorecard-value" id="tt-creative-hook">&ndash;</div></div>
        <div class="scorecard"><div class="scorecard-label">Avg Hold Rate (6s)</div><div class="scorecard-value" id="tt-creative-hold">&ndash;</div></div>
      </div>
      <div class="chart-card"><h3>Average Video Retention Curve &mdash; % of Impressions Reaching Each Quartile</h3>
        <div id="tt-creative-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="tt-creative-chart-wrapper" style="display:none; height:320px;"><canvas id="tt-creative-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Effectiveness by Ad &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="tt-creative-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="tt-creative-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th class="num">Spend</th><th class="num">Impr.</th><th class="num">Hook %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th class="num">25%</th><th class="num">50%</th><th class="num">75%</th><th class="num">100%</th><th class="num">CTR</th><th>Preview</th><th>Creative Score</th></tr></thead>
            <tbody id="tt-creative-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>
`;
}

/* Reddit Ad Production benchmark copy, same polarity rules as the Meta
 * prodBenchmarkHTML() but built from the Reddit thresholds (rdTh) rather than the
 * global HR_SPEND/... CPA is the default; ROAS mode flips to the "floor to clear /
 * ceiling to fall under" wording. */
function rdProdBenchmarkHTML(rdTh){
  if (targetMetric() === 'roas'){
    return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(rdTh.HR_SPEND)} &amp; ROAS &ge; ${fmtRatio(rdTh.HR_ROAS)}</span>` +
      `<span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(rdTh.OB_SPEND)} &amp; ROAS &ge; ${fmtRatio(rdTh.OB_ROAS)}</span>` +
      `<span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(rdTh.SO_SPEND)} &amp; ROAS &lt; ${fmtRatio(rdTh.SO_ROAS)}</span>`;
  }
  return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(rdTh.HR_SPEND)} &amp; CPA &lt; ${fmt$(rdTh.HR_CPA)}</span><span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(rdTh.OB_SPEND)} &amp; CPA &lt; ${fmt$(rdTh.OB_CPA)}</span><span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(rdTh.SO_SPEND)} &amp; CPA &gt; ${fmt$(rdTh.SO_CPA)}</span>`;
}

/* Reddit section markup (controls bar + four panels), rendered only when a
 * REDDIT config object is present. Mirrors the Meta panels with rd- ids and the
 * Reddit metric columns (Hook 3s / Hold 5s). f10-reddit.js drives these. */
/* Reddit efficiency dropdown: the shared list unchanged (CPA, or ROAS first in ROAS mode). */
function rdEfficiencyMetricOptionsHTML(){
  return efficiencyMetricOptionsHTML();
}
function rdControlsMarkup(){
  return `<div class="controls-bar" id="rd-controls-bar" style="display:none;">
      <div class="ctrl-groups">
        <div class="ctrl"><label>Search ad</label><input type="search" id="rd-ctrl-adsearch" class="ctrl-search" placeholder="Ad or campaign name&hellip;" autocomplete="off" /></div>
      </div>
      <div class="weekly-controls" id="rd-weekly-controls" style="display:flex;">
        <div class="ctrl"><label>Window length</label>
          <select id="rd-ctrl-length"><option value="7" selected>7 days</option><option value="14">14 days</option><option value="28">28 days</option></select>
        </div>
        <div class="ctrl"><label>Current window ends</label><input type="date" id="rd-ctrl-enddate" /></div>
        <div class="ctrl"><label>Efficiency metric</label>
          <select id="rd-ctrl-metric">${rdEfficiencyMetricOptionsHTML()}</select>
        </div>
        <div class="ctrl"><label>Min spend ($)</label><input type="number" id="rd-ctrl-minspend" value="1" min="0" step="50" /></div>
      </div>
    </div>`;
}
function rdPanelsMarkup(rdTh){
  return `
    <!-- REDDIT: WEEKLY SUMMARY -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-summary">
      <div class="insight-box"><strong>Reddit Weekly Summary:</strong> spend, conversions and blended efficiency this window vs the previous equal-length window, plus the account-level <strong>3s hook</strong> and <strong>5s hold</strong> rates, the early-attention signal for video.</div>
      <div class="window-note" id="rd-summary-window-note"></div>
      <div id="rd-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="rd-summary-body" style="display:none;">
        ${targetMetric() === 'roas' ? '<div id="rd-summary-revenue-guard"></div>\n        ' : ''}<div class="scorecard-grid" id="rd-summary-scorecards"></div>
        <div class="chart-card">
          <h3>Blended Metric Decomposition - Prior &rarr; Current</h3>
          <div class="legend-row"><span class="li"><span class="dot" style="background:var(--good)"></span> Improves the metric</span><span class="li"><span class="dot" style="background:var(--bad)"></span> Worsens the metric</span></div>
          <div class="chart-wrapper" style="height:360px;"><canvas id="rd-decomp-chart"></canvas></div>
          <div class="window-note" id="rd-decomp-note" style="margin-top:12px;"></div>
        </div>
      </div>
    </div>

    <!-- REDDIT: MOVEMENT BOARD -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-board">
      <div class="insight-box"><strong>Reddit Movement Board:</strong> every ad that cleared the spend floor in either window, current vs previous, tagged by what it did. <strong>Hook (3s)</strong> and <strong>Hold (5s)</strong> show early attention. Sorted by current spend.</div>
      <div class="window-note" id="rd-board-window-note"></div>
      <div class="legend-row" id="rd-board-legend"></div>
      <div class="table-card">
        <h3 id="rd-board-title">Ad Movement</h3>
        <div class="table-scroll">
          <div id="rd-board-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-board-table" style="display:none;">
            <thead><tr><th>Ad</th><th>State</th><th class="num">Spend</th><th class="num">&Delta; Spend</th><th class="num" id="rd-board-m-head">Metric</th><th class="num">&Delta; Metric</th><th class="num">Conv.</th><th class="num">Impr.</th><th class="num">Hook %</th><th class="num">Hold %</th><th>Preview</th></tr></thead>
            <tbody id="rd-board-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- REDDIT: MOVEMENT MAP -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-map">
      <div class="insight-box"><strong>Reddit Movement Map:</strong> each qualifying ad plotted by current spend (x, how much it carries) against how its efficiency changed versus the prior window (y, up = better). Bubble size = current spend. Heroes sit top-right, drags bottom-right. Same window and floor as the Movement Board - one fetch feeds both.</div>
      <div class="window-note" id="rd-map-window-note"></div>
      <div class="chart-card"><h3>Spend vs Efficiency Change</h3>
        <div id="rd-map-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-map-wrapper" style="display:none; height:440px;"><canvas id="rd-map-chart"></canvas></div>
      </div>
    </div>

    <!-- REDDIT: AD POWER LAW -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-powerlaw">
      <div class="insight-box"><strong>Reddit Ad Power Law:</strong> a small number of ads drive the majority of spend. This view ranks every ad by its share of total Reddit spend in the last 90 days, with a rolling cumulative line to visualise concentration. A steep drop-off early in the chart confirms the power law effect - your top ads are pulling most of the weight.</div>
      <div class="chart-card"><h3>Spend Concentration - % of Total &amp; Cumulative</h3>
        <div id="rd-powerlaw-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-powerlaw-chart-wrapper" style="display:none; min-height:320px;"><canvas id="rd-powerlaw-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Spend Ranking - Last 90 Days</h3>
        <div class="table-scroll">
          <div id="rd-powerlaw-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-powerlaw-table" style="display:none;">
            <thead><tr><th>#</th><th>Campaign</th><th>Ad Group</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend</th><th>Spend %</th><th>Rolling %</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="rd-powerlaw-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- REDDIT: AD PRODUCTION -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-production">
      <div class="insight-box"><strong>Reddit Ad Production:</strong> how many ads were launched and the share that become hits (lifetime spend &ge; the Home Run threshold ${targetMetric() === 'roas' ? 'at a strong ROAS' : 'at an efficient CPA'}). Aim for a 10-15% hit rate.<br/><br/><strong>Thresholds:</strong>
        <div class="benchmark">${rdProdBenchmarkHTML(rdTh)}</div>
      </div>
      ${targetMetric() === 'roas' ? '<div id="rd-production-revenue-guard"></div>\n      ' : ''}<div id="rd-production-scorecards-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="rd-production-scorecards" style="display:none;">
        <div class="scorecard-grid">
          <div class="scorecard"><div class="scorecard-label">Ads Produced</div><div class="scorecard-value" id="rd-sc-ads-produced">-</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Runs</div><div class="scorecard-value" id="rd-sc-home-runs">-</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Run Rate</div><div class="scorecard-value" id="rd-sc-hr-rate">-</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base</div><div class="scorecard-value" id="rd-sc-on-base">-</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base Rate</div><div class="scorecard-value" id="rd-sc-ob-rate">-</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Outs</div><div class="scorecard-value" id="rd-sc-strike-outs">-</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Out Rate</div><div class="scorecard-value" id="rd-sc-so-rate">-</div></div>
        </div>
      </div>
      <div class="two-col">
        <div class="chart-card" style="margin-bottom:0;"><h3>Lifetime Spend vs ${targetMetricDef().label} - All Ads</h3>
          <div id="rd-scatter-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="rd-scatter-wrapper" style="display:none; height:320px;"><canvas id="rd-scatter-chart"></canvas></div>
        </div>
        <div class="chart-card" style="margin-bottom:0;"><h3>Ads Launched &amp; Hit Rates by Month</h3>
          <div id="rd-production-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="rd-production-chart-wrapper" style="display:none; height:320px;"><canvas id="rd-production-chart"></canvas></div>
        </div>
      </div>
      <div class="table-card"><h3>Ad-Level Classification</h3>
        <div class="table-scroll">
          <div id="rd-scatter-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-scatter-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th>Ad Group</th><th>Launch Date</th><th>Lifetime Spend</th><th>Lifetime ${targetMetricDef().label}</th><th>Conversions</th><th class="num">Hook %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th>Preview</th><th>Classification</th><th>Creative Score</th></tr></thead>
            <tbody id="rd-scatter-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- REDDIT: AD DECAY -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-decay">
      <div class="insight-box"><strong>Why it's important:</strong> This chart tracks how long it takes for ads launched in a specific month (cohorts) to churn. It helps in projecting future ad needs by understanding the churn rate of existing creatives.<br/><br/><strong>How to interpret it:</strong> Look at each month's cohort to see the decline in spend over time. This helps in forecasting the volume of new ads required to maintain or scale the total spend level.</div>
      <div class="table-card" style="margin-bottom:20px;"><h3>Cohort Summary</h3>
        <div class="table-scroll">
          <div id="rd-decay-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-decay-summary-table" style="display:none;">
            <thead><tr><th>Launch Month</th><th>Ads Launched</th><th>Avg Days Running</th><th>Spend</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="rd-decay-summary-body"></tbody>
          </table>
        </div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort - Absolute ($)</h3>
        <div id="rd-decay-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-decay-chart-wrapper" style="display:none;"><canvas id="rd-decay-chart"></canvas></div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort - % Share</h3>
        <div id="rd-decay-pct-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-decay-pct-wrapper" style="display:none;"><canvas id="rd-decay-pct-chart"></canvas></div>
      </div>
    </div>

    <!-- REDDIT: AD AGE -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-age">
      <div class="insight-box"><strong>Why it's important:</strong> This chart shows the age distribution of creatives contributing to daily Reddit spend. It highlights how much of the performance is driven by new ads versus long-standing winners.<br/><br/><strong>How to interpret it:</strong> A high reliance on older ads (&gt;90 days) indicates a need for more frequent and effective testing. Conversely, a healthy mix shows the testing process is successfully identifying new winners.<br/><br/><strong>Healthy Mix:</strong>
        <div class="benchmark"><span class="bm-item"><strong>0-14 Days:</strong> 10-20%</span><span class="bm-item"><strong>15-90 Days:</strong> 20-40%</span><span class="bm-item"><strong>90+ Days:</strong> 40-50%</span></div>
      </div>
      <div class="chart-card"><h3>Daily Spend by Creative Age (%)</h3>
        <div id="rd-age-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-age-chart-wrapper" style="display:none;"><canvas id="rd-age-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Library - Sorted by Spend</h3>
        <div class="table-scroll">
          <div id="rd-age-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-age-table" style="display:none;">
            <thead><tr><th>Campaign</th><th>Ad Group</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend &darr;</th><th>${targetMetricDef().label}</th><th>Conversions</th></tr></thead>
            <tbody id="rd-age-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- REDDIT: CREATIVE EFFECTIVENESS -->
    <div class="tab-panel rd-tab-panel" id="panel-rd-creative">
      <div class="insight-box"><strong>Reddit Creative Effectiveness:</strong> attention beyond ${targetMetricDef().label}. <strong>Hook rate</strong> is the share of impressions watched to 3 seconds (did the ad stop the scroll?); <strong>Hold rate</strong> reached 5 seconds; <strong>completion</strong> watched to the end; the <strong>retention curve</strong> (25 &rarr; 100%) shows where viewers drop off. Rates cover the last 90 days.</div>
      <div class="scorecard-grid" style="margin-bottom:16px;">
        <div class="scorecard highlight"><div class="scorecard-label">Avg Hook Rate (3s)</div><div class="scorecard-value" id="rd-creative-hook">-</div></div>
        <div class="scorecard"><div class="scorecard-label">Avg Hold Rate (5s)</div><div class="scorecard-value" id="rd-creative-hold">-</div></div>
      </div>
      <div class="chart-card"><h3>Average Video Retention Curve - % of Impressions Reaching Each Quartile</h3>
        <div id="rd-creative-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="rd-creative-chart-wrapper" style="display:none; height:320px;"><canvas id="rd-creative-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Effectiveness by Ad - Last 90 Days</h3>
        <div class="table-scroll">
          <div id="rd-creative-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="rd-creative-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th class="num">Spend</th><th class="num">Impr.</th><th class="num">Hook %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th class="num">25%</th><th class="num">50%</th><th class="num">75%</th><th class="num">100%</th><th class="num">CTR</th><th>Preview</th><th>Creative Score</th></tr></thead>
            <tbody id="rd-creative-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>
`;
}

/* LinkedIn Ad Production benchmark copy — same polarity rules as ttProdBenchmarkHTML,
 * built from the LinkedIn thresholds (liTh, see linkedinThresholds() in f10-utils.js)
 * rather than the global or TikTok bands. */
function liProdBenchmarkHTML(liTh){
  if (targetMetric() === 'roas'){
    return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(liTh.HR_SPEND)} &amp; ROAS &ge; ${fmtRatio(liTh.HR_ROAS)}</span>` +
      `<span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(liTh.OB_SPEND)} &amp; ROAS &ge; ${fmtRatio(liTh.OB_ROAS)}</span>` +
      `<span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(liTh.SO_SPEND)} &amp; ROAS &lt; ${fmtRatio(liTh.SO_ROAS)}</span>`;
  }
  return `<span class="bm-item"><strong>Home Run:</strong> Spend &ge; ${fmt$(liTh.HR_SPEND)} &amp; CPA &lt; ${fmt$(liTh.HR_CPA)}</span><span class="bm-item"><strong>On Base:</strong> Spend &ge; ${fmt$(liTh.OB_SPEND)} &amp; CPA &lt; ${fmt$(liTh.OB_CPA)}</span><span class="bm-item"><strong>Strike Out:</strong> Spend &ge; ${fmt$(liTh.SO_SPEND)} &amp; CPA &gt; ${fmt$(liTh.SO_CPA)}</span>`;
}

/* LinkedIn section markup (controls bar + four panels), rendered only when a LINKEDIN
 * config object is present. Mirrors the TikTok panels with li- ids and the LinkedIn
 * metric columns: Hook % is the 2s in-view videoViews rate, Hold % is the midpoint
 * (50%) quartile, and the click column shown next to CTR is the OUTBOUND (landing
 * page) CTR, because LinkedIn's raw `clicks` counts unit-level clicks (profile,
 * reactions, expands) and overstates intent. f10-linkedin.js drives these. */
function liControlsMarkup(){
  return `<div class="controls-bar" id="li-controls-bar" style="display:none;">
      <div class="ctrl-groups">
        <div class="ctrl"><label>Search ad</label><input type="search" id="li-ctrl-adsearch" class="ctrl-search" placeholder="Ad or campaign name&hellip;" autocomplete="off" /></div>
      </div>
      <div class="weekly-controls" id="li-weekly-controls" style="display:flex;">
        <div class="ctrl"><label>Window length</label>
          <select id="li-ctrl-length"><option value="7" selected>7 days</option><option value="14">14 days</option><option value="28">28 days</option></select>
        </div>
        <div class="ctrl"><label>Current window ends</label><input type="date" id="li-ctrl-enddate" /></div>
        <div class="ctrl"><label>Efficiency metric</label>
          <select id="li-ctrl-metric">${efficiencyMetricOptionsHTML()}</select>
        </div>
        <div class="ctrl"><label>Min spend ($)</label><input type="number" id="li-ctrl-minspend" value="1" min="0" step="50" /></div>
      </div>
    </div>`;
}
function liPanelsMarkup(liTh){
  return `
    <!-- LINKEDIN: WEEKLY SUMMARY -->
    <div class="tab-panel li-tab-panel" id="panel-li-summary">
      <div class="insight-box"><strong>LinkedIn Weekly Summary:</strong> spend, conversions and blended efficiency this window vs the previous equal-length window, plus the account-level <strong>view rate</strong> (share of impressions that watched 2 seconds in view) and <strong>hold rate</strong> (watched to the halfway point).</div>
      <div class="window-note" id="li-summary-window-note"></div>
      <div id="li-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="li-summary-body" style="display:none;">
        ${targetMetric() === 'roas' ? '<div id="li-summary-revenue-guard"></div>\n        ' : ''}<div class="scorecard-grid" id="li-summary-scorecards"></div>
        <div class="chart-card">
          <h3>Blended Metric Decomposition &mdash; Prior &rarr; Current</h3>
          <div class="legend-row"><span class="li"><span class="dot" style="background:var(--good)"></span> Improves the metric</span><span class="li"><span class="dot" style="background:var(--bad)"></span> Worsens the metric</span></div>
          <div class="chart-wrapper" style="height:360px;"><canvas id="li-decomp-chart"></canvas></div>
          <div class="window-note" id="li-decomp-note" style="margin-top:12px;"></div>
        </div>
      </div>
    </div>

    <!-- LINKEDIN: MOVEMENT BOARD -->
    <div class="tab-panel li-tab-panel" id="panel-li-board">
      <div class="insight-box"><strong>LinkedIn Movement Board:</strong> every creative that cleared the spend floor in either window, current vs previous, tagged by what it did. <strong>View %</strong> (2s in view) and <strong>Hold %</strong> (50% watched) show attention; <strong>Out CTR</strong> is the landing-page click rate, the click that actually means intent on LinkedIn. Sorted by current spend.</div>
      <div class="window-note" id="li-board-window-note"></div>
      <div class="legend-row" id="li-board-legend"></div>
      <div class="table-card">
        <h3 id="li-board-title">Ad Movement</h3>
        <div class="table-scroll">
          <div id="li-board-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-board-table" style="display:none;">
            <thead><tr><th>Ad</th><th>State</th><th class="num">Spend</th><th class="num">&Delta; Spend</th><th class="num" id="li-board-m-head">Metric</th><th class="num">&Delta; Metric</th><th class="num">Conv.</th><th class="num">Impr.</th><th class="num">View %</th><th class="num">Hold %</th><th class="num">Out CTR</th><th>Preview</th></tr></thead>
            <tbody id="li-board-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- LINKEDIN: MOVEMENT MAP -->
    <div class="tab-panel li-tab-panel" id="panel-li-map">
      <div class="insight-box"><strong>LinkedIn Movement Map:</strong> each qualifying creative plotted by current spend (x, how much it carries) against how its efficiency changed versus the prior window (y, up = better). Bubble size = current spend. Heroes sit top-right, drags bottom-right. Same window and floor as the Movement Board &mdash; one fetch feeds both.</div>
      <div class="window-note" id="li-map-window-note"></div>
      <div class="chart-card"><h3>Spend vs Efficiency Change</h3>
        <div id="li-map-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-map-wrapper" style="display:none; height:440px;"><canvas id="li-map-chart"></canvas></div>
      </div>
    </div>

    <!-- LINKEDIN: AD POWER LAW -->
    <div class="tab-panel li-tab-panel" id="panel-li-powerlaw">
      <div class="insight-box"><strong>LinkedIn Ad Power Law:</strong> a small number of creatives drive the majority of spend. This view ranks every creative by its share of total LinkedIn spend in the last 90 days, with a rolling cumulative line to visualise concentration. LinkedIn accounts usually run a handful of creatives, so expect steeper concentration than Meta &mdash; the read is whether the top one or two are the ones you would choose to back.</div>
      <div class="chart-card"><h3>Spend Concentration &mdash; % of Total &amp; Cumulative</h3>
        <div id="li-powerlaw-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-powerlaw-chart-wrapper" style="display:none; min-height:320px;"><canvas id="li-powerlaw-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Spend Ranking &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="li-powerlaw-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-powerlaw-table" style="display:none;">
            <thead><tr><th>#</th><th>Campaign</th><th>Objective</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend</th><th>Spend %</th><th>Rolling %</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="li-powerlaw-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- LINKEDIN: AD PRODUCTION -->
    <div class="tab-panel li-tab-panel" id="panel-li-production">
      <div class="insight-box"><strong>LinkedIn Ad Production:</strong> how many creatives were launched and the share that become hits (lifetime spend &ge; the Home Run threshold ${targetMetric() === 'roas' ? 'at a strong ROAS' : 'at an efficient CPA'}). LinkedIn runs at a much smaller per-creative spend scale than Meta, so these bands default lower &mdash; tune them per client.<br/><br/><strong>Thresholds:</strong>
        <div class="benchmark">${liProdBenchmarkHTML(liTh)}</div>
      </div>
      ${targetMetric() === 'roas' ? '<div id="li-production-revenue-guard"></div>\n      ' : ''}<div id="li-production-scorecards-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="li-production-scorecards" style="display:none;">
        <div class="scorecard-grid">
          <div class="scorecard"><div class="scorecard-label">Ads Produced</div><div class="scorecard-value" id="li-sc-ads-produced">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Runs</div><div class="scorecard-value" id="li-sc-home-runs">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Run Rate</div><div class="scorecard-value" id="li-sc-hr-rate">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base</div><div class="scorecard-value" id="li-sc-on-base">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base Rate</div><div class="scorecard-value" id="li-sc-ob-rate">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Outs</div><div class="scorecard-value" id="li-sc-strike-outs">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Out Rate</div><div class="scorecard-value" id="li-sc-so-rate">&ndash;</div></div>
        </div>
      </div>
      <div class="two-col">
        <div class="chart-card" style="margin-bottom:0;"><h3>Lifetime Spend vs ${targetMetricDef().label} &mdash; All Ads</h3>
          <div id="li-scatter-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="li-scatter-wrapper" style="display:none; height:320px;"><canvas id="li-scatter-chart"></canvas></div>
        </div>
        <div class="chart-card" style="margin-bottom:0;"><h3>Ads Launched &amp; Hit Rates by Month</h3>
          <div id="li-production-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="li-production-chart-wrapper" style="display:none; height:320px;"><canvas id="li-production-chart"></canvas></div>
        </div>
      </div>
      <div class="table-card"><h3>Ad-Level Classification</h3>
        <div class="table-scroll">
          <div id="li-scatter-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-scatter-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th>Objective</th><th>Launch Date</th><th>Lifetime Spend</th><th>Lifetime ${targetMetricDef().label}</th><th>Conversions</th><th class="num">View %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th>Preview</th><th>Classification</th><th>Creative Score</th></tr></thead>
            <tbody id="li-scatter-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- LINKEDIN: AD DECAY -->
    <div class="tab-panel li-tab-panel" id="panel-li-decay">
      <div class="insight-box"><strong>Why it's important:</strong> This chart tracks how long it takes for creatives launched in a specific month (cohorts) to churn. It helps in projecting future creative needs by understanding the churn rate of what is already live.<br/><br/><strong>How to interpret it:</strong> Look at each month's cohort to see the decline in spend over time. LinkedIn creatives typically run far longer than Meta's, so a flat cohort line is normal here &mdash; the signal to watch is a cohort that never hands over to a newer one.</div>
      <div class="table-card" style="margin-bottom:20px;"><h3>Cohort Summary</h3>
        <div class="table-scroll">
          <div id="li-decay-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-decay-summary-table" style="display:none;">
            <thead><tr><th>Launch Month</th><th>Ads Launched</th><th>Avg Days Running</th><th>Spend</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="li-decay-summary-body"></tbody>
          </table>
        </div>
      </div>
      <div class="chart-card"><h3>Spend by Cohort &mdash; Absolute ($)</h3>
        <div id="li-decay-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-decay-chart-wrapper" style="display:none;"><canvas id="li-decay-chart"></canvas></div>
      </div>
      <div class="chart-card"><h3>Spend by Cohort &mdash; % Share</h3>
        <div id="li-decay-pct-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-decay-pct-wrapper" style="display:none;"><canvas id="li-decay-pct-chart"></canvas></div>
      </div>
    </div>

    <!-- LINKEDIN: AD AGE -->
    <div class="tab-panel li-tab-panel" id="panel-li-age">
      <div class="insight-box"><strong>Why it's important:</strong> This chart shows the age distribution of creatives contributing to daily LinkedIn spend. It highlights how much of the performance is driven by new creatives versus long-standing ones.<br/><br/><strong>How to interpret it:</strong> A high reliance on 90+ day creatives means the account is coasting on one or two units &mdash; fine while they work, fragile when they fatigue. Age is computed from each creative's first spend date, not from a precomputed age column, so it stays honest even on a mart whose own age field is wrong.<br/><br/><strong>Healthy Mix:</strong>
        <div class="benchmark"><span class="bm-item"><strong>0&ndash;14 Days:</strong> 10&ndash;20%</span><span class="bm-item"><strong>15&ndash;90 Days:</strong> 20&ndash;40%</span><span class="bm-item"><strong>90+ Days:</strong> 40&ndash;50%</span></div>
      </div>
      <div class="chart-card"><h3>Daily Spend by Creative Age (%)</h3>
        <div id="li-age-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-age-chart-wrapper" style="display:none;"><canvas id="li-age-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Library &mdash; Sorted by Spend</h3>
        <div class="table-scroll">
          <div id="li-age-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-age-table" style="display:none;">
            <thead><tr><th>Campaign</th><th>Objective</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend &darr;</th><th>${targetMetricDef().label}</th><th>Conversions</th></tr></thead>
            <tbody id="li-age-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- LINKEDIN: CREATIVE EFFECTIVENESS -->
    <div class="tab-panel li-tab-panel" id="panel-li-creative">
      <div class="insight-box"><strong>LinkedIn Creative Effectiveness:</strong> attention beyond ${targetMetricDef().label}. <strong>View rate</strong> is the share of impressions that watched 2 continuous seconds with the post at least half in view (LinkedIn's own view gate &mdash; the closest thing it has to a thumbstop); <strong>Hold rate</strong> reached the halfway point; <strong>completion</strong> watched to the end; the <strong>retention curve</strong> (25 &rarr; 100%) shows where viewers drop off. <strong>Out CTR</strong> is the landing-page click rate &mdash; read it ahead of raw CTR, which on LinkedIn counts every click on the unit. Rates cover the last 90 days.</div>
      <div class="scorecard-grid" style="margin-bottom:16px;">
        <div class="scorecard highlight"><div class="scorecard-label">Avg View Rate (2s)</div><div class="scorecard-value" id="li-creative-hook">&ndash;</div></div>
        <div class="scorecard"><div class="scorecard-label">Avg Hold Rate (50%)</div><div class="scorecard-value" id="li-creative-hold">&ndash;</div></div>
      </div>
      <div class="chart-card"><h3>Average Video Retention Curve &mdash; % of Impressions Reaching Each Quartile</h3>
        <div id="li-creative-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="li-creative-chart-wrapper" style="display:none; height:320px;"><canvas id="li-creative-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Effectiveness by Ad &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="li-creative-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="li-creative-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th class="num">Spend</th><th class="num">Impr.</th><th class="num">View %</th><th class="num">Hold %</th><th class="num">Compl. %</th><th class="num">25%</th><th class="num">50%</th><th class="num">75%</th><th class="num">100%</th><th class="num">CTR</th><th class="num">Out CTR</th><th>Preview</th><th>Creative Score</th></tr></thead>
            <tbody id="li-creative-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>
`;
}

/* Competitor Ad Library markup (single panel), rendered only when the
 * visibility probe finds competitor rows for this client (probe-driven, US-003).
 * Not part of the base layout: f10-competitors.js injects this panel (and the
 * matching nav entry) after its existence probe passes, and drives the panel. */
function competitorPanelMarkup(){
  return `
    <!-- COMPETITORS: AD LIBRARY -->
    <div class="tab-panel comp-tab-panel" id="panel-competitors">
      <div class="insight-box"><strong>Competitor Ad Library:</strong> every tracked competitor's live Meta ads, grouped by competitor. Longevity (<strong>Nd active</strong>) is the winner signal &mdash; AU has no public spend or impressions data, so how long a competitor keeps an ad live is the clearest read on what is working for them. Play any video or scroll multi-asset ads in place.</div>
      <div class="window-note" id="comp-meta"></div>
      <div class="window-note" id="comp-note"></div>
      <div id="comp-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="comp-body" style="display:none;"></div>
    </div>
`;
}

/* Competitor Vision & Text Analysis markup (Tab 2, US-009). A second competitor
 * sub-tab: the per-competitor Gemini theme rollup (named themes, dominant
 * angle/message narrative, format mix, on-screen/copy phrases, confidence +
 * run_date freshness) from the US-007 `themes` action. Injected by
 * f10-competitors.js only when the themes visibility probe finds a theme summary
 * for this client (probe-driven, absent-safe) — same pattern as the ads panel. */
function competitorThemesPanelMarkup(){
  return `
    <!-- COMPETITORS: VISION & TEXT ANALYSIS -->
    <div class="tab-panel comp-tab-panel" id="panel-competitor-themes">
      <div class="insight-box"><strong>Vision &amp; Text Analysis:</strong> the creative strategy behind each competitor&rsquo;s ads &mdash; the <strong>dominant angle</strong> they keep returning to, the named themes across their vision and copy, their format mix, and the on-screen &amp; copy phrases they repeat. Read the narrative first: it is the &ldquo;so what&rdquo; &mdash; what a competitor is really selling and how &mdash; not just a list of tags.</div>
      <div class="window-note" id="compx-meta"></div>
      <div class="window-note" id="compx-note"></div>
      <div id="compx-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="compx-body" style="display:none;"></div>
    </div>
`;
}

/* Competitor Ad Age Over Time markup (Tab 3, US-010). A third competitor sub-tab:
 * a time-series chart of average AND median live ad age per month for every tracked
 * competitor PLUS the client's own line, from the US-007 `age-timeseries` action
 * (US-003 over-time mart, one shared monthly axis + one age definition). Injected by
 * f10-competitors.js only when the age visibility probe finds age-over-time rows for
 * this client (probe-driven, absent-safe) — same runtime nav+panel pattern as the
 * ads and themes panels. The chart itself is drawn client-side (inline SVG multi-line,
 * matching the framework's library-free SVG charting approach, e.g. retentionSparkline). */
function competitorAgePanelMarkup(){
  return `
    <!-- COMPETITORS: AD AGE OVER TIME -->
    <div class="tab-panel comp-tab-panel" id="panel-competitor-age">
      <div class="insight-box"><strong>Ad Age Over Time:</strong> how creative longevity is trending &mdash; the average and median age of each competitor&rsquo;s live ads month by month, with <strong>your own line</strong> on the same axis for comparison. A line drifting up means a competitor is leaning on older, proven creative; a line staying low means they refresh often. Read it against your own trend: are you ageing faster or slower than the set?</div>
      <div class="window-note" id="compa-meta"></div>
      <div class="window-note" id="compa-note"></div>
      <div id="compa-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="compa-body" style="display:none;"></div>
    </div>
`;
}

/* Competitor Meta Maturity Score markup (Tab 4, US-011). The roll-up sub-tab: an
 * explainable 0-100 Meta maturity score that ranks every tracked competitor AND the
 * client, from the US-007 `maturity` action (competitor_meta_maturity mart). It shows
 * the client's rank + data-owned tier alongside the composite AND its six component
 * sub-scores (longevity, cadence, volume, active ratio, format diversity, platform
 * spread) so the score is explainable — the "so what", not a bare number
 * (insight-ladder-l4-l5-gate). The same panel surfaces the longevity leaderboard
 * (`leaderboard` action), the refresh cadence + net-new-ad alerts (`net-new` action).
 * Injected by f10-competitors.js only when the maturity visibility probe finds a
 * maturity score for this client (probe-driven, absent-safe) — same runtime nav+panel
 * pattern as the ads, themes, and age panels. */
function competitorMaturityPanelMarkup(){
  return `
    <!-- COMPETITORS: META MATURITY SCORE -->
    <div class="tab-panel comp-tab-panel" id="panel-competitor-maturity">
      <div class="insight-box"><strong>Meta Maturity Score:</strong> who is winning on Meta &mdash; and <strong>why</strong>. Every competitor and <strong>you</strong> are ranked by a single 0&ndash;100 maturity score, but the score is never a black box: the six components below it (longevity, cadence, volume, active ratio, format diversity, platform spread) show exactly what drives a high or low score. Read your own rank and tier first, then read across the component bars to see where you lead the set and where to close the gap.</div>
      <div class="window-note" id="compm-meta"></div>
      <div class="window-note" id="compm-note"></div>
      <div id="compm-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="compm-body" style="display:none;"></div>
    </div>
`;
}

/* Consolidated Competitor Intelligence markup (competitor-intel-rollup US-008). The
 * single behaviour-over-time surface that supersedes the old thin four-tab layout:
 * per competitor it reads what they are betting on now (effort allocation), how their
 * behaviour is moving (volume / turnover / diversity movements + a discrete archetype),
 * which themes emerged / faded / intensified / abandoned, their go-live staying-power
 * winners, and the precomputed Gemini narrative (dominant bet, movements, staying power,
 * whitespace vs the client). The retained Ad Age Over Time chart is embedded as the
 * final section (it worked well, so it is reused, not rebuilt). Injected by
 * f10-competitors.js only when the competitor-intel visibility probe finds consolidated
 * intelligence rows for this client (probe-driven, absent-safe), same runtime nav+panel
 * pattern as the other competitor panels. */
function competitorIntelPanelMarkup(){
  return `
    <!-- COMPETITORS: CONSOLIDATED INTELLIGENCE -->
    <div class="tab-panel comp-tab-panel" id="panel-competitor-intel">
      <div class="insight-box"><strong>Competitor Intelligence:</strong> one read on every tracked competitor. What they are <strong>betting on right now</strong>, how their behaviour is <strong>moving</strong> (are they scaling, churning, or holding conviction), which creative themes are <strong>emerging or fading</strong>, and their <strong>go-live staying-power winners</strong> (the longest-running live ads, the clearest signal of what is working for them in a market with no public spend data). The narrative up top is the &ldquo;so what&rdquo; and the &ldquo;now what&rdquo;: what to test or defend, not a list of tags.</div>
      <div class="window-note" id="compi-meta"></div>
      <div class="window-note" id="compi-note"></div>
      <div id="compi-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="compi-body" style="display:none;"></div>
    </div>
`;
}

/* ── "How to read this tab" notes ──
 * Plain-English, client-facing guidance shown at the top of every tab, plus a
 * one-line definition of what a "conversion" is for this account. Rendered only
 * when SHOW_HOW_TO_NOTES is true (default off), so dashboards that don't opt in
 * are unchanged. Copy leads with the tab's purpose then hands off to the insight
 * box below for the mechanics; the conversion line is worded from CONV_LABEL. */
const HOW_TO_READ = {
  summary:    'Start here each week for a quick read on how the account is tracking versus the previous 7 days. The tiles are your headline numbers and how each one moved; the note and chart below explain what drove the change.',
  board:      'Come here to act on individual ads. It flags whether each ad is growing, slipping, brand new, or gone, so you can decide what to back and what to pause. The note below covers how the list is built.',
  map:        'A bird&rsquo;s&#8209;eye view for spotting outliers fast: your best ads gather in one corner and the budget&#8209;drainers in another. Use it to see where the winners and problem ads sit; the note below explains the axes.',
  powerlaw:   `Use this to answer one question: are your biggest&#8209;spending ads also your most efficient? Skim the top of the ranking and read across to ${targetMetricDef().label}. The note and concentration chart below explain the bigger picture.`,
  production: 'Use this to judge your testing as a whole rather than single ads &mdash; what share of everything you launch turns into a winner. The target hit rate and the thresholds behind each grade (which you can tune) are defined below.',
  decay:      'Use this for planning ahead: it shows how quickly older ads fade, which tells you how much fresh creative to line up to keep spend steady. The note and cohort charts below go into the detail.',
  age:        'Use this to check how fresh your running creative is. If a few older ads are doing most of the work, take it as a nudge to test more. The age bands and the healthy&#8209;mix benchmark are explained below.',
  creative:   'Use this to understand why an ad grabs people or loses them, beyond what it costs, so you can brief sharper creative next time. The attention measures (hold, completion, drop&#8209;off) are defined below.',
  scalecut:   'Use this to decide which ads to scale, which to keep testing and which to cut. Each ad is judged against your own recent cost for its product and campaign type. The left chart shows the scale and cut lines; the right chart shows how cheaply each ad reaches people.',
};
/* One-line "what counts as a conversion" definition, worded from CONV_LABEL. */
function convDefinitionHTML(){
  const p = convLabelPlural();
  const sl = convLabel().toLowerCase();
  if (targetMetric() === 'roas'){
    return `<div class="dash-note-def"><strong>Conversions on this dashboard = ${p}.</strong> Every conversion count shown here is based on ${p.toLowerCase()}; <strong>ROAS</strong> is revenue &divide; spend.</div>`;
  }
  return `<div class="dash-note-def"><strong>Conversions on this dashboard = ${p}.</strong> Every conversion count and <strong>CPA</strong> (cost per ${sl}) shown here is based on ${p.toLowerCase()}.</div>`;
}
/* Full note block for a tab, or '' when notes are switched off. */
function howToNote(tabKey){
  if (!showHowToNotes()) return '';
  const body = HOW_TO_READ[tabKey] || '';
  return `<div class="dash-note"><div class="dash-note-title">How to read this tab</div>` +
    `<div class="dash-note-body">${body}</div>${convDefinitionHTML()}</div>`;
}

/* ── Revenue-integrity guard (US-010) ──────────────────────────────────────
 * Dashboard-side half of the revenue guard; a warehouse-side integrity check
 * on the gated revenue column is the complementary half. Neither replaces the
 * other.
 *
 * In ROAS mode, a window whose BLENDED revenue is 0 while spend > 0 is the
 * signature of a missing or zeroed gated revenue column (REVENUE_EXPR). Rendering
 * a confident "0.0x" there would launder a broken pipeline into a real headline.
 * We show a warning banner instead so nobody acts on an understated number —
 * decisions should be downstream of clean data.
 *
 * Scope is deliberately BLENDED-only. A single real-spend / zero-revenue ad is a
 * legitimate 0 ROAS (a Strike Out) and still renders its own 0.0x on the board
 * and scatter — this guard never touches per-ad classification. It fires only
 * when EVERY dollar of spend in the window returned zero revenue, which no live
 * ROAS account produces; that is what separates "no revenue column / all rows
 * null" from "genuinely zero revenue on one ad". CPA mode (TARGET_METRIC unset)
 * can never trip it. */
const REVENUE_GUARD_MSG = 'Revenue data looks incomplete for this window — ROAS may be understated. Check the pipeline before acting.';

/* Pure predicate over an already-fetched blended aggregate — no query, no DOM. */
function revenueSignalBroken(revenue, spend){
  return targetMetric() === 'roas' && Number(spend) > 0 && !(Number(revenue) > 0);
}

function revenueGuardBannerHTML(){
  return `<div class="revenue-guard" role="alert" style="background:rgba(250,2,60,0.06);border:2px solid var(--bad);border-left-width:6px;border-radius:8px;padding:13px 16px;margin-bottom:18px;font-size:12.5px;line-height:1.5;color:var(--young-blood);">`
    + `<strong style="display:block;letter-spacing:0.06em;text-transform:uppercase;font-size:11px;color:var(--bad);margin-bottom:4px;">Revenue integrity warning</strong>`
    + `${REVENUE_GUARD_MSG}`
    + `</div>`;
}

/* Inject-or-clear the guard banner into `slotId`. `broken` is a boolean the
 * caller already derived from the tab's own aggregates (weekly: blended
 * revenue/spend; production: whether any ad has positive ROAS against spend), so
 * this adds no query and no measurable load. Returns `broken` for convenience. */
function applyRevenueGuard(slotId, broken){
  const slot = document.getElementById(slotId);
  if(slot) slot.innerHTML = broken ? revenueGuardBannerHTML() : '';
  return broken;
}

/* Co-branding: F10 wordmark for the sidebar lockup. Fills use currentColor so it
 * tints to --sidebar-accent. Rendered only when a client sets BRANDING.clientLogo. */
const F10_MARK_SVG = `<svg viewBox="366 423 2205 608" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><path d="M2422.77 441.877L2389.04 453.121V691.877H2365.8L2196.38 496.974V668.264L2237.24 679.508V691.877H2140.91V679.508L2174.64 668.264V475.985L2143.91 440.752V429.508H2191.14L2367.3 633.781V453.121L2326.07 441.877V429.508H2422.77V441.877Z" fill="currentColor"></path><path d="M2108.76 429.508L2117.38 504.096L2106.89 506.719L2064.91 448.623H1963.33V549.823H2026.68L2046.92 512.341H2056.66V606.045H2046.92L2026.68 568.938H1963.33V672.761H2067.16L2112.88 610.542L2123 613.541L2113.63 691.877H1890.62V679.508L1924.35 668.264V453.121L1890.62 441.877V429.508H2108.76Z" fill="currentColor"></path><path d="M1858.47 429.508L1867.09 504.096L1856.6 506.719L1814.62 448.623H1713.04V549.823H1776.39L1796.63 512.341H1806.37V606.045H1796.63L1776.39 568.938H1713.04V672.761H1816.86L1862.59 610.542L1872.71 613.541L1863.34 691.877H1640.33V679.508L1674.06 668.264V453.121L1640.33 441.877V429.508H1858.47Z" fill="currentColor"></path><path d="M1637.72 504.096L1627.6 506.719L1585.62 448.623H1530.52V668.264L1575.5 679.508V691.877H1446.57V679.508L1491.54 668.264V448.623H1436.82L1394.47 506.719L1384.35 504.096L1392.59 429.508H1629.48L1637.72 504.096Z" fill="currentColor"></path><path d="M1292.22 429.508C1308.97 429.508 1323.21 432.631 1334.95 438.878C1346.95 444.875 1355.94 452.871 1361.94 462.866C1368.19 472.861 1371.31 483.606 1371.31 495.1C1371.31 510.842 1365.69 525.335 1354.44 538.578C1343.2 551.822 1327.08 560.692 1306.09 565.19L1356.69 640.902C1364.69 652.896 1372.43 662.517 1379.93 669.763C1387.43 677.009 1394.55 681.507 1401.29 683.256V693.376C1392.55 696.375 1384.05 697.874 1375.81 697.874C1364.31 697.874 1354.07 694.75 1345.07 688.504C1336.08 682.257 1327.46 672.387 1319.21 658.893L1265.24 568.938H1231.13V668.264L1264.86 679.508V691.877H1158.42V679.508L1192.15 668.264V453.121L1158.42 441.877V429.508H1292.22ZM1231.13 549.823H1267.49C1280.23 549.823 1291.1 547.449 1300.1 542.701C1309.09 537.704 1315.84 531.332 1320.34 523.586C1324.83 515.84 1327.08 507.594 1327.08 498.848C1327.08 490.103 1324.96 481.857 1320.71 474.111C1316.46 466.364 1310.09 460.242 1301.59 455.745C1293.1 450.997 1282.98 448.623 1271.23 448.623H1231.13V549.823Z" fill="currentColor"></path><path d="M1148.88 441.877L1115.15 453.121V603.796C1115.15 624.036 1110.4 641.277 1100.91 655.52C1091.66 669.513 1079.29 680.133 1063.8 687.379C1048.31 694.376 1031.69 697.874 1013.95 697.874C994.961 697.874 976.97 694.001 959.978 686.255C943.237 678.509 929.618 667.139 919.124 652.147C908.629 636.904 903.382 618.788 903.382 597.799V453.121L869.648 441.877V429.508H976.095V441.877L942.362 453.121V603.796C942.362 619.038 945.86 632.157 952.857 643.151C960.103 654.146 969.599 662.517 981.343 668.264C993.087 674.011 1005.83 676.884 1019.57 676.884C1033.07 676.884 1045.44 674.136 1056.68 668.638C1067.92 663.141 1076.8 655.02 1083.29 644.276C1090.04 633.281 1093.41 620.163 1093.41 604.92V453.121L1052.56 441.877V429.508H1148.88V441.877Z" fill="currentColor"></path><path d="M726.43 423.137C751.667 423.137 774.156 428.884 793.896 440.378C813.886 451.622 829.503 467.739 840.748 488.729C852.242 509.469 857.989 533.582 857.989 561.068C857.989 587.805 852.492 611.543 841.497 632.282C830.503 653.022 815.135 669.139 795.395 680.633C775.905 692.127 753.666 697.875 728.678 697.875C703.691 697.875 681.202 692.252 661.212 681.008C641.472 669.514 625.855 653.397 614.361 632.657C602.866 611.668 597.119 587.43 597.119 559.943C597.119 533.207 602.616 509.469 613.611 488.729C624.855 467.989 640.223 451.872 659.713 440.378C679.453 428.884 701.692 423.137 726.43 423.137ZM720.807 439.254C703.566 439.254 688.948 444.251 676.954 454.246C665.21 464.241 656.34 477.61 650.343 494.351C644.346 510.843 641.347 529.209 641.347 549.449C641.347 572.437 644.97 594.051 652.217 614.291C659.713 634.531 670.458 650.898 684.451 663.392C698.693 675.636 715.31 681.758 734.301 681.758C751.542 681.758 766.16 676.76 778.154 666.765C790.148 656.77 799.018 643.527 804.766 627.035C810.763 610.293 813.761 591.803 813.761 571.563C813.761 548.574 810.138 526.96 802.891 506.72C795.645 486.48 784.9 470.238 770.658 457.994C756.665 445.501 740.048 439.254 720.807 439.254Z" fill="currentColor"></path><path d="M580.944 429.508L589.564 504.096L579.07 506.719L537.091 448.623H439.264V549.823H502.608L522.848 512.341H532.593V606.045H522.848L502.608 568.938H439.264V668.264L484.242 679.508V691.877H366.551V679.508L400.284 668.264V453.121L366.551 441.877V429.508H580.944Z" fill="currentColor"></path><path d="M1771.84 780.521L1738.11 791.766V1030.52H1714.87L1545.46 835.619V1006.91L1586.31 1018.15V1030.52H1489.98V1018.15L1523.72 1006.91V814.629L1492.98 779.397V768.152H1540.21L1716.37 972.425V791.766L1675.14 780.521V768.152H1771.84V780.521Z" fill="currentColor"></path><path d="M1457.83 768.152L1466.46 842.74L1455.96 845.364L1413.98 787.268H1312.41V888.467H1375.75L1395.99 850.986H1405.74V944.689H1395.99L1375.75 907.583H1312.41V1011.41H1416.23L1461.96 949.187L1472.08 952.186L1462.71 1030.52H1239.69V1018.15L1273.43 1006.91V791.766L1239.69 780.521V768.152H1457.83Z" fill="currentColor"></path><path d="M1237.08 842.74L1226.96 845.364L1184.99 787.268H1129.89V1006.91L1174.87 1018.15V1030.52H1045.93V1018.15L1090.91 1006.91V787.268H1036.18L993.831 845.364L983.711 842.74L991.957 768.152H1228.84L1237.08 842.74Z" fill="currentColor"></path><path fill-rule="evenodd" clip-rule="evenodd" d="M2571 471.5C2571 496.629 2550.63 517 2525.5 517C2500.37 517 2480 496.629 2480 471.5C2480 446.371 2500.37 426 2525.5 426C2550.63 426 2571 446.371 2571 471.5ZM2525.5 505C2544 505 2559 490.002 2559 471.5C2559 452.998 2544 438 2525.5 438C2507 438 2492 452.998 2492 471.5C2492 490.002 2507 505 2525.5 505Z" fill="currentColor"></path><path d="M2520.67 490.413H2512V455H2541.86V462.4H2520.67V468.637H2541.6V476.036H2520.67V490.413Z" fill="currentColor"></path></svg>`;

/* Map a BRANDING config to inline CSS custom-property overrides. Only keys that are
 * set emit a declaration, so any unspecified token keeps its F10 default. */
function f10ThemeVars(b){
  if (!b) return '';
  const map = { sidebarBg:'--sidebar-bg', brand:'--young-blood', accent:'--stabilo',
                sidebarAccent:'--sidebar-accent', navActiveBg:'--nav-active-bg',
                onBrand:'--on-brand', accentSoft:'--accent-soft',
                /* good/bad signalling — the improve/worsen decomposition bars (via
                 * colorFor) and the up/down deltas. warn = the alert-red used by warn
                 * scorecards and Fading / Strike Out badges. */
                good:'--good', bad:'--bad', warn:'--stabilo-red' };
  let css = '';
  for (const k in map){ if (b[k]) css += map[k] + ':' + b[k] + ';'; }
  return css;
}

/* ── Generic tab dispatcher (single source of truth for tab activation, US-004) ──
 * One function that clears EVERY nav link and EVERY tab panel before activating the
 * selected pair, so a module never hard-codes the other tabs' classes. Every nav link
 * is an <a> inside `#sidebar nav` (base Meta, TikTok, Competitors and any self-
 * registered module all inject there); every content panel carries the shared
 * `.tab-panel` class. Selecting by those two shared shapes means adding a new tab needs
 * no edit to any existing module - it is the fix for the old O(tabs^2) activation
 * coupling where each module cleared a hand-maintained list of every other module's
 * nav-link classes. New modules (f10-components.js) call this instead of repeating a
 * clear-everything block; the existing engines keep their own equivalent clears.
 *   opts.panelId  - id of the .tab-panel to show
 *   opts.navLink  - the <a> nav element to mark active (optional)
 *   opts.title    - page-title text to set (optional)
 */
function f10ActivateTab(opts){
  opts = opts || {};
  document.querySelectorAll('#sidebar nav a').forEach(function(l){ l.classList.remove('active'); });
  document.querySelectorAll('.tab-panel').forEach(function(p){ p.classList.remove('active'); });
  if (opts.panelId) { const panel = document.getElementById(opts.panelId); if (panel) panel.classList.add('active'); }
  if (opts.navLink && opts.navLink.classList) opts.navLink.classList.add('active');
  if (opts.title) { const t = document.getElementById('page-title'); if (t) t.textContent = opts.title; }
  /* Leaving the Meta / TikTok / LinkedIn / Reddit engines: hide their control bars so a module
   * tab never shows stray controls (mirrors the competitor tab's behaviour). */
  const mc = document.getElementById('controls-bar'); if (mc) mc.style.display = 'none';
  const tc = document.getElementById('tt-controls-bar'); if (tc) tc.style.display = 'none';
  const lc = document.getElementById('li-controls-bar'); if (lc) lc.style.display = 'none';
  const rc = document.getElementById('rd-controls-bar'); if (rc) rc.style.display = 'none';
}

/* ── Generic nav highlight clear (delegated, installed once by renderLayout) ──
 * f10ActivateTab covers modules that call it, but the older engines (Meta selectTab,
 * TikTok, Competitors) still clear only their own hand-listed nav classes. A nav link
 * injected later in boot (a probe-registered or config-gated module) is not on any of
 * those lists, so its highlight could stay lit after the user moved to another tab.
 * One delegated click listener on `#sidebar nav` closes that gap for every current and
 * future tab: it runs in the bubble phase, AFTER the clicked link's own handler has
 * activated its link + panel, and removes `active` from every OTHER nav anchor. Because
 * it is delegated it also covers anchors that register after renderLayout returns. It
 * never adds or shows anything, so a tab's own activation logic is unchanged. */
function f10WireNavDispatcher(){
  const nav = document.querySelector('#sidebar nav');
  if (!nav || !nav.addEventListener || nav.__f10NavDispatch) return;
  nav.__f10NavDispatch = true;
  nav.addEventListener('click', function(e){
    const a = e && e.target && e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    nav.querySelectorAll('a').forEach(function(l){ if (l !== a) l.classList.remove('active'); });
  });
}

/* ── Generic module-tab registration ──
 * The shared way for a self-registering module (YouTube, and any future channel tab)
 * to add its tab: inject an optional nav-section label, ONE nav link and ONE panel,
 * then route the link's click through f10ActivateTab so the module never names any
 * other tab's classes. The panel markup MUST carry the shared `.tab-panel` class so
 * every engine's own `.tab-panel` clear hides it when another tab is chosen.
 *   opts.section   - nav-section label (optional; omitted = no divider)
 *   opts.linkClass - class for the nav <a> (module-unique, e.g. 'yt-nav-link')
 *   opts.label     - nav link text
 *   opts.panelId   - id of the panel inside opts.panelHtml
 *   opts.panelHtml - full panel markup (`<div class="tab-panel ..." id="...">`)
 *   opts.title     - page title on activation (default: label)
 *   opts.onActivate- callback after activation (lazy-load data here)
 * Returns the nav link element, or null when the layout is not rendered. */
function f10RegisterModuleTab(opts){
  opts = opts || {};
  const nav = document.querySelector('#sidebar nav');
  const content = document.getElementById('content');
  if (!nav || !content) return null;
  if (opts.section) nav.insertAdjacentHTML('beforeend', '<div class="nav-section">' + opts.section + '</div>');
  nav.insertAdjacentHTML('beforeend', '<a href="#" class="' + opts.linkClass + '">' + opts.label + '</a>');
  content.insertAdjacentHTML('beforeend', opts.panelHtml);
  const links = document.querySelectorAll('.' + opts.linkClass);
  const link = links[links.length - 1] || null;
  if (link && link.addEventListener) {
    link.addEventListener('click', function(e){
      if (e && e.preventDefault) e.preventDefault();
      f10ActivateTab({ panelId: opts.panelId, navLink: link, title: opts.title || opts.label });
      if (typeof opts.onActivate === 'function') opts.onActivate();
    });
  }
  return link;
}

function renderLayout(){
  const client = (typeof CLIENT_NAME !== 'undefined' && CLIENT_NAME) ? CLIENT_NAME : 'Client';
  const report = (typeof REPORT_NAME !== 'undefined' && REPORT_NAME) ? REPORT_NAME : 'Creative Reporting';

  /* Optional co-branding (see f10-shared.css tokens + starter BRANDING block). */
  const branding = (typeof BRANDING !== 'undefined' && BRANDING) ? BRANDING : null;
  const lockupHTML = (branding && branding.clientLogo)
    ? `<div class="sidebar-lockup"><span class="client-mark">${branding.clientLogo}</span>`
      + `<span class="lockup-divider"></span><span class="f10-mark">${F10_MARK_SVG}</span></div>`
    : '';
  const footerHTML = (branding && branding.footer) ? branding.footer : 'F10 | Creative Reporting<br/>Powered by BigQuery';

  const prodBenchmark = prodBenchmarkHTML();

  const hasTikTok = (typeof TIKTOK !== 'undefined' && TIKTOK && TIKTOK.TABLE);
  const ttTh = Object.assign({ HR_SPEND:5000, HR_CPA:70, OB_SPEND:1000, OB_CPA:100, SO_SPEND:500, SO_CPA:140, HR_ROAS:4, OB_ROAS:2, SO_ROAS:1, HR_METRIC:0.06, OB_METRIC:0.08, SO_METRIC:0.10 }, (hasTikTok && TIKTOK.THRESHOLDS) || {});
  /* Full eight-tab parity with the Meta nav, split by the same two nav-section
   * dividers Meta uses (Weekly / Monthly) and in Meta's exact tab order, so a reader
   * moving between channels finds the same tabs in the same places. Both dividers are
   * explicitly labelled '{Channel} - Weekly' / '{Channel} - Monthly', matching Meta's
   * own 'Meta - Weekly' / 'Meta - Monthly' headers exactly (same '-' separator). */
  const ttNav = hasTikTok ? `<div class="nav-section">TikTok - Weekly</div>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-summary">Weekly Summary</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-board">Movement Board</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-map">Movement Map</a>
      <div class="nav-section">TikTok - Monthly</div>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-powerlaw">Ad Power Law</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-production">Ad Production</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-decay">Ad Decay</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-age">Ad Age</a>
      <a href="#" class="tt-nav-link" data-tt-tab="tt-creative">Creative Effectiveness</a>` : '';
  const ttControls = hasTikTok ? ttControlsMarkup() : '';
  const ttPanels = hasTikTok ? ttPanelsMarkup(ttTh) : '';

  /* LinkedIn is the optional THIRD channel, gated the same way (see linkedinEnabled()
   * in f10-utils.js). Unlike TikTok it needs no TABLE: a client with no per-client
   * LinkedIn mart runs in shared-account mode off LINKEDIN.ACCOUNT_URN, so the mere
   * presence of a LINKEDIN object is the gate. Nav order is Meta → TikTok → LinkedIn,
   * i.e. channels append in the order they were added to the framework, so an existing
   * TikTok dashboard's sidebar does not reshuffle when LinkedIn is switched on. */
  const hasLinkedIn = linkedinEnabled();
  const liTh = linkedinThresholds();
  const liNav = hasLinkedIn ? `<div class="nav-section">LinkedIn - Weekly</div>
      <a href="#" class="li-nav-link" data-li-tab="li-summary">Weekly Summary</a>
      <a href="#" class="li-nav-link" data-li-tab="li-board">Movement Board</a>
      <a href="#" class="li-nav-link" data-li-tab="li-map">Movement Map</a>
      <div class="nav-section">LinkedIn - Monthly</div>
      <a href="#" class="li-nav-link" data-li-tab="li-powerlaw">Ad Power Law</a>
      <a href="#" class="li-nav-link" data-li-tab="li-production">Ad Production</a>
      <a href="#" class="li-nav-link" data-li-tab="li-decay">Ad Decay</a>
      <a href="#" class="li-nav-link" data-li-tab="li-age">Ad Age</a>
      <a href="#" class="li-nav-link" data-li-tab="li-creative">Creative Effectiveness</a>` : '';
  const liControls = hasLinkedIn ? liControlsMarkup() : '';
  const liPanels = hasLinkedIn ? liPanelsMarkup(liTh) : '';

  /* Reddit is the optional FOURTH channel (Meta, TikTok, LinkedIn, Reddit), gated on a
   * REDDIT config object with a TABLE. Its nav group is appended AFTER LinkedIn so no
   * existing sidebar reshuffles. With no REDDIT config all three strings are empty and
   * are spliced into the template without adding any whitespace, so the rendered
   * layout is byte-identical to a framework without Reddit. */
  const hasReddit = (typeof REDDIT !== 'undefined' && REDDIT && REDDIT.TABLE);
  const rdTh = Object.assign({ HR_SPEND:5000, HR_CPA:70, OB_SPEND:1000, OB_CPA:100, SO_SPEND:500, SO_CPA:140, HR_ROAS:4, OB_ROAS:2, SO_ROAS:1 }, (hasReddit && REDDIT.THRESHOLDS) || {});
  const rdNav = hasReddit ? `<div class="nav-section">Reddit - Weekly</div>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-summary">Weekly Summary</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-board">Movement Board</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-map">Movement Map</a>
      <div class="nav-section">Reddit - Monthly</div>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-powerlaw">Ad Power Law</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-production">Ad Production</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-decay">Ad Decay</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-age">Ad Age</a>
      <a href="#" class="rd-nav-link" data-rd-tab="rd-creative">Creative Effectiveness</a>` : '';
  const rdControls = hasReddit ? rdControlsMarkup() : '';
  const rdPanels = hasReddit ? rdPanelsMarkup(rdTh) : '';

  /* Efficiency-metric dropdown is metric-aware. In ROAS mode ROAS leads the list
   * and is selected by default so the Movement Board/Map and blended tile render
   * ROAS out of the box (they read METRICS[ctrl-metric.value]); CPA/CPC/CPM/CTR
   * remain available. In CPA mode the option set is exactly the legacy list, so
   * existing dashboards are unchanged. */
  const metricOptions = efficiencyMetricOptionsHTML();

  const floorMult = noiseFloorMultLabels();

  document.getElementById('app').innerHTML = `
  <div id="sidebar">
    <div class="sidebar-header">
      ${lockupHTML}
      <div class="client-name">${client}</div>
      <div class="report-name">${report}</div>
    </div>
    <nav>
      <div class="nav-section">Meta - Weekly</div>
      <a href="#" class="nav-link active" data-tab="summary">Weekly Summary</a>
      <a href="#" class="nav-link" data-tab="board">Movement Board</a>
      <a href="#" class="nav-link" data-tab="map">Movement Map</a>
      <div class="nav-section">Meta - Monthly</div>
      <a href="#" class="nav-link" data-tab="powerlaw">Ad Power Law</a>
      <a href="#" class="nav-link" data-tab="production">Ad Production</a>${scaleCutNavHTML()}
      <a href="#" class="nav-link" data-tab="decay">Ad Decay</a>
      <a href="#" class="nav-link" data-tab="age">Ad Age</a>
      <a href="#" class="nav-link" data-tab="creative">Creative Effectiveness</a>
      ${ttNav}
      ${liNav}${rdNav}
    </nav>
    <div class="sidebar-footer">${footerHTML}</div>
  </div>

  <div id="content">
    <div class="page-header">
      <h1 id="page-title">Weekly Summary</h1>
      <div class="header-right">
        <span class="last-updated" id="last-updated">Loading&hellip;</span>
        <button class="refresh-btn" id="refresh-btn">&circlearrowleft; Refresh</button>
      </div>
    </div>

    <!-- Global controls: group filters (all tabs) + weekly-only controls -->
    <div class="controls-bar" id="controls-bar" style="display:none;">
      <div id="ctrl-groups" class="ctrl-groups"></div>${scaleCutControlsHTML()}
      <div id="ctrl-scope" class="ctrl-groups">
        <div class="ctrl"><label>Search ad</label><input type="search" id="ctrl-adsearch" class="ctrl-search" placeholder="Ad or campaign name&hellip;" autocomplete="off" /></div>
        <div class="ctrl"><label>Ad status</label><select id="ctrl-status"><option value="all" selected>All ads</option><option value="active">Active only</option></select></div>
        ${zeroSpendFilterEnabled() ? `<div class="ctrl"><label>Zero spend ads</label><select id="ctrl-zerospend"><option value="show" selected>Show</option><option value="hide">Hide</option></select></div>` : ''}
        ${stateFilterEnabled() ? `<div class="ctrl"><label>Ad state</label><select id="ctrl-state">${stateFilterOptionsHTML()}</select></div>` : ''}
      </div>
      <div id="weekly-controls" class="weekly-controls">
        <div class="ctrl"><label>Window length</label>
          <select id="ctrl-length"><option value="7" selected>7 days</option><option value="14">14 days</option><option value="28">28 days</option></select>
        </div>
        <div class="ctrl"><label>Current window ends</label><input type="date" id="ctrl-enddate" /></div>
        <div class="ctrl"><label>Efficiency metric</label>
          <select id="ctrl-metric">${metricOptions}</select>
        </div>
        <div class="ctrl"><label>Noise floor</label>
          <div class="seg" id="ctrl-floor"><button data-floor="cpaMult">${floorMult.btn}</button><button data-floor="fixed" class="active">Fixed spend</button><button data-floor="conv">Min conv.</button></div>
        </div>
        <div class="floor-inputs">
          <div id="floor-cpaMult"><label>${floorMult.label}</label><div style="display:flex;gap:6px;"><input type="number" id="ctrl-targetcpa" value="70" min="0" step="1" title="${floorMult.title}" /><input type="number" id="ctrl-mult" value="3" min="0" step="0.5" title="Multiple" style="width:56px;" /></div></div>
          <div id="floor-fixed" class="show"><label>Min spend ($)</label><input type="number" id="ctrl-fixedspend" value="1" min="0" step="50" /></div>
          <div id="floor-conv"><label>Min conversions</label><input type="number" id="ctrl-minconv" value="3" min="0" step="1" /></div>
        </div>
      </div>
    </div>

${ttControls}
${liControls}${rdControls}

        <!-- WEEKLY: SUMMARY -->
    <div class="tab-panel active" id="tab-summary">
      ${howToNote('summary')}
      <div class="insight-box"><strong>What this answers:</strong> how the account moved this window versus the previous equal-length window, and <em>why</em> &mdash; was the change driven by the creatives themselves getting better or worse (efficiency), or by budget shifting between ads and ads entering/leaving (mix &amp; flow)?</div>
      <div class="window-note" id="summary-window-note"></div>
      <div id="summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="summary-body" style="display:none;">
        <div id="summary-revenue-guard"></div>
        <div class="scorecard-grid" id="summary-scorecards"></div>
        <div class="chart-card">
          <h3>Blended Metric Decomposition &mdash; Prior &rarr; Current</h3>
          <div class="legend-row"><span class="li"><span class="dot" style="background:var(--good)"></span> Improves the metric</span><span class="li"><span class="dot" style="background:var(--bad)"></span> Worsens the metric</span></div>
          <div class="chart-wrapper" style="height:360px;"><canvas id="decomp-chart"></canvas></div>
          <div class="window-note" id="decomp-note" style="margin-top:12px;"></div>
        </div>
      </div>
    </div>

    <!-- WEEKLY: BOARD -->
    <div class="tab-panel" id="tab-board">
      ${howToNote('board')}
      <div class="insight-box"><strong>Movement Board:</strong> every ad that cleared the noise floor in either window, current vs previous side by side, tagged by what it did. Sorted by current spend. Low-volume ads are filtered out so you are not chasing ratio noise.</div>
      <div class="window-note" id="board-window-note"></div>
      <div class="legend-row" id="board-legend"></div>
      <div class="table-card">
        <h3 id="board-title">Ad Movement</h3>
        <div class="table-scroll">
          <div id="board-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="board-table" style="display:none;">
            <thead><tr><th>Ad</th><th>State</th><th class="num">Spend</th><th class="num">&Delta; Spend</th><th class="num" id="board-m-head">Metric</th><th class="num">&Delta; Metric</th><th class="num">Conv.</th><th class="num">Impr.</th><th class="num">Hold %</th><th class="num">Compl. %</th><th>Preview</th></tr></thead>
            <tbody id="board-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- WEEKLY: MAP -->
    <div class="tab-panel" id="tab-map">
      ${howToNote('map')}
      <div class="insight-box"><strong>Movement Map:</strong> each qualifying ad plotted by current spend (x, how much it carries) against how its efficiency changed versus the prior window (y, up = better). Bubble size = current spend. Heroes sit top-right, drags bottom-right.</div>
      <div class="window-note" id="map-window-note"></div>
      <div class="chart-card"><h3>Spend vs Efficiency Change</h3>${mapLensHTML()}
        <div id="map-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="map-wrapper" style="display:none; height:440px;"><canvas id="map-chart"></canvas></div>
      </div>
    </div>

    <!-- MONTHLY: AD POWER LAW -->
    <div class="tab-panel" id="tab-powerlaw">
      ${howToNote('powerlaw')}
      <div class="insight-box"><strong>Ad Power Law:</strong> A small number of ads drive the majority of spend. This view ranks every ad by its share of total spend in the last 90 days, with a rolling cumulative line to visualise concentration. A steep drop-off early in the chart confirms the power law effect &mdash; your top ads are pulling most of the weight.</div>
      <div class="chart-card"><h3>Spend Concentration &mdash; % of Total &amp; Cumulative</h3>
        <div id="powerlaw-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="powerlaw-chart-wrapper" style="display:none; min-height:320px;"><canvas id="powerlaw-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Spend Ranking &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="powerlaw-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="powerlaw-table" style="display:none;">
            <thead><tr><th>#</th><th>Campaign</th><th>Adset</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend</th><th>Spend %</th><th>Rolling %</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="powerlaw-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- MONTHLY: AD PRODUCTION -->
    <div class="tab-panel" id="tab-production">
      ${howToNote('production')}
      <div class="insight-box"><strong>Why it's important:</strong> This chart measures the number of ads launched and the percentage of those that become "hits" (spending more than <span id="prod-hit-spend">${fmt$(HR_SPEND)}</span> lifetime).<br/><br/><strong>How to interpret it:</strong> Aim for a hit rate of 10&ndash;15%. A lower hit rate suggests a need for better ad quality, while a much higher hit rate might indicate you're not testing enough variety.<br/><br/><strong>Thresholds:</strong>
        <div class="benchmark" id="prod-benchmark">${prodBenchmark}</div>
      </div>
      <div class="threshold-controls" id="prod-threshold-controls">
        <div class="tc-header">
          <strong>Adjust thresholds</strong>
          <span class="tc-note">Tune the classification bands for this session. Reset restores the client defaults; a page reload also reverts.</span>
        </div>
        <div class="tc-grid">${prodThresholdFieldsHTML()}</div>
        <div class="tc-actions">
          <button class="tc-apply" id="th-apply">Apply thresholds</button>
          <button class="tc-reset" id="th-reset">Reset to defaults</button>
        </div>
      </div>
      <div id="production-revenue-guard"></div>
      <div id="production-scorecards-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
      <div id="production-scorecards" style="display:none;">
        <div class="scorecard-grid">
          <div class="scorecard"><div class="scorecard-label">Ads Produced</div><div class="scorecard-value" id="sc-ads-produced">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Runs</div><div class="scorecard-value" id="sc-home-runs">&ndash;</div></div>
          <div class="scorecard highlight"><div class="scorecard-label"${metricDefAttr('home run')}>Home Run Rate</div><div class="scorecard-value" id="sc-hr-rate">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base</div><div class="scorecard-value" id="sc-on-base">&ndash;</div></div>
          <div class="scorecard"><div class="scorecard-label"${metricDefAttr('on base')}>On Base Rate</div><div class="scorecard-value" id="sc-ob-rate">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Outs</div><div class="scorecard-value" id="sc-strike-outs">&ndash;</div></div>
          <div class="scorecard warn"><div class="scorecard-label"${metricDefAttr('strike out')}>Strike Out Rate</div><div class="scorecard-value" id="sc-so-rate">&ndash;</div></div>
        </div>
      </div>
      <div class="two-col">
        <div class="chart-card" style="margin-bottom:0;"><h3>Lifetime Spend vs ${targetMetricDef().label} &mdash; All Ads</h3>
          <div class="threshold-legend" id="prod-threshold-legend">${prodThresholdLegendHTML()}</div>
          <div id="scatter-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="scatter-wrapper" style="display:none; height:320px;"><canvas id="scatter-chart"></canvas></div>
        </div>
        <div class="chart-card" style="margin-bottom:0;"><h3>Ads Launched &amp; Hit Rates by Month</h3>
          <div id="production-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <div class="chart-wrapper" id="production-chart-wrapper" style="display:none; height:320px;"><canvas id="production-chart"></canvas></div>
        </div>
      </div>
      <div class="table-card" style="margin-top:20px;"><h3>Monthly Production Summary</h3>
        <div class="table-scroll">
          <div id="production-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="production-table" style="display:none;">
            <thead><tr><th>Launch Month</th><th>Spend</th><th>Ads Launched</th><th>Home Runs</th><th>HR Rate</th><th>On Base</th><th>OB Rate</th><th>${targetMetricDef().label}</th><th>Conversions</th><th>Strike Outs</th><th>SO Rate</th></tr></thead>
            <tbody id="production-table-body"></tbody>
          </table>
        </div>
      </div>
      <div class="table-card"><h3>Ad-Level Classification</h3>
        <div class="table-scroll">
          <div id="scatter-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="scatter-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th>Adset</th><th>Launch Date</th><th>Lifetime Spend</th><th>Lifetime ${targetMetricDef().label}</th><th>Conversions</th><th class="num">Hold %</th><th class="num">Compl. %</th><th class="num">Out CTR</th><th>Preview</th><th>Classification</th><th>Creative Score</th></tr></thead>
            <tbody id="scatter-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>
${scaleCutPanelHTML()}
    <!-- MONTHLY: AD DECAY -->
    <div class="tab-panel" id="tab-decay">
      ${howToNote('decay')}
      <div class="insight-box"><strong>Why it's important:</strong> This chart tracks how long it takes for ads launched in a specific month (cohorts) to churn. It helps in projecting future ad needs by understanding the churn rate of existing creatives.<br/><br/><strong>How to interpret it:</strong> Look at each month's cohort to see the decline in spend over time. This helps in forecasting the volume of new ads required to maintain or scale the total spend level.</div>
      <div class="table-card" style="margin-bottom:20px;"><h3>Cohort Summary</h3>
        <div class="table-scroll">
          <div id="decay-summary-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="decay-summary-table" style="display:none;">
            <thead><tr><th>Launch Month</th><th>Ads Launched</th><th>Avg Days Running</th><th>Spend</th><th>${targetMetricDef().label}</th></tr></thead>
            <tbody id="decay-summary-body"></tbody>
          </table>
        </div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort &mdash; Absolute ($)</h3>
        <div id="decay-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="decay-chart-wrapper" style="display:none;"><canvas id="decay-chart"></canvas></div>
      </div>
      <div class="chart-card"><h3>Ad Spend by Cohort &mdash; % Share</h3>
        <div id="decay-pct-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="decay-pct-wrapper" style="display:none;"><canvas id="decay-pct-chart"></canvas></div>
      </div>
    </div>

    <!-- MONTHLY: AD AGE -->
    <div class="tab-panel" id="tab-age">
      ${howToNote('age')}
      <div class="insight-box"><strong>Why it's important:</strong> This chart shows the age distribution of creatives contributing to the daily spend. It highlights how much of the performance is driven by new ads versus long-standing winners.<br/><br/><strong>How to interpret it:</strong> A high reliance on older ads (&gt;90 days) indicates a need for more frequent and effective testing. Conversely, a healthy mix shows that the creative testing process is successfully identifying new winners.<br/><br/><strong>Healthy Mix:</strong>
        <div class="benchmark"><span class="bm-item"><strong>0&ndash;14 Days:</strong> 10&ndash;20%</span><span class="bm-item"><strong>15&ndash;90 Days:</strong> 20&ndash;40%</span><span class="bm-item"><strong>90+ Days:</strong> 40&ndash;50%</span></div>
      </div>
      <div class="chart-card"><h3>Daily Spend by Creative Age (%)</h3>
        <div id="age-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="age-chart-wrapper" style="display:none;"><canvas id="age-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Ad Library &mdash; Sorted by Spend</h3>
        <div class="table-scroll">
          <div id="age-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="age-table" style="display:none;">
            <thead><tr><th>Campaign</th><th>Adset</th><th>Ad</th><th>Launch Date</th><th>Last Spend</th><th>Preview</th><th>Spend &darr;</th><th>${targetMetricDef().label}</th><th>Conversions</th></tr></thead>
            <tbody id="age-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- MONTHLY: CREATIVE EFFECTIVENESS -->
    <div class="tab-panel" id="tab-creative">
      ${howToNote('creative')}
      <div class="insight-box"><strong>Creative Effectiveness:</strong> performance beyond ${targetMetricDef().label} &mdash; how well each creative holds attention. <strong>Hold rate</strong> is the share of impressions that watched 15 seconds; <strong>completion</strong> watched to the end; the <strong>retention curve</strong> (25 &rarr; 100%) shows where viewers drop off. Hover any ad to see its creative and curve. Rates cover the last 90 days; non-video ads show &ndash;.</div>
      <div class="chart-card"><h3>Average Video Retention Curve &mdash; % of Impressions Reaching Each Quartile</h3>
        <div id="creative-chart-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
        <div class="chart-wrapper" id="creative-chart-wrapper" style="display:none; height:320px;"><canvas id="creative-chart"></canvas></div>
      </div>
      <div class="table-card"><h3>Creative Effectiveness by Ad &mdash; Last 90 Days</h3>
        <div class="table-scroll">
          <div id="creative-table-loading" class="loading"><div class="spinner"></div>Loading&hellip;</div>
          <table id="creative-table" style="display:none;">
            <thead><tr><th>Ad</th><th>Campaign</th><th class="num">Spend</th><th class="num">Impr.</th><th class="num">Hold %</th><th class="num">Compl. %</th><th class="num">25%</th><th class="num">50%</th><th class="num">75%</th><th class="num">100%</th><th class="num">CTR</th><th class="num">Out CTR</th><th>Preview</th><th>Creative Score</th></tr></thead>
            <tbody id="creative-table-body"></tbody>
          </table>
        </div>
      </div>
    </div>

  ${ttPanels}

  ${liPanels}${rdPanels}

  </div>`;
  /* Apply theme overrides on the document root (:root), not #app. CSS still
   * cascades (root is an ancestor of everything), AND the chart code's getCSS()
   * reads via getComputedStyle(document.documentElement) — so canvas colours like
   * the decomposition bars (getCSS('--young-blood')) pick up the theme too. */
  const _f10Theme = f10ThemeVars(branding);
  if (_f10Theme) document.documentElement.style.cssText += ';' + _f10Theme;
  initTableSorting();
  f10WireNavDispatcher();

  if (window.F10A) {
    F10A.init({ client: client, dashboardType: 'creative' });
    F10A.track('dashboard_loaded', { report: report });
  }

  if (hasTikTok && typeof initTikTok === 'function') initTikTok();
  /* LinkedIn section (config-gated, same shape as TikTok): f10-linkedin.js only
   * defines initLinkedIn when a LINKEDIN config exists, so a Meta-only or
   * Meta+TikTok dashboard that still loads the script is untouched. */
  if (hasLinkedIn && typeof initLinkedIn === 'function') initLinkedIn();
  /* Reddit section (config-gated): f10-reddit.js only defines initReddit when a REDDIT
   * config with a TABLE exists, so every dashboard without one is untouched. */
  if (hasReddit && typeof initReddit === 'function') initReddit();
  /* YouTube video tab (config-gated): f10-youtube.js only defines initYouTube when the
   * dashboard has a YOUTUBE config with a TABLE, so every other dashboard is untouched.
   * It registers synchronously through f10RegisterModuleTab, so its nav group sits
   * after the channel groups and before any probe-registered tab. */
  if (typeof initYouTube === 'function') initYouTube();
  /* Competitor tab visibility is probe-driven (US-003): f10-competitors.js runs a
   * cheap existence probe and registers its own nav entry + panel only when the
   * client has competitor rows — so this call is unconditional. */
  if (typeof initCompetitors === 'function') initCompetitors();
  /* Component Scale tab (US-004): probe-driven, self-registering. It injects its own
   * nav link + panel only when the client has a component_performance mart, so this
   * call is unconditional - the probe decides whether the tab exists. */
  if (typeof initComponents === 'function') initComponents();
  /* Creative Review tab (US-007): probe-gated and live-path safe, self-registering. It
   * short-circuits to a zero-trace no-op unless the dashboard carries a REVIEW config
   * (no live client dashboard does) AND the client has review data, so this call is
   * unconditional - the config + probe gates decide whether the tab exists. f10-review.js
   * also self-boots on DOMContentLoaded behind an idempotent guard, so this call is safe
   * whether or not the module script is present. */
  if (typeof initReview === 'function') initReview();
}
