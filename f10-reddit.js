/**
 * f10-reddit.js - F10 Creative Dashboard Reddit section (config-gated)
 * Load via: <script src="https://cdn.jsdelivr.net/gh/fourteen10-advertising/f10-creative-dashboard-components@TAG/f10-reddit.js"></script>
 *
 * Must be loaded AFTER f10-utils.js, f10-weekly.js, f10-monthly.js and f10-layout.js.
 *
 * This module is a NO-OP unless the dashboard defines a REDDIT config object
 * BEFORE the scripts load, so every existing dashboard without one is unaffected:
 *
 *   const REDDIT = {
 *     DATASET:     'fastcover_marts',        // optional; defaults to the Meta DATASET
 *     TABLE:       'reddit_creative_reporting',
 *     CONV_EXPR:   'conversions',            // optional; defaults to 'conversions'
 *     REVENUE_EXPR:'revenue',                // optional; ROAS mode only, defaults to REVENUE_EXPR
 *     THRESHOLDS:  { HR_SPEND: 4000, HR_CPA: 90, ... }, // optional Ad Production bands
 *     AGE_BUCKET_EXPR: '...',                // optional; raw SQL returning one of the three age labels
 *   };
 *
 * The section is metric-aware: Reddit grades on CPA, and when TARGET_METRIC='roas' the
 * dropdown, Ad Production classification, scatter, tables and copy all switch to
 * ROAS, reading the gated REVENUE_EXPR column (never raw conversion_value) and
 * classifying against the ROAS bands HR_ROAS/OB_ROAS/SO_ROAS (defaults 4/2/1)
 * with the same floor/ceiling polarity as the Meta engine. As on Meta, a mart
 * with no gated revenue column trips the US-010 revenue-integrity guard rather
 * than showing a misleading 0.0x. TARGET_METRIC unset (CPA) is the default.
 *
 * It renders its own "Reddit" nav section + panels (built by f10-layout.js) and
 * queries the Reddit mart `{DATASET}.reddit_creative_reporting` with the Reddit metric
 * profile: a 3s hook (thumbstop) and a 5s hold rate. It reuses the pure
 * helpers in f10-utils.js (classify, metricValue, creativeRates, renderPagedTable,
 * formatters, retentionSparkline) and keeps entirely separate state + DOM ids
 * (rd-*) so it never collides with the Meta engine.
 *
 * Entrypoint: f10-layout.js calls initReddit() during boot when REDDIT exists.
 */
(function () {
  if (typeof REDDIT === 'undefined' || !REDDIT || !REDDIT.TABLE) return; // no config, no Reddit section

  const PROFILE   = PLATFORM_PROFILES.reddit;
  const rdDataset = () => (REDDIT.DATASET || (typeof DATASET !== 'undefined' ? DATASET : ''));
  const rdTable   = () => `\`${PROJECT}.${rdDataset()}.${REDDIT.TABLE}\``;
  const rdConv    = () => (REDDIT.CONV_EXPR || 'conversions');
  /* Gated revenue column for ROAS mode. Defaults to the same REVENUE_EXPR the Meta
   * engine uses (default 'revenue'); override per-mart with REDDIT.REVENUE_EXPR.
   * Referenced ONLY in ROAS mode, so CPA-mode Reddit marts are never queried for a
   * revenue column. Never sum raw conversion_value (hard policy). */
  const rdRevExpr = () => (REDDIT.REVENUE_EXPR || (typeof revenueExpr === 'function' ? revenueExpr() : 'revenue'));
  const rdIsRoas  = () => (typeof targetMetric === 'function') && targetMetric() === 'roas';
  /* Decimal places for the lifetime metric column (CPA and ROAS both use 2). */
  const rdMetricDp = () => 2;

  /* Ad Age bucketing
   * Meta's Ad Age tab reads a PRECOMPUTED `creative_age` label column off the Meta
   * mart. The Reddit mart publishes a creative_age column, but its label set is not
   * guaranteed to match the three buckets below, so the bucket is DERIVED in SQL from
   * days-since-launch (date_start minus the per-ad lifetime min_date), the same way the
   * TikTok and LinkedIn sections do it.
   *
   * REDDIT.AGE_BUCKET_EXPR overrides it with a raw SQL expression that must evaluate
   * to one of the three bucket labels below (the labels carry an en dash in their
   * range, so they are written as unicode escapes here to match AGE_COLORS in
   * f10-utils.js exactly). The expression is pasted verbatim from trusted dashboard
   * config and is evaluated against the mart, so it may name any column that mart has. */
  const RD_AGE_DAYS = 'DATE_DIFF(date_start, min_date, DAY)';
  const RD_AGE_BUCKETS = ['0\u201314 Days', '15\u201390 Days', '90+ Days'];
  const rdAgeBucketSQL = () => {
    const ov = REDDIT.AGE_BUCKET_EXPR;
    if (typeof ov === 'string' && ov.trim()) return ov.trim();
    return `CASE WHEN ${RD_AGE_DAYS} <= 14 THEN '${RD_AGE_BUCKETS[0]}'`
         + ` WHEN ${RD_AGE_DAYS} <= 90 THEN '${RD_AGE_BUCKETS[1]}'`
         + ` ELSE '${RD_AGE_BUCKETS[2]}' END`;
  };
  const RD_TH = Object.assign(
    { HR_SPEND: 5000, HR_CPA: 70, OB_SPEND: 1000, OB_CPA: 100, SO_SPEND: 500, SO_CPA: 140, HR_ROAS: 4, OB_ROAS: 2, SO_ROAS: 1 },
    REDDIT.THRESHOLDS || {}
  );
  /* Metric-aware SQL fragments built from the Reddit thresholds (RD_TH). The
   * shared helpers in f10-utils.js embed the GLOBAL thresholds, so Reddit needs its
   * own. rdLifetimeMetricSQL mirrors lifetimeMetricSQL (CPA = spend/conv,
   * ROAS = gated revenue/spend); rdClassificationCaseSQL mirrors
   * classificationCaseSQL's polarity rules but against RD_TH. */
  const rdLifetimeMetricSQL = (spendExpr, convExpr) => rdIsRoas()
    ? `SAFE_DIVIDE(SUM(${rdRevExpr()}), NULLIF(${spendExpr}, 0))`
    : `SAFE_DIVIDE(${spendExpr}, NULLIF(${convExpr}, 0))`;
  const rdLifetimeMetricCol = () => rdIsRoas() ? 'lifetime_roas' : 'lifetime_cpa';
  /* Mirrors classificationCaseSQL against RD_TH, including FULL_COVERAGE_TIERS.
   * It has to honour the same flag: the tab's chart buckets come from the shared
   * classificationTiers(), so a Reddit CASE still emitting 'Unclassified' while
   * the flag was on would produce a tier with no bucket to land in. */
  function rdClassificationCaseSQL(spendCol, metricCol){
    const roas = rdIsRoas();
    const hr = roas
      ? `WHEN ${spendCol} >= ${RD_TH.HR_SPEND} AND ${metricCol} > ${RD_TH.HR_ROAS} THEN 'Home Run'`
      : `WHEN ${spendCol} >= ${RD_TH.HR_SPEND} AND ${metricCol} > 0 AND ${metricCol} < ${RD_TH.HR_CPA} THEN 'Home Run'`;
    const ob = roas
      ? `WHEN ${spendCol} >= ${RD_TH.OB_SPEND} AND ${metricCol} > ${RD_TH.OB_ROAS} THEN 'On Base'`
      : `WHEN ${spendCol} >= ${RD_TH.OB_SPEND} AND ${metricCol} > 0 AND ${metricCol} < ${RD_TH.OB_CPA} THEN 'On Base'`;
    if (typeof fullCoverageTiers === 'function' && fullCoverageTiers()){
      return `CASE ${hr} ${ob}`
           + ` WHEN ${spendCol} >= ${RD_TH.SO_SPEND} THEN 'Strike Out'`
           + ` WHEN ${spendCol} > 0 THEN 'Testing'`
           + ` ELSE 'Zero Spend' END`;
    }
    const so = roas
      ? `WHEN ${spendCol} >= ${RD_TH.SO_SPEND} AND ${metricCol} < ${RD_TH.SO_ROAS} THEN 'Strike Out'`
      : `WHEN ${spendCol} >= ${RD_TH.SO_SPEND} AND ${metricCol} > ${RD_TH.SO_CPA} THEN 'Strike Out'`;
    return `CASE ${hr} ${ob} ${so} ELSE 'Unclassified' END`;
  }

  /* Creative Score inputs for the Reddit mart. The shared creativeScoreSQL
   * emitter (f10-utils.js) is metric-aware and platform-agnostic; Reddit supplies
   * its own rate column expressions via the reddit PROFILE gates. Reddit has a real
   * 3s thumbstop hook, so hookExpr is present. Rates are a
   * percent of impressions (0..100) to match creativeRates(); hasVideo gates on
   * video_started; activeDays reads the per-ad active_days column. The score
   * anchors to the GLOBAL HR/OB/SO bands (which the helper embeds). The Production and
   * Creative Effectiveness tabs pass THESE SAME opts, so a given ad+window scores the
   * same on both. */
  function rdScoreOpts(){
    return {
      hookExpr:       'SAFE_DIVIDE(video_watched_3s, NULLIF(impressions, 0)) * 100',
      holdExpr:       'SAFE_DIVIDE(video_watched_5s, NULLIF(impressions, 0)) * 100',
      ctrExpr:        'SAFE_DIVIDE(clicks, NULLIF(impressions, 0)) * 100',
      completionExpr: 'SAFE_DIVIDE(video_p100, NULLIF(impressions, 0)) * 100',
      hasVideoExpr:   'video_started > 0',
      activeDaysExpr: 'active_days',
      /* Quality ceilings (rates as a percent of impressions). These are the TikTok
         values carried over as a starting point: they have NOT been validated against
         live Reddit data yet, so retune once a client mart is live. */
      qualityCeil:    { hook: 11, hold: 1.9, ctr: 0.4, completion: 0.3 },
    };
  }


  /* Full eight-tab parity with the Meta engine. Order mirrors the Meta sidebar:
   * Weekly (Summary, Board, Map) then Monthly (Power Law, Production, Decay, Age,
   * Creative Effectiveness). */
  const RD_TABS = ['rd-summary', 'rd-board', 'rd-map', 'rd-powerlaw', 'rd-production', 'rd-decay', 'rd-age', 'rd-creative'];
  const rdTitles = {
    'rd-summary':    'Reddit · Weekly Summary',
    'rd-board':      'Reddit · Movement Board',
    'rd-map':        'Reddit · Movement Map',
    'rd-powerlaw':   'Reddit · Ad Power Law',
    'rd-production': 'Reddit · Ad Production',
    'rd-decay':      'Reddit · Ad Decay',
    'rd-age':        'Reddit · Ad Age',
    'rd-creative':   'Reddit · Creative Effectiveness',
  };
  /* The Movement Map is fed by the SAME per-window `movers` array the Summary and
   * Board already compute, so it is a weekly tab: it needs no query of its own and
   * re-renders with the weekly controls. */
  const rdIsWeekly = (t) => t === 'rd-summary' || t === 'rd-board' || t === 'rd-map';

  let RD_WIN = null, RD_MAXDATE = null, rdCharts = {}, rdActive = null, rdLoaded = {};

  /* ── Data fetching ── */

  const rdMaxDateSQL = () => `SELECT FORMAT_DATE('%Y-%m-%d', MAX(date_start)) AS max_date FROM ${rdTable()}`;

  async function rdFetchMaxDate() {
    const rows = await runQuery(rdMaxDateSQL());
    return rows && rows[0] ? bqStr(rows[0].max_date) : null;
  }

  function rdControls() {
    const length = parseInt((document.getElementById('rd-ctrl-length') || {}).value || '7', 10);
    const end = (document.getElementById('rd-ctrl-enddate') || {}).value || RD_MAXDATE;
    const metricKey = (document.getElementById('rd-ctrl-metric') || {}).value || (rdIsRoas() ? 'ROAS' : 'CPA');
    const minSpend = Number((document.getElementById('rd-ctrl-minspend') || {}).value) || 0;
    return { length, end, metricKey, metric: METRICS[metricKey], floorMode: 'fixed', fixedSpend: minSpend };
  }

  /* Pure SQL builder for the three weekly tabs (Summary, Board, Map). Split out from
   * the fetch so the shape can be asserted without a network call. */
  function rdWindowsSQL(curStart, curEnd, priStart, priEnd) {
    const inCur = `date_start BETWEEN '${curStart}' AND '${curEnd}'`;
    const inPri = `date_start BETWEEN '${priStart}' AND '${priEnd}'`;
    /* Windowed revenue is SELECTed ONLY in ROAS mode - a CPA-mode Reddit mart has
     * no gated revenue column and the query would error. Mirrors f10-weekly.js. */
    const revSel = rdIsRoas()
      ? `,
        SUM(IF(${inCur}, ${rdRevExpr()}, 0))     AS cur_revenue,
        SUM(IF(${inPri}, ${rdRevExpr()}, 0))     AS pri_revenue`
      : '';
    const sql = `
      SELECT ad_id,
        ANY_VALUE(ad_name)       AS ad_name,
        ANY_VALUE(campaign_name) AS campaign_name,
        ANY_VALUE(adgroup_name)  AS adgroup_name,
        ANY_VALUE(creative_link) AS creative_link,
        SUM(IF(${inCur}, spend, 0))              AS cur_spend,
        SUM(IF(${inCur}, impressions, 0))        AS cur_impressions,
        SUM(IF(${inCur}, clicks, 0))             AS cur_clicks,
        SUM(IF(${inCur}, ${rdConv()}, 0))        AS cur_conv,
        SUM(IF(${inCur}, video_watched_3s, 0))   AS cur_hook,
        SUM(IF(${inCur}, video_watched_5s, 0))   AS cur_hold,
        SUM(IF(${inCur}, video_p100, 0))   AS cur_p100,
        SUM(IF(${inCur}, video_started, 0)) AS cur_plays,
        SUM(IF(${inPri}, spend, 0))              AS pri_spend,
        SUM(IF(${inPri}, impressions, 0))        AS pri_impressions,
        SUM(IF(${inPri}, clicks, 0))             AS pri_clicks,
        SUM(IF(${inPri}, ${rdConv()}, 0))        AS pri_conv,
        SUM(IF(${inPri}, video_watched_3s, 0))   AS pri_hook${revSel}
      FROM ${rdTable()}
      WHERE date_start BETWEEN '${priStart}' AND '${curEnd}'
      GROUP BY ad_id
      HAVING cur_spend > 0 OR pri_spend > 0`;
    return sql;
  }

  async function rdFetchWindows(c) {
    const curStart = isoOffset(c.end, -(c.length - 1)), curEnd = c.end;
    const priEnd = isoOffset(curStart, -1), priStart = isoOffset(priEnd, -(c.length - 1));
    const rows = await runQuery(rdWindowsSQL(curStart, curEnd, priStart, priEnd));
    const ads = {};
    rows.forEach((r) => {
      const cs = Number(r.cur_spend) || 0, ps = Number(r.pri_spend) || 0;
      ads[r.ad_id] = {
        ad_id: r.ad_id, ad_name: r.ad_name, campaign_name: r.campaign_name,
        adset_name: r.adgroup_name, creative_link: r.creative_link,
        cur: {
          spend: cs, impressions: Number(r.cur_impressions) || 0, clicks: Number(r.cur_clicks) || 0,
          conv: Number(r.cur_conv) || 0, conv_cost_num: cs, revenue: Number(r.cur_revenue) || 0,
          video_watched_3s: Number(r.cur_hook) || 0, video_watched_5s: Number(r.cur_hold) || 0,
          video_p100: Number(r.cur_p100) || 0, video_started: Number(r.cur_plays) || 0,
        },
        pri: { spend: ps, impressions: Number(r.pri_impressions) || 0, clicks: Number(r.pri_clicks) || 0, conv: Number(r.pri_conv) || 0, conv_cost_num: ps, revenue: Number(r.pri_revenue) || 0, video_watched_3s: Number(r.pri_hook) || 0 },
      };
    });
    return { ads, curStart, curEnd, priStart, priEnd };
  }

  /* ── Load + render orchestration (weekly) ── */

  /* Null-safe show/hide. The shared showEl/hideEl throw on a missing id, which is
   * fine for the panels that always exist; the tabs added for Meta parity render
   * into ids a partially-stubbed DOM may not carry, so they go through these. */
  const rdShow = (id) => { const el = document.getElementById(id); if (el) el.style.display = ''; };
  const rdHide = (id) => { const el = document.getElementById(id); if (el) el.style.display = 'none'; };
  const rdSetTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

  async function rdLoadWindows() {
    try {
      showEl('rd-summary-loading'); hideEl('rd-summary-body');
      showEl('rd-board-loading');   hideEl('rd-board-table');
      rdShow('rd-map-loading');     rdHide('rd-map-wrapper');
      RD_WIN = await rdFetchWindows(rdControls());
      rdRenderWeekly();
    } catch (err) {
      console.error('Reddit weekly error:', err);
      const el = document.getElementById('rd-summary-loading'); if (el) el.innerHTML = 'Error loading data: ' + err.message;
    }
  }

  function rdRenderWeekly() {
    if (!RD_WIN) return;
    const c = rdControls();
    const classified = Object.values(RD_WIN.ads).map((a) => classify(a, c));
    const movers = classified.filter((a) => a.qCur || a.qPri);
    const windowTxt = `Current: ${fmtDate(RD_WIN.curStart)} - ${fmtDate(RD_WIN.curEnd)} vs Prior: ${fmtDate(RD_WIN.priStart)} - ${fmtDate(RD_WIN.priEnd)} · Metric: ${c.metric.label} · ${movers.length} ads cleared the floor`;
    ['rd-summary-window-note', 'rd-board-window-note', 'rd-map-window-note'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = windowTxt; });
    rdRenderSummary(adSearchFilter(classified, (a) => adSearchKey(a.ad_name, a.campaign_name)), c);
    /* With a search, the board takes every ad so a match below the noise floor
     * still shows (matches the Meta board). */
    rdRenderBoard(adSearchTerm ? classified : movers, c);
    /* The Map reads the SAME movers array the Board just rendered - one window
     * fetch feeds all three weekly tabs, exactly as the Meta engine does. */
    rdRenderMap(movers, c);
    const lu = document.getElementById('last-updated'); if (lu) lu.textContent = 'Updated ' + new Date().toLocaleTimeString('en-AU');
  }

  function rdRenderSummary(all, c) {
    const m = c.metric;
    const tot = { cur: emptyAgg(), pri: emptyAgg() };
    let curImpr = 0, curHook = 0, curHold = 0, priImpr = 0, priHook = 0, priHold = 0;
    all.forEach((a) => {
      ['spend', 'impressions', 'clicks', 'conv', 'conv_cost_num', 'revenue'].forEach((k) => { tot.cur[k] += a.cur[k]; tot.pri[k] += a.pri[k]; });
      curImpr += a.cur.impressions; curHook += a.cur.video_watched_3s || 0; curHold += a.cur.video_watched_5s || 0;
      tot.cur.video_watched_3s = (tot.cur.video_watched_3s || 0) + (a.cur.video_watched_3s || 0);
      tot.pri.video_watched_3s = (tot.pri.video_watched_3s || 0) + (a.pri.video_watched_3s || 0);
    });
    const mCur = metricValue(tot.cur, m), mPri = metricValue(tot.pri, m);
    const hookCur = curImpr > 0 ? (curHook / curImpr) * 100 : null;
    const holdCur = curImpr > 0 ? (curHold / curImpr) * 100 : null;

    function deltaHtml(cur, pri, lowerBetter) {
      if (pri === 0 || pri == null) return `<div class="scorecard-delta delta-flat">no prior</div>`;
      const chg = (cur - pri) / pri * 100; const good = lowerBetter ? chg < 0 : chg > 0;
      const cls = Math.abs(chg) < 0.5 ? 'delta-flat' : (good ? 'delta-good' : 'delta-bad');
      const arrow = chg > 0 ? '▲' : (chg < 0 ? '▼' : '■');
      return `<div class="scorecard-delta ${cls}">${arrow} ${Math.abs(chg).toFixed(1)}% vs prior</div>`;
    }

    /* Revenue-integrity guard (US-010): in ROAS mode a window with blended revenue
     * 0 while spend > 0 means the gated revenue column is missing/zeroed - show the
     * warning banner and suppress the confident 0.0x on the blended tile. Always
     * false in CPA mode, so CPA scorecards are byte-for-byte unchanged. */
    const revBroken = (typeof applyRevenueGuard === 'function')
      ? applyRevenueGuard('rd-summary-revenue-guard', windowRevenueBroken(Object.values(RD_WIN.ads)))
      : false;

    const spendCard = { label: 'Spend',       val: fmt$(tot.cur.spend),         d: deltaHtml(tot.cur.spend, tot.pri.spend, false) };
    const convCard  = { label: 'Conversions', val: fmtNum(tot.cur.conv),        d: deltaHtml(tot.cur.conv, tot.pri.conv, false) };
    const imprCard  = { label: 'Impressions', val: fmtNum(tot.cur.impressions), d: deltaHtml(tot.cur.impressions, tot.pri.impressions, false) };
    const blendCard = revBroken
      ? { label: 'Blended ' + m.label, val: '-', d: `<div class="scorecard-delta delta-flat">revenue check needed</div>` }
      : { label: 'Blended ' + m.label, val: fmtMetric(mCur, m), d: deltaHtml(mCur, mPri, m.dir === 'lower') };
    const hookCard  = { label: 'Hook rate (3s)', val: hookCur != null ? fmtPct(hookCur, 2) : '-', d: `<div class="scorecard-delta delta-flat">thumbstop</div>` };
    const holdCard  = { label: 'Hold rate (5s)', val: holdCur != null ? fmtPct(holdCur, 2) : '-', d: `<div class="scorecard-delta delta-flat">attention</div>` };
    /* ROAS leads with the revenue story (Spend, Revenue, blended ROAS, Conversions)
     * then the Reddit attention tiles; CPA keeps the legacy six-card order. */
    const viewsCard = { label: '3s views', val: fmtNum(tot.cur.video_watched_3s || 0), d: deltaHtml(tot.cur.video_watched_3s || 0, tot.pri.video_watched_3s || 0, false) };
    const cards = rdIsRoas()
      ? [ spendCard, { label: 'Revenue', val: fmt$(tot.cur.revenue), d: deltaHtml(tot.cur.revenue, tot.pri.revenue, false) }, blendCard, convCard, hookCard, holdCard ]
      : [ spendCard, convCard, imprCard, blendCard, hookCard, holdCard ];
    document.getElementById('rd-summary-scorecards').innerHTML = cards.map((c2) =>
      `<div class="scorecard"><div class="scorecard-label">${c2.label}</div><div class="scorecard-value">${c2.val}</div>${c2.d}</div>`
    ).join('');

    /* Blended metric decomposition - split the change in the blended metric into
     * the efficiency effect (creatives themselves getting better/worse) vs mix &
     * flow (budget shifting between ads, entrants/exits). Same method as Meta. */
    const denTotPri = tot.pri[m.den]; let efficiency = 0;
    all.forEach((a) => { const dPri = a.pri[m.den], dCur = a.cur[m.den]; if (dPri > 0 && dCur > 0) { const wPri = dPri / denTotPri; const Mp = (a.pri[m.num] / dPri) * m.scale, Mc = (a.cur[m.num] / dCur) * m.scale; efficiency += wPri * (Mc - Mp); } });
    const total = (mCur != null && mPri != null) ? (mCur - mPri) : 0;
    const mixFlow = total - efficiency;
    rdDrawDecomp(mPri || 0, mixFlow, efficiency, mCur || 0, m);
    const lowerBetter = m.dir === 'lower';
    const effWord = (v) => { if (Math.abs(v) < 1e-9) return 'no change'; const worse = lowerBetter ? v > 0 : v < 0; return (worse ? 'worsened' : 'improved') + ' the metric by ' + fmtMetric(Math.abs(v), m); };
    const note = document.getElementById('rd-decomp-note');
    if (note) note.innerHTML = `<strong>Efficiency effect:</strong> creatives themselves ${effWord(efficiency)}. <strong>Mix &amp; flow:</strong> budget reallocation + entrants/exits ${effWord(mixFlow)}. These sum to the total blended ${m.label} change of ${fmtMetric(total, m)}.`;

    hideEl('rd-summary-loading'); showEl('rd-summary-body');
  }

  /* Waterfall: Prior -> (Mix & flow) -> (Efficiency) -> Current, as floating bars.
   * Green when a step improves the metric, red when it worsens it (direction-aware). */
  function rdDrawDecomp(prior, mix, eff, current, m) {
    const lowerBetter = m.dir === 'lower';
    const colorFor = (v) => { const worse = lowerBetter ? v > 0 : v < 0; return worse ? getCSS('--bad') : getCSS('--good'); };
    const after1 = prior + mix;
    const labels = ['Prior', 'Mix & flow', 'Efficiency', 'Current'];
    const ranges = [[0, prior], [Math.min(prior, after1), Math.max(prior, after1)], [Math.min(after1, current), Math.max(after1, current)], [0, current]];
    const colors = [getCSS('--young-blood'), colorFor(mix), colorFor(eff), getCSS('--young-blood')];
    if (rdCharts.decomp) rdCharts.decomp.destroy();
    rdCharts.decomp = new Chart(document.getElementById('rd-decomp-chart'), {
      type: 'bar',
      data: { labels, datasets: [{ data: ranges, backgroundColor: colors, borderColor: colors, borderWidth: 1 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => { const i = ctx.dataIndex; if (i === 0) return 'Prior blended: ' + fmtMetric(prior, m); if (i === 3) return 'Current blended: ' + fmtMetric(current, m); const v = i === 1 ? mix : eff; return labels[i] + ': ' + (v >= 0 ? '+' : '') + fmtMetric(v, m); } } } },
        scales: { y: { title: { display: true, text: m.label, font: { size: 10 } }, ticks: { callback: (v) => m.fmt === 'money' ? '$' + v : v + '%' } } },
      },
    });
  }

  function rdRenderBoard(movers, c) {
    const m = c.metric;
    const head = document.getElementById('rd-board-m-head'); if (head) head.textContent = m.label;
    const order = ['Scaling Winner', 'Fading', 'New Entrant', 'Efficient but Shrinking', 'Dropped Off', 'Steady'];
    const legend = document.getElementById('rd-board-legend');
    if (legend) legend.innerHTML = order.map((s) => `<span class="li"${stateDefAttr(s)}><span class="dot" style="background:${STATE_META[s].color}"></span>${stateLabel(s)}</span>`).join('');
    const rows = movers.slice().sort((a, b) => b.sCur - a.sCur);
    const body = document.getElementById('rd-board-body');
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="11" class="no-data">No ads cleared the spend floor in this window. Lower the floor or widen the window.</td></tr>`;
    } else {
      renderPagedTable('rd-board-body', rows.map((a) => {
        const sm = STATE_META[a.state], sd = a.spendDelta;
        const sdCls = Math.abs(sd) < 1 ? 'delta-flat' : (sd > 0 ? 'delta-good' : 'delta-bad');
        let mdHtml = '-';
        if (a.metricDelta != null) { const worse = m.dir === 'lower' ? a.metricDelta > 0 : a.metricDelta < 0; const cls = Math.abs(a.metricDelta) < 1e-6 ? 'delta-flat' : (worse ? 'delta-bad' : 'delta-good'); mdHtml = `<span class="${cls}">${a.metricDelta > 0 ? '+' : ''}${fmtMetric(a.metricDelta, m)}</span>`; }
        const cr = creativeRates(a.cur, PROFILE); registerAdMetrics(a.ad_id, a.cur, PROFILE);
        return `<tr ${adNameAttr(a.ad_name, a.campaign_name)}>
          <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;" title="${a.ad_name || ''}">${a.ad_name || '-'}<br><span style="color:var(--grey);font-size:10px;">${a.campaign_name || ''}</span></td>
          <td><span class="badge ${sm.cls}"${stateDefAttr(a.state)}>${stateLabel(a.state)}</span></td>
          <td class="num">${fmt$(a.sCur)}</td>
          <td class="num delta-cell ${sdCls}">${sd > 0 ? '+' : ''}${fmt$(sd)}</td>
          <td class="num">${fmtMetric(a.mCur, m)}</td>
          <td class="num delta-cell">${mdHtml}</td>
          <td class="num">${fmtNum(a.cur.conv)}</td>
          <td class="num">${fmtNum(a.cur.impressions)}</td>
          <td class="num">${cr.hook != null ? fmtPct(cr.hook, 2) : '-'}</td>
          <td class="num">${cr.hold != null ? fmtPct(cr.hold, 2) : '-'}</td>
          <td>${a.creative_link ? `<a class="preview-link" data-ad-id="${a.ad_id}" data-platform="reddit" href="${a.creative_link}" target="_blank">View</a>` : '-'}</td>
        </tr>`;
      }));
    }
    const title = document.getElementById('rd-board-title'); if (title) title.textContent = `Ad Movement - ${rows.length} ads`;
    hideEl('rd-board-loading'); showEl('rd-board-table');
  }

  /* ── Movement Map ──
   * Bubble chart of the same qualifying ads the Board lists: x = current-window
   * spend (how much the ad carries), y = % change in the active efficiency metric
   * vs the prior window (up = better), bubble size = current spend, colour = ad
   * state. Mirrors renderMap() in f10-weekly.js; it needs NO query of its own
   * because the movers array is already computed once per window fetch. */
  function rdRenderMap(movers, c) {
    const m = c.metric;
    const pts = movers.filter((a) => a.improvePct != null && a.sCur > 0);
    const byState = {};
    pts.forEach((a) => { (byState[a.state] = byState[a.state] || []).push({ x: a.sCur, y: a.improvePct * 100, r: 0, _spend: a.sCur, _name: a.ad_name, _state: a.state, _key: adSearchKey(a.ad_name, a.campaign_name) }); });
    const maxSpend = Math.max(1, ...pts.map((p) => p.sCur));
    const datasets = Object.entries(byState).map(([s, arr]) => ({
      label: stateLabel(s),
      data: arr.map((p) => Object.assign({}, p, { r: 6 + 22 * Math.sqrt(p._spend / maxSpend) })),
      backgroundColor: STATE_META[s].color + 'bb',
      borderColor: STATE_META[s].color,
      borderWidth: 1.5,
    }));
    rdHide('rd-map-loading'); rdShow('rd-map-wrapper');
    if (rdCharts.map) { rdCharts.map.destroy(); rdCharts.map = null; }
    const wrap = document.getElementById('rd-map-wrapper');
    if (!wrap) return;
    if (!pts.length) {
      wrap.innerHTML = '<div class="no-data">No ads with a comparable metric in both windows. New entrants and zero-conversion ads appear on the Board instead.</div>';
      return;
    }
    wrap.innerHTML = '<canvas id="rd-map-chart"></canvas>';
    rdCharts.map = new Chart(document.getElementById('rd-map-chart'), {
      type: 'bubble', data: { datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: { title: { display: true, text: 'Current window spend ($)', font: { size: 11 } }, min: 0, ticks: { callback: (v) => '$' + v.toLocaleString() } },
          y: { title: { display: true, text: `${m.label} change vs prior (%, up = better)`, font: { size: 11 } }, ticks: { callback: (v) => v + '%' } },
        },
        plugins: { legend: { position: 'top', labels: { font: { size: 11 } } }, tooltip: { callbacks: { label: (ctx) => { const p = ctx.raw; return [p._name || '', stateLabel(p._state), `Spend: $${p._spend.toLocaleString()}`, `${m.label} change: ${p.y > 0 ? '+' : ''}${p.y.toFixed(1)}%`]; } } } },
      },
      plugins: [{ id: 'zeroLine', afterDraw(chart){ const yA = chart.scales.y, xA = chart.scales.x; const y0 = yA.getPixelForValue(0); if (y0 >= yA.top && y0 <= yA.bottom){ const ctx2 = chart.ctx; ctx2.save(); ctx2.setLineDash([5, 4]); ctx2.strokeStyle = '#727272'; ctx2.lineWidth = 1.5; ctx2.beginPath(); ctx2.moveTo(xA.left, y0); ctx2.lineTo(xA.right, y0); ctx2.stroke(); ctx2.setLineDash([]); ctx2.fillStyle = '#727272'; ctx2.font = '10px Archivo'; ctx2.fillText('no change', xA.left + 4, y0 - 4); ctx2.restore(); } } }],
    });
    followAdSearch('rd-map', rdCharts.map);
  }

  /* ── Ad Production (lifetime spend vs CPA classification) ── */

  /* Pure SQL builders for the Ad Production tab (scatter + monthly rollup). */
  function rdProductionSQL() {
    /* Metric-aware: the per-ad lifetime efficiency column is `lifetime_cpa` in CPA
     * mode and `lifetime_roas` in ROAS mode (rdLifetimeMetricCol), classified by the
     * shared Reddit CASE builder. lifetime_roas reads the gated revenue column ONLY
     * in ROAS mode, so CPA-mode marts are never queried for revenue. */
    const isRoas = rdIsRoas();
    const mCol = rdLifetimeMetricCol();
    const perAdMetricSQL = rdLifetimeMetricSQL('ANY_VALUE(lifetime_spend)', `SUM(${rdConv()})`);
    const scatterSQL = `
      WITH per_ad AS (
        SELECT ad_id, ANY_VALUE(ad_name) AS ad_name, ANY_VALUE(campaign_name) AS campaign_name, ANY_VALUE(adgroup_name) AS adgroup_name,
          MIN(min_date) AS launch_date, ANY_VALUE(creative_link) AS creative_link,
          DATE_DIFF(COALESCE(MAX(date_start), CURRENT_DATE()), MIN(min_date), DAY) AS active_days,
          ROUND(ANY_VALUE(lifetime_spend), 2) AS lifetime_spend,
          ROUND(SUM(${rdConv()}), 0) AS total_conversions,
          ROUND(${perAdMetricSQL}, ${rdMetricDp()}) AS ${mCol},
          SUM(impressions) AS impressions, SUM(clicks) AS clicks,
          SUM(video_watched_3s) AS video_watched_3s, SUM(video_watched_5s) AS video_watched_5s,
          SUM(video_p100) AS video_p100, SUM(video_started) AS video_started
        FROM ${rdTable()} GROUP BY 1
      )
      SELECT *, ${rdClassificationCaseSQL('lifetime_spend', mCol)} AS classification,
        ${creativeScoreSQL('lifetime_spend', mCol, rdScoreOpts())} AS creative_score
      FROM per_ad ORDER BY lifetime_spend DESC`;
    /* Month-level avg is SUM(revenue)/SUM(spend) in ROAS mode, SUM(spend)/
     * SUM(conversions) in CPA mode; the alias stays `avg_cpa` so downstream stays
     * put. period_revenue is selected ONLY in ROAS mode. */
    const rollupRevSel = isRoas ? `, ROUND(SUM(${rdRevExpr()}), 2) AS period_revenue` : '';
    const rollupAvgSQL = isRoas
      ? `ROUND(SAFE_DIVIDE(SUM(period_revenue), NULLIF(SUM(period_spend), 0)), 2)`
      : `ROUND(SAFE_DIVIDE(SUM(period_spend), NULLIF(SUM(total_conversions), 0)), 0)`;
    const monthlySQL = `
      WITH unique_ads AS (
        SELECT ad_id, MIN(min_date) AS launch_date, ROUND(ANY_VALUE(lifetime_spend), 2) AS lifetime_spend,
          ROUND(${perAdMetricSQL}, ${rdMetricDp()}) AS ${mCol},
          ROUND(SUM(spend), 2) AS period_spend, ROUND(SUM(${rdConv()}), 0) AS total_conversions${rollupRevSel}
        FROM ${rdTable()}${adSearchWhere('WHERE', 'adgroup_name')} GROUP BY 1 ),
      classified AS ( SELECT *, ${rdClassificationCaseSQL('lifetime_spend', mCol)} AS classification FROM unique_ads )
      SELECT FORMAT_DATE('%b %Y', launch_date) AS launch_month, DATE_TRUNC(launch_date, MONTH) AS launch_month_sort,
        COUNT(*) AS ads_launched, COUNTIF(classification='Home Run') AS home_runs, COUNTIF(classification='On Base') AS on_base, COUNTIF(classification='Strike Out') AS strike_outs,
        ROUND(SUM(period_spend), 0) AS total_spend, ${rollupAvgSQL} AS avg_cpa, ROUND(SUM(total_conversions), 0) AS total_conversions
      FROM classified GROUP BY 1, 2 ORDER BY 2 DESC`;
    return { scatterSQL, monthlySQL, mCol, isRoas };
  }

  async function rdLoadProduction() {
    const { scatterSQL, monthlySQL, mCol, isRoas } = rdProductionSQL();
    const term = adSearchTerm;
    try {
      const [scatterData, monthlyData] = await Promise.all([runQuery(scatterSQL), runQuery(monthlySQL)]);
      if (term !== adSearchTerm) return;  /* a newer search is already reloading this tab */
      /* Revenue-integrity guard (US-010): in ROAS mode, spend present but not one ad
       * with positive ROAS means the gated revenue column is missing/zeroed. Derived
       * from the scatter rows already fetched (no extra query). Never fires in CPA. */
      const revBroken = isRoas
        && scatterData.some((r) => (Number(r.lifetime_spend) || 0) > 0)
        && !scatterData.some((r) => (Number(r[mCol]) || 0) > 0);
      if (typeof applyRevenueGuard === 'function') applyRevenueGuard('rd-production-revenue-guard', revBroken);
      /* Scorecards count the ads the search matches, like the table and chart. */
      const totals = adSearchFilter(scatterData, (r) => adSearchKey(r.ad_name, r.campaign_name, r.adgroup_name)).reduce((acc, r) => { acc.total++; if (r.classification === 'Home Run') acc.hr++; if (r.classification === 'On Base') acc.ob++; if (r.classification === 'Strike Out') acc.so++; return acc; }, { total: 0, hr: 0, ob: 0, so: 0 });
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt('rd-sc-ads-produced', fmtNum(totals.total));
      setTxt('rd-sc-home-runs', fmtNum(totals.hr));
      setTxt('rd-sc-hr-rate', totals.total ? fmtPct(totals.hr / totals.total * 100) : '-');
      setTxt('rd-sc-on-base', fmtNum(totals.ob));
      setTxt('rd-sc-ob-rate', totals.total ? fmtPct(totals.ob / totals.total * 100) : '-');
      setTxt('rd-sc-strike-outs', fmtNum(totals.so));
      setTxt('rd-sc-so-rate', totals.total ? fmtPct(totals.so / totals.total * 100) : '-');
      hideEl('rd-production-scorecards-loading'); showEl('rd-production-scorecards');

      const byClass = {}; classificationTiers().forEach((t) => { byClass[t] = []; });
      /* Read the metric generically so a dir:'higher' ROAS plots correctly. A creative
       * with metric=0 but spend>0 (real spend, zero revenue in ROAS) is kept, not
       * dropped - it belongs at the bottom of a higher-is-better axis. */
      scatterData.forEach((r) => { const mVal = Number(r[mCol]) || 0, spend = Number(r.lifetime_spend) || 0; if (mVal > 0 || spend > 0) { const cls = r.classification; if (!byClass[cls]) byClass[cls] = []; byClass[cls].push({ x: spend, y: mVal, label: r.ad_name, _key: adSearchKey(r.ad_name, r.campaign_name, r.adgroup_name) }); } });
      const scatterDatasets = Object.entries(byClass).map(([cls, pts]) => { const col = CLASS_COLOR[cls] || '#b0b0b0'; return { label: cls, data: pts, backgroundColor: col + 'bb', borderColor: col, borderWidth: 1.5, pointRadius: 6, pointHoverRadius: 8 }; });
      hideEl('rd-scatter-loading'); showEl('rd-scatter-wrapper');
      if (rdCharts.scatter) rdCharts.scatter.destroy();
      const topSpend = Math.max(0, ...scatterData.map((r) => Number(r.lifetime_spend) || 0));
      const maxSpend = topSpend > RD_TH.HR_SPEND ? topSpend + 1000 : RD_TH.HR_SPEND * 1.2;
      /* Y-axis max from the ACTIVE metric's values. Floor keeps the axis sane when
       * data is sparse: 100 ($) in CPA mode, HR_ROAS (x) in ROAS mode. */
      const yFloor = isRoas ? RD_TH.HR_ROAS : 100;
      const yTop = Math.max(...scatterData.filter((r) => Number(r[mCol]) > 0).map((r) => Number(r[mCol]) || 0), yFloor) * 1.2;
      const maxY = Math.ceil(yTop);
      const mDef = targetMetricDef();
      rdCharts.scatter = new Chart(document.getElementById('rd-scatter-chart'), {
        type: 'scatter', data: { datasets: scatterDatasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          scales: { x: { title: { display: true, text: 'Lifetime Spend ($)', font: { size: 11 } }, min: 0, max: maxSpend, ticks: { callback: (v) => fmt$(v) } }, y: { title: { display: true, text: `Lifetime ${mDef.label} (${isRoas ? 'x' : '$'})`, font: { size: 11 } }, min: 0, max: maxY, ticks: { callback: (v) => fmtMetricCell(v) } } },
          plugins: { legend: { position: 'top', labels: { font: { size: 11 } } }, tooltip: { callbacks: { label: (ctx) => { const pt = ctx.raw; const mLine = isRoas ? `${targetMetricDef().label}: ${fmtMetricCell(pt.y)}` : `CPA: ${pt.y > 0 ? fmt$(pt.y) : 'N/A'}`; return [`${ctx.dataset.label}`, `Spend: ${fmt$(pt.x)}`, mLine]; } } } },
        },
      });
      followAdSearch('rd-scatter', rdCharts.scatter);

      const months = monthlyData.map((r) => r.launch_month).reverse();
      const adsArr = monthlyData.map((r) => Number(r.ads_launched)).reverse();
      const hrRates = monthlyData.map((r) => +(Number(r.home_runs) / Number(r.ads_launched) * 100).toFixed(1)).reverse();
      const obRates = monthlyData.map((r) => +(Number(r.on_base) / Number(r.ads_launched) * 100).toFixed(1)).reverse();
      const soRates = monthlyData.map((r) => +(Number(r.strike_outs) / Number(r.ads_launched) * 100).toFixed(1)).reverse();
      hideEl('rd-production-chart-loading'); showEl('rd-production-chart-wrapper');
      if (rdCharts.production) rdCharts.production.destroy();
      rdCharts.production = new Chart(document.getElementById('rd-production-chart'), {
        type: 'bar', data: { labels: months, datasets: [
          { type: 'bar', label: 'Ads Launched', data: adsArr, backgroundColor: '#e6e6e6', borderColor: '#b0b0b0', borderWidth: 1, yAxisID: 'y', order: 1 },
          { type: 'line', label: 'Home Run Rate', data: hrRates, borderColor: CHART_PRIMARY, backgroundColor: 'transparent', borderWidth: 2, pointRadius: 4, yAxisID: 'y2', tension: 0.3, order: 0 },
          { type: 'line', label: 'On Base Rate', data: obRates, borderColor: CHART_SECONDARY, backgroundColor: 'transparent', borderWidth: 2, pointRadius: 4, yAxisID: 'y2', tension: 0.3, order: 0 },
          { type: 'line', label: 'Strike Out Rate', data: soRates, borderColor: CHART_NEGATIVE, backgroundColor: 'transparent', borderWidth: 2, pointRadius: 4, yAxisID: 'y2', tension: 0.3, borderDash: [4, 3], order: 0 } ] },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { font: { size: 10 } } }, y: { title: { display: true, text: 'Ads Launched', font: { size: 10 } }, ticks: { font: { size: 10 } } }, y2: { position: 'right', title: { display: true, text: 'Rate (%)', font: { size: 10 } }, ticks: { callback: (v) => v + '%', font: { size: 10 } }, grid: { drawOnChartArea: false } } }, plugins: { legend: { position: 'top', labels: { font: { size: 11 } } } } },
      });

      renderPagedTable('rd-scatter-table-body', scatterData.map((r) => {
        const cls = r.classification; const badgeClass = cls === 'Home Run' ? 'badge-hr' : cls === 'On Base' ? 'badge-ob' : cls === 'Strike Out' ? 'badge-so' : 'badge-un';
        const ce = { impressions: Number(r.impressions) || 0, clicks: Number(r.clicks) || 0, video_watched_3s: Number(r.video_watched_3s) || 0, video_watched_5s: Number(r.video_watched_5s) || 0, video_p100: Number(r.video_p100) || 0, video_started: Number(r.video_started) || 0 };
        const cr = creativeRates(ce, PROFILE); registerAdMetrics(r.ad_id, ce, PROFILE, creativeScoreHover(r.creative_score, { spend: r.lifetime_spend, metric: r[mCol], hook: cr.hook, hold: cr.hold, ctr: cr.ctr, completion: cr.completion, hasVideo: cr.hasVideo, activeDays: r.active_days }, rdScoreOpts()));
        return `<tr ${adNameAttr(r.ad_name, r.campaign_name, r.adgroup_name)}><td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;" title="${r.ad_name}">${r.ad_name}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.campaign_name}">${r.campaign_name}</td><td style="max-width:140px;overflow:hidden;text-overflow:ellipsis;" title="${r.adgroup_name}">${r.adgroup_name}</td><td>${fmtDate(r.launch_date)}</td><td>${fmt$(r.lifetime_spend)}</td><td>${Number(r[mCol]) > 0 ? fmtMetricCell(r[mCol]) : '-'}</td><td>${fmtNum(r.total_conversions)}</td><td class="num">${cr.hook != null ? fmtPct(cr.hook, 2) : '-'}</td><td class="num">${cr.hold != null ? fmtPct(cr.hold, 2) : '-'}</td><td class="num">${cr.completion != null ? fmtPct(cr.completion, 2) : '-'}</td><td>${r.creative_link ? `<a class="preview-link" data-ad-id="${r.ad_id}" data-platform="reddit" href="${r.creative_link}" target="_blank">Preview</a>` : '-'}</td><td><span class="badge ${badgeClass}">${cls}</span></td><td>${creativeScoreBadge(r.creative_score)}</td></tr>`;
      }));
      hideEl('rd-scatter-table-loading'); showEl('rd-scatter-table');
    } catch (err) { console.error('Reddit production error:', err); }
  }

  /* ── Ad Power Law ──
   * Spend concentration over the last 90 days: every ad ranked by its share of
   * total spend, with a rolling cumulative line. Mirrors loadPowerLaw() in
   * f10-monthly.js against the Reddit source. Two divergences from the Meta shape,
   * both forced by the normalised Reddit contract:
   *   • there is no `max_date` column, so "last spend" is MAX(date_start);
   *   • the ad-group column is `adgroup_name`, not Meta's `adset_name`.
   * SAFE_DIVIDE guards the share maths so an all-zero-spend 90-day window renders
   * an empty chart rather than erroring on a divide by zero. */
  function rdPowerLawSQL() {
    const mCol = rdLifetimeMetricCol();
    return `
      WITH ad_spend AS (
        SELECT ad_id, ANY_VALUE(campaign_name) AS campaign_name, ANY_VALUE(adgroup_name) AS adgroup_name, ANY_VALUE(ad_name) AS ad_name,
          MIN(min_date) AS launch_date, MAX(date_start) AS last_spend_date, ANY_VALUE(creative_link) AS preview_link,
          ROUND(SUM(spend), 2) AS period_spend,
          ROUND(${rdLifetimeMetricSQL('SUM(spend)', `SUM(${rdConv()})`)}, ${rdMetricDp()}) AS ${mCol}
        FROM ${rdTable()}
        WHERE date_start >= DATE_SUB(CURRENT_DATE(), INTERVAL 90 DAY)
        GROUP BY 1
        /* An ad can have rows inside the window with no spend on any of them, which
           would otherwise take a rank with a blank spend and a blank share. They
           contribute nothing to a spend-concentration read, so they are dropped rather
           than ranked. (Observed on the live LinkedIn mart; same guard applied here.) */
        HAVING period_spend > 0 ),
      total AS ( SELECT SUM(period_spend) AS grand_total FROM ad_spend )
      SELECT ROW_NUMBER() OVER (ORDER BY a.period_spend DESC) AS rank_num,
        a.ad_id, a.campaign_name, a.adgroup_name, a.ad_name, a.launch_date, a.last_spend_date, a.preview_link,
        a.period_spend AS spend,
        ROUND(SAFE_DIVIDE(a.period_spend, t.grand_total) * 100, 2) AS spend_pct,
        ROUND(SUM(SAFE_DIVIDE(a.period_spend, t.grand_total) * 100) OVER (ORDER BY a.period_spend DESC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW), 2) AS rolling_pct,
        a.${mCol}
      FROM ad_spend a, total t ORDER BY a.period_spend DESC`;
  }

  async function rdLoadPowerLaw() {
    const mCol = rdLifetimeMetricCol();
    try {
      const data = await runQuery(rdPowerLawSQL());
      const labels = data.map((r) => `#${r.rank_num}`);
      const pcts = data.map((r) => Number(r.spend_pct) || 0);
      const rolling = data.map((r) => Number(r.rolling_pct) || 0);
      rdHide('rd-powerlaw-chart-loading'); rdShow('rd-powerlaw-chart-wrapper');
      if (rdCharts.powerlaw) rdCharts.powerlaw.destroy();
      rdCharts.powerlaw = new Chart(document.getElementById('rd-powerlaw-chart'), {
        type: 'bar', data: { labels, datasets: [
          { type: 'bar', label: '% of Spend', data: pcts, backgroundColor: getCSS('--young-blood') + '99', borderColor: getCSS('--young-blood'), borderWidth: 1, yAxisID: 'y' },
          { type: 'line', label: '% Rolling Cumulative', data: rolling, borderColor: CHART_PRIMARY, backgroundColor: 'transparent', borderWidth: 2.5, pointRadius: 3, yAxisID: 'y2', tension: 0.2 } ] },
        options: { responsive: true, maintainAspectRatio: false, scales: { x: { ticks: { font: { size: 10 } } }, y: { title: { display: true, text: '% of Spend', font: { size: 10 } }, ticks: { callback: (v) => v + '%' } }, y2: { position: 'right', min: 0, max: 100, title: { display: true, text: 'Cumulative %', font: { size: 10 } }, ticks: { callback: (v) => v + '%', font: { size: 10 } }, grid: { drawOnChartArea: false } } }, plugins: { legend: { position: 'top', labels: { font: { size: 11 } } } } },
      });
      followAdSearch('rd-powerlaw', rdCharts.powerlaw, data.map((r) => adSearchKey(r.ad_name, r.campaign_name, r.adgroup_name)));
      renderPagedTable('rd-powerlaw-table-body', data.map((r) =>
        `<tr ${adNameAttr(r.ad_name, r.campaign_name, r.adgroup_name)}><td class="rank-num">${r.rank_num}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.campaign_name || ''}">${r.campaign_name || '-'}</td><td style="max-width:140px;overflow:hidden;text-overflow:ellipsis;" title="${r.adgroup_name || ''}">${r.adgroup_name || '-'}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.ad_name || ''}">${r.ad_name || '-'}</td><td>${fmtDate(r.launch_date)}</td><td>${fmtDate(r.last_spend_date)}</td><td>${r.preview_link ? `<a class="preview-link" data-ad-id="${r.ad_id}" data-platform="reddit" href="${r.preview_link}" target="_blank">Preview</a>` : '-'}</td><td>${fmt$(r.spend)}</td><td>${fmtPct(r.spend_pct, 2)}</td><td>${fmtPct(r.rolling_pct, 2)}</td><td>${Number(r[mCol]) > 0 ? fmtMetricCell(r[mCol]) : '-'}</td></tr>`));
      rdHide('rd-powerlaw-table-loading'); rdShow('rd-powerlaw-table');
    } catch (err) { console.error('Reddit power law error:', err); const el = document.getElementById('rd-powerlaw-table-loading'); if (el) el.innerHTML = 'Error loading data: ' + err.message; }
  }

  /* ── Ad Decay ──
   * Launch-month cohorts: how a month's creatives keep (or stop) carrying spend.
   * Mirrors loadDecay() in f10-monthly.js. The cohort summary is computed per ad
   * FIRST (a `per_ad` CTE) and only then rolled up by launch month, because the
   * Reddit contract has no `max_date` column - the per-ad last active day is
   * MAX(date_start), which only exists once rows are collapsed to one per ad. That
   * also makes "avg days running" a true per-ad average rather than one weighted by
   * how many daily rows each ad happens to have. */
  function rdDecaySQL() {
    const isRoas = rdIsRoas();
    const revSel = isRoas ? `, SUM(${rdRevExpr()}) AS revenue` : '';
    /* Cohort efficiency: CPA (SUM(spend)/SUM(conv), 0 dp) or, in ROAS mode, cohort
       ROAS (SUM(revenue)/SUM(spend), 2 dp). The alias stays `cpa` so the render and
       grand-total plumbing matches the Meta tab. */
    const cohortMetricSQL = isRoas
      ? `ROUND(SAFE_DIVIDE(SUM(revenue), NULLIF(SUM(ad_spend), 0)), 2)`
      : `ROUND(SAFE_DIVIDE(SUM(ad_spend), NULLIF(SUM(ad_conversions), 0)), 0)`;
    const summarySQL = `
      WITH per_ad AS (
        SELECT ad_id, MIN(min_date) AS launch_date, MAX(date_start) AS last_active_date,
          SUM(spend) AS ad_spend, SUM(${rdConv()}) AS ad_conversions${revSel}
        FROM ${rdTable()}${adSearchWhere('WHERE', 'adgroup_name')} GROUP BY 1 )
      SELECT FORMAT_DATE('%b %Y', launch_date) AS launch_month, DATE_TRUNC(launch_date, MONTH) AS launch_month_sort,
        COUNT(DISTINCT ad_id) AS ads_launched,
        ROUND(AVG(DATE_DIFF(COALESCE(last_active_date, CURRENT_DATE()), launch_date, DAY)), 0) AS avg_days_running,
        ROUND(SUM(ad_spend), 0) AS total_spend,
        ${cohortMetricSQL} AS cpa
      FROM per_ad GROUP BY 1, 2 ORDER BY 2 DESC`;
    const dailySQL = `
      SELECT FORMAT_DATE('%b %Y', min_date) AS launch_month, DATE_TRUNC(min_date, MONTH) AS launch_month_sort,
        date_start, ROUND(SUM(spend), 2) AS daily_spend
      FROM ${rdTable()}${adSearchWhere('WHERE', 'adgroup_name')} GROUP BY 1, 2, 3 ORDER BY 3, 2`;
    return { summarySQL, dailySQL };
  }

  async function rdLoadDecay() {
    const { summarySQL, dailySQL } = rdDecaySQL();
    const term = adSearchTerm;
    try {
      const [summary, daily] = await Promise.all([runQuery(summarySQL), runQuery(dailySQL)]);
      if (term !== adSearchTerm) return;  /* a newer search is already reloading this tab */
      let totalAds = 0, totalSpend = 0;
      const rows = summary.map((r) => {
        totalAds += Number(r.ads_launched) || 0; totalSpend += Number(r.total_spend) || 0;
        return `<tr><td>${r.launch_month}</td><td>${fmtNum(r.ads_launched)}</td><td>${r.avg_days_running != null ? r.avg_days_running + 'd' : '-'}</td><td>${fmt$(r.total_spend)}</td><td>${r.cpa && Number(r.cpa) > 0 ? fmtMetricCell(r.cpa) : '-'}</td></tr>`;
      });
      renderPagedTable('rd-decay-summary-body', rows, 20, `<tr style="font-weight:600; background:var(--paper);"><td>Grand Total</td><td>${fmtNum(totalAds)}</td><td>-</td><td>${fmt$(totalSpend)}</td><td>-</td></tr>`);
      rdHide('rd-decay-summary-loading'); rdShow('rd-decay-summary-table');
      const cohorts = [...new Set(daily.map((r) => r.launch_month))];
      const dates = [...new Set(daily.map((r) => bqStr(r.date_start)))].sort();
      const spendMap = {}; daily.forEach((r) => { spendMap[r.launch_month + '|' + bqStr(r.date_start)] = Number(r.daily_spend) || 0; });
      const datasets = cohorts.map((c, i) => ({ label: c, data: dates.map((d) => spendMap[c + '|' + d] || 0), backgroundColor: COHORT_COLORS[i % COHORT_COLORS.length] + '99', borderColor: COHORT_COLORS[i % COHORT_COLORS.length], borderWidth: 2, fill: true, tension: 0.3, pointRadius: 3 }));
      rdHide('rd-decay-chart-loading'); rdShow('rd-decay-chart-wrapper');
      if (rdCharts.decay) rdCharts.decay.destroy();
      rdCharts.decay = new Chart(document.getElementById('rd-decay-chart'), {
        type: 'line', data: { labels: dates.map((d) => fmtDate(d)), datasets },
        options: { responsive: true, maintainAspectRatio: true, scales: { x: { stacked: true, ticks: { font: { size: 10 }, maxRotation: 45 } }, y: { stacked: true, ticks: { callback: (v) => '$' + v.toLocaleString() } } }, plugins: { legend: { position: 'top', labels: { font: { size: 11 } } } } },
      });
      const dayTotals = dates.map((d) => cohorts.reduce((s, c) => s + (spendMap[c + '|' + d] || 0), 0));
      const pctDatasets = cohorts.map((c, i) => ({ label: c, data: dates.map((d, j) => dayTotals[j] > 0 ? (spendMap[c + '|' + d] || 0) / dayTotals[j] * 100 : 0), backgroundColor: COHORT_COLORS[i % COHORT_COLORS.length] + 'cc', borderColor: COHORT_COLORS[i % COHORT_COLORS.length], borderWidth: 1, fill: true }));
      rdHide('rd-decay-pct-loading'); rdShow('rd-decay-pct-wrapper');
      if (rdCharts.decayPct) rdCharts.decayPct.destroy();
      rdCharts.decayPct = new Chart(document.getElementById('rd-decay-pct-chart'), {
        type: 'bar', data: { labels: dates.map((d) => fmtDate(d)), datasets: pctDatasets },
        options: { responsive: true, maintainAspectRatio: true, scales: { x: { stacked: true, ticks: { font: { size: 10 }, maxRotation: 45 } }, y: { stacked: true, max: 100, ticks: { callback: (v) => v + '%' } } }, plugins: { legend: { position: 'top', labels: { font: { size: 11 } } } } },
      });
    } catch (err) { console.error('Reddit decay error:', err); const el = document.getElementById('rd-decay-summary-loading'); if (el) el.innerHTML = 'Error loading data: ' + err.message; }
  }

  /* ── Ad Age ──
   * Daily spend mix by creative age (0-14 / 15-90 / 90+ days since launch) plus the
   * per-ad library. Mirrors loadAge() in f10-monthly.js, except the age bucket is
   * DERIVED from date_start - min_date rather than read from a precomputed
   * `creative_age` column, which the normalised Reddit contract does not define.
   * See rdAgeBucketSQL() for the REDDIT.AGE_BUCKET_EXPR escape hatch. */
  function rdAgeSQL() {
    const mCol = rdLifetimeMetricCol();
    const ageSQL = `
      SELECT date_start, ${rdAgeBucketSQL()} AS age_bucket, ROUND(SUM(spend), 2) AS daily_spend
      FROM ${rdTable()}${adSearchWhere('WHERE', 'adgroup_name')} GROUP BY 1, 2 ORDER BY 1, 2`;
    const tableSQL = `
      SELECT ad_id, ANY_VALUE(campaign_name) AS campaign_name, ANY_VALUE(adgroup_name) AS adgroup_name, ANY_VALUE(ad_name) AS ad_name,
        MIN(min_date) AS launch_date, MAX(date_start) AS last_spend, ANY_VALUE(creative_link) AS preview_link,
        ROUND(ANY_VALUE(lifetime_spend), 2) AS lifetime_spend,
        ROUND(${rdLifetimeMetricSQL('ANY_VALUE(lifetime_spend)', `SUM(${rdConv()})`)}, ${rdMetricDp()}) AS ${mCol},
        ROUND(SUM(${rdConv()}), 0) AS total_conversions
      FROM ${rdTable()} GROUP BY 1 ORDER BY lifetime_spend DESC`;
    return { ageSQL, tableSQL };
  }

  async function rdLoadAge() {
    const { ageSQL, tableSQL } = rdAgeSQL();
    const mCol = rdLifetimeMetricCol();
    const term = adSearchTerm;
    try {
      const [ageData, tableData] = await Promise.all([runQuery(ageSQL), runQuery(tableSQL)]);
      if (term !== adSearchTerm) return;  /* a newer search is already reloading this tab */
      const dates = [...new Set(ageData.map((r) => bqStr(r.date_start)))].sort();
      const spendMap = {}; ageData.forEach((r) => { spendMap[bqStr(r.date_start) + '|' + r.age_bucket] = Number(r.daily_spend) || 0; });
      const dayTotals = dates.map((d) => RD_AGE_BUCKETS.reduce((s, bk) => s + (spendMap[d + '|' + bk] || 0), 0));
      const ageDatasets = RD_AGE_BUCKETS.map((b) => ({
        label: b,
        data: dates.map((d, i) => dayTotals[i] > 0 ? +((spendMap[d + '|' + b] || 0) / dayTotals[i] * 100).toFixed(1) : 0),
        backgroundColor: AGE_COLORS[b] + 'dd', borderColor: AGE_COLORS[b], borderWidth: 1,
      }));
      rdHide('rd-age-chart-loading'); rdShow('rd-age-chart-wrapper');
      if (rdCharts.age) rdCharts.age.destroy();
      rdCharts.age = new Chart(document.getElementById('rd-age-chart'), {
        type: 'bar', data: { labels: dates.map((d) => fmtDate(d)), datasets: ageDatasets },
        options: { responsive: true, maintainAspectRatio: true, scales: { x: { stacked: true, ticks: { font: { size: 10 }, maxRotation: 45 } }, y: { stacked: true, max: 100, ticks: { callback: (v) => v + '%' } } }, plugins: { legend: { position: 'top', labels: { font: { size: 11 } } }, tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${ctx.raw}%` } } } },
      });
      renderPagedTable('rd-age-table-body', tableData.map((r) =>
        `<tr ${adNameAttr(r.ad_name, r.campaign_name, r.adgroup_name)}><td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;" title="${r.campaign_name || ''}">${r.campaign_name || '-'}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.adgroup_name || ''}">${r.adgroup_name || '-'}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.ad_name || ''}">${r.ad_name || '-'}</td><td>${fmtDate(r.launch_date)}</td><td>${fmtDate(r.last_spend)}</td><td>${r.preview_link ? `<a class="preview-link" data-ad-id="${r.ad_id}" data-platform="reddit" href="${r.preview_link}" target="_blank">Preview</a>` : '-'}</td><td>${fmt$(r.lifetime_spend)}</td><td>${Number(r[mCol]) > 0 ? fmtMetricCell(r[mCol]) : '-'}</td><td>${fmtNum(r.total_conversions)}</td></tr>`));
      rdHide('rd-age-table-loading'); rdShow('rd-age-table');
    } catch (err) { console.error('Reddit age error:', err); const el = document.getElementById('rd-age-table-loading'); if (el) el.innerHTML = 'Error loading data: ' + err.message; }
  }

  /* ── Creative Effectiveness (the star: hook/hold/completion/retention) ── */

  /* Pure SQL builder for the Creative Effectiveness tab. */
  function rdCreativeSQL() {
    /* Additive Creative Score (US-002): mirror the Production tab -- add the score's
       efficiency inputs (lifetime spend + the metric column via rdLifetimeMetricSQL)
       and active_days, then compute creative_score in the outer SELECT with the SAME
       rdScoreOpts. Original columns and the impressions>0 filter are untouched, so a
       given ad shows the same score as the Reddit Production tab. */
    const sql = `
      SELECT *, ${creativeScoreSQL('lifetime_spend', rdLifetimeMetricCol(), rdScoreOpts())} AS creative_score FROM (
        SELECT ad_id, ANY_VALUE(ad_name) AS ad_name, ANY_VALUE(campaign_name) AS campaign_name, ANY_VALUE(creative_link) AS creative_link,
          ROUND(SUM(spend), 2) AS spend, SUM(impressions) AS impressions, SUM(clicks) AS clicks,
          SUM(video_started) AS video_started, SUM(video_watched_3s) AS video_watched_3s, SUM(video_watched_5s) AS video_watched_5s,
          SUM(video_p25) AS video_p25, SUM(video_p50) AS video_p50, SUM(video_p75) AS video_p75, SUM(video_p100) AS video_p100,
          ROUND(ANY_VALUE(lifetime_spend), 2) AS lifetime_spend,
          ROUND(SUM(${rdConv()}), 0) AS total_conversions,
          ROUND(${rdLifetimeMetricSQL('ANY_VALUE(lifetime_spend)', `SUM(${rdConv()})`)}, ${rdMetricDp()}) AS ${rdLifetimeMetricCol()},
          DATE_DIFF(COALESCE(MAX(date_start), CURRENT_DATE()), MIN(min_date), DAY) AS active_days
        FROM ${rdTable()}
        WHERE date_start >= DATE_SUB(CURRENT_DATE(), INTERVAL 90 DAY)
        GROUP BY 1
      ) WHERE impressions > 0 AND video_started > 0 ORDER BY spend DESC`;
    return sql;
  }

  async function rdLoadCreative() {
    try {
      const data = await runQuery(rdCreativeSQL());
      const rowCe = [];
      const rows = data.map((r) => {
        const ce = { impressions: Number(r.impressions) || 0, clicks: Number(r.clicks) || 0, video_started: Number(r.video_started) || 0, video_watched_3s: Number(r.video_watched_3s) || 0, video_watched_5s: Number(r.video_watched_5s) || 0, video_p25: Number(r.video_p25) || 0, video_p50: Number(r.video_p50) || 0, video_p75: Number(r.video_p75) || 0, video_p100: Number(r.video_p100) || 0 };
        const cr = creativeRates(ce, PROFILE);
        registerAdMetrics(r.ad_id, ce, PROFILE, creativeScoreHover(r.creative_score, { spend: r.lifetime_spend, metric: r[rdLifetimeMetricCol()], hook: cr.hook, hold: cr.hold, ctr: cr.ctr, completion: cr.completion, hasVideo: cr.hasVideo, activeDays: r.active_days }, rdScoreOpts()));
        rowCe.push({ r, ce });
        const pct = (v) => v != null ? fmtPct(v, 2) : '-';
        const pv = r.creative_link ? `<a class="preview-link" data-ad-id="${r.ad_id}" data-platform="reddit" href="${r.creative_link}" target="_blank">Preview</a>` : '-';
        return `<tr ${adNameAttr(r.ad_name, r.campaign_name)}><td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;" title="${r.ad_name || ''}">${r.ad_name || '-'}</td><td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;" title="${r.campaign_name || ''}">${r.campaign_name || '-'}</td><td class="num">${fmt$(r.spend)}</td><td class="num">${fmtNum(ce.impressions)}</td><td class="num">${pct(cr.hook)}</td><td class="num">${pct(cr.hold)}</td><td class="num">${pct(cr.completion)}</td><td class="num">${pct(cr.retention.p25)}</td><td class="num">${pct(cr.retention.p50)}</td><td class="num">${pct(cr.retention.p75)}</td><td class="num">${pct(cr.retention.p100)}</td><td class="num">${pct(cr.ctr)}</td><td>${pv}</td><td>${creativeScoreBadge(r.creative_score)}</td></tr>`;
      });
      renderPagedTable('rd-creative-table-body', rows);
      hideEl('rd-creative-table-loading'); showEl('rd-creative-table');
      /* Tiles and curve are summed here from the rows already loaded, so they
       * follow the ad search with no re-query. */
      const drawCurve = () => {
        let tImpr = 0, t2 = 0, t6 = 0, t25 = 0, t50 = 0, t75 = 0, t100 = 0;
        adSearchFilter(rowCe, (x) => adSearchKey(x.r.ad_name, x.r.campaign_name)).forEach(({ ce }) => { tImpr += ce.impressions; t2 += ce.video_watched_3s; t6 += ce.video_watched_5s; t25 += ce.video_p25; t50 += ce.video_p50; t75 += ce.video_p75; t100 += ce.video_p100; });
        const hookAvg = tImpr > 0 ? +(t2 / tImpr * 100).toFixed(2) : 0;
        const holdAvg = tImpr > 0 ? +(t6 / tImpr * 100).toFixed(2) : 0;
        const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        setTxt('rd-creative-hook', fmtPct(hookAvg, 2));
        setTxt('rd-creative-hold', fmtPct(holdAvg, 2));
        const curve = [t25, t50, t75, t100].map((v) => tImpr > 0 ? +(v / tImpr * 100).toFixed(2) : 0);
        hideEl('rd-creative-chart-loading'); showEl('rd-creative-chart-wrapper');
        if (rdCharts.creative) rdCharts.creative.destroy();
        rdCharts.creative = new Chart(document.getElementById('rd-creative-chart'), {
          type: 'line',
          data: { labels: ['25%', '50%', '75%', '100%'], datasets: [{ label: '% of impressions reaching', data: curve, borderColor: CHART_PRIMARY, backgroundColor: CHART_PRIMARY+'21', borderWidth: 2.5, pointRadius: 4, fill: true, tension: 0.25 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => `${ctx.label} watched: ${ctx.raw}% of impressions` } } }, scales: { x: { title: { display: true, text: 'Video quartile watched', font: { size: 11 } } }, y: { title: { display: true, text: '% of impressions', font: { size: 11 } }, ticks: { callback: (v) => v + '%' } } } },
        });
      };
      drawCurve();
      onAdSearch('rd-creative-curve', drawCurve);
    } catch (err) { console.error('Reddit creative error:', err); const el = document.getElementById('rd-creative-table-loading'); if (el) el.innerHTML = 'Error loading data: ' + err.message; }
  }

  function rdLoadTab(tab) {
    rdLoaded[tab] = true;
    if (tab === 'rd-powerlaw') rdLoadPowerLaw();
    if (tab === 'rd-production') rdLoadProduction();
    if (tab === 'rd-decay') rdLoadDecay();
    if (tab === 'rd-age') rdLoadAge();
    if (tab === 'rd-creative') rdLoadCreative();
    /* rd-summary / rd-board / rd-map load together via rdLoadWindows on boot +
     * control changes - one window fetch feeds all three weekly tabs. */
  }

  /* ── Tab system (coordinates with the Meta engine's tabs) ── */

  function rdSelectTab(tab) {
    /* Deactivate Meta: hide its panels + nav highlight, hide its controls bar. */
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.nav-link').forEach((l) => l.classList.remove('active'));
    const mc = document.getElementById('controls-bar'); if (mc) mc.style.display = 'none';
    const tc = document.getElementById('tt-controls-bar'); if (tc) tc.style.display = 'none';
    const lc = document.getElementById('li-controls-bar'); if (lc) lc.style.display = 'none';
    /* Activate Reddit. */
    document.querySelectorAll('.rd-tab-panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.rd-nav-link').forEach((l) => l.classList.toggle('active', l.dataset.rdTab === tab));
    const panel = document.getElementById('panel-' + tab); if (panel) panel.classList.add('active');
    const title = document.getElementById('page-title'); if (title) title.textContent = rdTitles[tab];
    rdActive = tab;
    const bar = document.getElementById('rd-controls-bar'); if (bar) bar.style.display = 'flex';
    const wk = document.getElementById('rd-weekly-controls'); if (wk) wk.style.display = rdIsWeekly(tab) ? 'flex' : 'none';
    if (window.F10A) F10A.track('tab_viewed', { tab: tab, tab_label: rdTitles[tab] });
    if (!rdIsWeekly(tab) && !rdLoaded[tab]) rdLoadTab(tab);
  }

  /* When any Meta nav link is clicked, drop the Reddit active state so only one
   * section shows at a time. The Meta engine handles activating its own panel. */
  function rdDeactivateOnMetaNav() {
    document.querySelectorAll('.rd-tab-panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.rd-nav-link').forEach((l) => l.classList.remove('active'));
    const bar = document.getElementById('rd-controls-bar'); if (bar) bar.style.display = 'none';
    rdActive = null;
  }

  function rdWireControls() {
    /* Weekly Summary and board follow the search from the loaded windows (no
     * re-query). Decay, Age and Production sum totals in SQL, so they are marked
     * stale and the one on screen re-queries (see onAdSearchReload). */
    onAdSearch('rd-weekly', () => { if (RD_WIN) rdRenderWeekly(); });
    onAdSearchReload('tt', () => {
      ['rd-decay', 'rd-age', 'rd-production'].forEach((t) => { delete rdLoaded[t]; });
      if (['rd-decay', 'rd-age', 'rd-production'].includes(rdActive)) rdLoadTab(rdActive);
    });
    /* Ad search shares the Meta box's term (see wireAdSearchInput): the tables here
     * re-filter in place, and the Meta board re-renders if it is loaded. */
    wireAdSearchInput(document.getElementById('rd-ctrl-adsearch'), () => {
      if (typeof applyAdSearch === 'function') applyAdSearch(); else refilterAllTables();
    });
    document.querySelectorAll('.rd-nav-link').forEach((link) =>
      link.addEventListener('click', (e) => { e.preventDefault(); rdSelectTab(link.dataset.rdTab); })
    );
    document.querySelectorAll('.nav-link').forEach((link) =>
      link.addEventListener('click', rdDeactivateOnMetaNav)
    );
    ['rd-ctrl-length', 'rd-ctrl-enddate'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('change', rdLoadWindows); });
    ['rd-ctrl-metric', 'rd-ctrl-minspend'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('change', rdRenderWeekly); });
  }

  /* ── Boot ── */

  async function initReddit() {
    rdWireControls();
    try {
      RD_MAXDATE = await rdFetchMaxDate();
      const ed = document.getElementById('rd-ctrl-enddate');
      if (ed && RD_MAXDATE) { ed.value = RD_MAXDATE; ed.max = RD_MAXDATE; }
      await rdLoadWindows(); /* pre-load weekly so first click is instant */
      rdLoaded['rd-summary'] = true; rdLoaded['rd-board'] = true; rdLoaded['rd-map'] = true;
    } catch (err) { console.error('Reddit boot error:', err); }
  }

  window.initReddit = initReddit;
  /* Test seam, mirroring window.f10LinkedInInternals. The SQL builders are pure
   * functions of the REDDIT config, so test/reddit-monthly-parity.test.js can assert
   * every generated query's shape without a browser or BigQuery - which matters more
   * here than on LinkedIn, because there is no live Reddit mart to execute against.
   * Read-only; nothing in the UI path uses it. */
  window.f10RedditInternals = {
    source: rdTable,
    conv: rdConv,
    revExpr: rdRevExpr,
    ageBucketSQL: rdAgeBucketSQL,
    ageBuckets: RD_AGE_BUCKETS,
    classificationCaseSQL: rdClassificationCaseSQL,
    scoreOpts: rdScoreOpts,
    maxDateSQL: rdMaxDateSQL,
    windowsSQL: rdWindowsSQL,
    productionSQL: rdProductionSQL,
    powerLawSQL: rdPowerLawSQL,
    decaySQL: rdDecaySQL,
    ageSQL: rdAgeSQL,
    creativeSQL: rdCreativeSQL,
    thresholds: RD_TH,
    tabs: RD_TABS,
    titles: rdTitles,
    isWeekly: rdIsWeekly,
  };
})();
