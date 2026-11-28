/**
 * f10-utils.js — F10 Creative Dashboard shared utilities
 * Load via: <script src="https://cdn.jsdelivr.net/gh/fourteen10-advertising/f10-creative-dashboard-components@v1.5.1/f10-utils.js"></script>
 *
 * Expects nothing. Provides globals used by f10-weekly.js and each dashboard's monthly functions.
 */

/* Movement classification band (10% threshold) */
const BAND = 0.10;

/* Ad Production thresholds. Defaults below; a dashboard may override any subset
 * by defining a THRESHOLDS config object BEFORE this script loads, e.g.
 *   const THRESHOLDS = { HR_SPEND: 8000, HR_CPA: 90 };
 * (Use a config object — do NOT redeclare HR_SPEND etc directly, as that would
 * collide with these declarations in the shared global scope.)
 *
 * As of v1.5.0 the Ad Production tab also lets a user tune these live in the
 * dashboard. To support that, HR_SPEND/HR_CPA/... are mutable (let, not const)
 * so render code that reads them picks up the active value. The per-client
 * THRESHOLDS values above remain the backstop: they seed PRODUCTION_DEFAULTS
 * and resetProductionThresholds() restores them. Live edits are session-only —
 * a page reload reverts to these defaults. To change the saved defaults, edit
 * the dashboard's THRESHOLDS config. */
const _TH = (typeof THRESHOLDS !== 'undefined' && THRESHOLDS) ? THRESHOLDS : {};
const PRODUCTION_DEFAULTS = Object.freeze({
  HR_SPEND: _TH.HR_SPEND ?? 5000,
  HR_CPA:   _TH.HR_CPA   ?? 70,
  OB_SPEND: _TH.OB_SPEND ?? 1000,
  OB_CPA:   _TH.OB_CPA   ?? 100,
  SO_SPEND: _TH.SO_SPEND ?? 500,
  SO_CPA:   _TH.SO_CPA   ?? 140,
  /* ROAS Ad Production bands (used when TARGET_METRIC='roas'). Polarity is
   * inverted vs CPA — higher ROAS is better — so Home Run is a FLOOR to clear
   * and Strike Out a ceiling to fall under. Spend floors are shared with CPA
   * (HR_SPEND/OB_SPEND/SO_SPEND) and are not duplicated. */
  HR_ROAS:  _TH.HR_ROAS  ?? 4,
  OB_ROAS:  _TH.OB_ROAS  ?? 2,
  SO_ROAS:  _TH.SO_ROAS  ?? 1,
});
let HR_SPEND = PRODUCTION_DEFAULTS.HR_SPEND;
let HR_CPA   = PRODUCTION_DEFAULTS.HR_CPA;
let OB_SPEND = PRODUCTION_DEFAULTS.OB_SPEND;
let OB_CPA   = PRODUCTION_DEFAULTS.OB_CPA;
let SO_SPEND = PRODUCTION_DEFAULTS.SO_SPEND;
let SO_CPA   = PRODUCTION_DEFAULTS.SO_CPA;
let HR_ROAS  = PRODUCTION_DEFAULTS.HR_ROAS;
let OB_ROAS  = PRODUCTION_DEFAULTS.OB_ROAS;
let SO_ROAS  = PRODUCTION_DEFAULTS.SO_ROAS;

/* The threshold keys exposed for the ACTIVE target metric. Spend floors are
 * always included; the efficiency band is CPA (lower-is-better) in CPA mode or
 * ROAS (higher-is-better) in ROAS mode. In CPA mode this is exactly the legacy
 * key set, so existing dashboards see no change. */
function _thresholdKeys(){
  return targetMetric() === 'roas'
    ? ['HR_SPEND','HR_ROAS','OB_SPEND','OB_ROAS','SO_SPEND','SO_ROAS']
    : ['HR_SPEND','HR_CPA','OB_SPEND','OB_CPA','SO_SPEND','SO_CPA'];
}

/* Read the active production thresholds as a plain object. Only the active
 * metric's bands are surfaced (CPA bands in CPA mode, ROAS bands in ROAS mode);
 * the shared spend floors are always present. */
function getProductionThresholds(){
  const all = _activeThresholdObj();
  const out = {};
  for (const k of _thresholdKeys()) out[k] = all[k];
  return out;
}
/* Apply a subset of thresholds. Only finite, non-negative numbers are accepted;
 * anything else leaves that threshold unchanged. Accepts both CPA and ROAS band
 * keys so a caller can set either metric's bands regardless of the active one.
 * Returns the active set. */
function setProductionThresholds(partial){
  const next = partial || {};
  /* When the Product filter is on a configured group, edits land on that group's
   * live thresholds; otherwise on the base globals. The classification SQL reads
   * the same group store, so an applied edit regrades that product. */
  const grp = _activeGroupThresholdStore();
  for (const k of ['HR_SPEND','HR_CPA','OB_SPEND','OB_CPA','SO_SPEND','SO_CPA','HR_ROAS','OB_ROAS','SO_ROAS']){
    if (!(k in next)) continue;
    const v = Number(next[k]);
    if (!Number.isFinite(v) || v < 0) continue;
    if (grp){ grp[k] = v; continue; }
    if (k === 'HR_SPEND') HR_SPEND = v;
    else if (k === 'HR_CPA') HR_CPA = v;
    else if (k === 'OB_SPEND') OB_SPEND = v;
    else if (k === 'OB_CPA') OB_CPA = v;
    else if (k === 'SO_SPEND') SO_SPEND = v;
    else if (k === 'SO_CPA') SO_CPA = v;
    else if (k === 'HR_ROAS') HR_ROAS = v;
    else if (k === 'OB_ROAS') OB_ROAS = v;
    else if (k === 'SO_ROAS') SO_ROAS = v;
  }
  return getProductionThresholds();
}
/* Restore the per-client (or built-in) defaults. Returns the active set. */
function resetProductionThresholds(){
  const name = activeThresholdGroup();
  if (name){
    _groupThresholdStore[name] = groupThresholdDefaults(name);
  } else {
    ({ HR_SPEND, HR_CPA, OB_SPEND, OB_CPA, SO_SPEND, SO_CPA, HR_ROAS, OB_ROAS, SO_ROAS } = PRODUCTION_DEFAULTS);
  }
  return getProductionThresholds();
}

/* ── Target metric selection (config-selectable, backward-compatible) ──
 * A dashboard may pick which efficiency metric headlines the account by defining,
 * BEFORE the scripts load (same guarded-global idiom as CONV_EXPR/GROUP_FILTERS):
 *   TARGET_METRIC — 'cpa' (default) or 'roas'. Unset ⇒ 'cpa', so every existing
 *                   dashboard behaves exactly as before.
 *   REVENUE_EXPR  — SQL expression for the mart's GATED revenue column
 *                   (default 'revenue'). ROAS must consume this gated column;
 *                   raw conversion_value is forbidden by policy.
 * Only 'roas' flips the mode — any other value falls back to 'cpa'. */
function targetMetric(){
  const t = (typeof TARGET_METRIC !== 'undefined' && TARGET_METRIC) ? String(TARGET_METRIC).toLowerCase() : 'cpa';
  return t === 'roas' ? 'roas' : 'cpa';
}
function revenueExpr(){ return (typeof REVENUE_EXPR !== 'undefined' && REVENUE_EXPR) ? String(REVENUE_EXPR) : 'revenue'; }

/* Weekly efficiency metric definitions */
const METRICS = {
  CPA:  { num: 'conv_cost_num', den: 'conv',        scale: 1,    dir: 'lower',  fmt: 'money', label: 'CPA' },
  CPC:  { num: 'spend',         den: 'clicks',       scale: 1,    dir: 'lower',  fmt: 'money', label: 'CPC' },
  CPM:  { num: 'spend',         den: 'impressions',  scale: 1000, dir: 'lower',  fmt: 'money', label: 'CPM' },
  CTR:  { num: 'clicks',        den: 'impressions',  scale: 100,  dir: 'higher', fmt: 'pct',   label: 'CTR' },
  /* ROAS = SUM(revenue) / spend. Higher is better (dir:'higher'); rendered as a
   * ratio (e.g. '4.8x'). Revenue comes from the gated `revenue` agg field, never
   * raw conversion_value. */
  ROAS: { num: 'revenue',       den: 'spend',        scale: 1,    dir: 'higher', fmt: 'ratio', label: 'ROAS' },
  /* Cost per 2-second view. TikTok-only, opt-in via TIKTOK.METRIC = 'CP2S' for a
   * brand account with no conversions to grade on. `den` is both the agg field and
   * the TikTok mart column. decimals: sub-$1 values show 3 dp ($0.061, not $0.06). */
  CP2S: { num: 'spend',         den: 'video_watched_2s', scale: 1, dir: 'lower', fmt: 'money', label: 'Cost / 2s view', decimals: 3 },
};

/* ── TikTok target metric (TIKTOK.METRIC) ──
 * A TikTok section can grade ads on a non-conversion metric instead of CPA/ROAS.
 * Only metrics listed here are accepted; anything else (or no TIKTOK.METRIC) is
 * null, which leaves the TikTok engine on the global CPA/ROAS target unchanged. */
const TT_CUSTOM_METRICS = ['CP2S'];
function ttTargetMetricKey(){
  const k = (typeof TIKTOK !== 'undefined' && TIKTOK && TIKTOK.METRIC) ? String(TIKTOK.METRIC).toUpperCase() : null;
  return k && TT_CUSTOM_METRICS.includes(k) ? k : null;
}
/* The TikTok section's target metric definition: the custom metric when set,
 * otherwise the global CPA/ROAS definition (so default copy is unchanged). */
function ttMetricDef(){ const k = ttTargetMetricKey(); return k ? METRICS[k] : targetMetricDef(); }
/* TikTok table-cell formatter for the lifetime metric column. */
function ttFmtMetricCell(v){ const k = ttTargetMetricKey(); return k ? fmtMetric(v, METRICS[k]) : fmtMetricCell(v); }

/* Resolve the active target metric's METRICS entry (CPA by default). */
function targetMetricDef(){ return targetMetric() === 'roas' ? METRICS.ROAS : METRICS.CPA; }

/* Chart colour palette — themeable via BRANDING (which is defined in the dashboard
 * config block, i.e. before this script loads). Every value defaults to the F10
 * palette, so a dashboard with no BRANDING renders identical colours to before.
 *   BRANDING.chartPrimary    hero series / "best" class      (default F10 lime)
 *   BRANDING.chartSecondary  secondary series / "ok" class   (default F10 blue)
 *   BRANDING.chartNegative   negative series / "worst" class (default F10 red)
 *   BRANDING.chartPalette    categorical series array (cohorts, power law, decomposition)
 *   BRANDING.chartAge        override the age-bucket colour map
 *   BRANDING.chartClass      override the Home Run / On Base / Strike Out colour map
 *   BRANDING.chartState      override individual movement-state colours by name
 * Note: genuine good/bad signalling (deltas, mix/efficiency waterfall) stays on the
 * --good/--bad CSS vars via colorFor(), and brand bars on --young-blood, so those
 * follow the chrome theme automatically and are not part of this palette. */
const _BRAND = (typeof BRANDING !== 'undefined' && BRANDING) ? BRANDING : {};
const CHART_PRIMARY   = _BRAND.chartPrimary   || '#c8ff00';
const CHART_SECONDARY = _BRAND.chartSecondary || '#4a90e2';
const CHART_NEGATIVE  = _BRAND.chartNegative  || '#fa023c';
const CHART_NEUTRAL   = '#b0b0b0';

const COHORT_COLORS = _BRAND.chartPalette ||
  ['#c8ff00','#fa023c','#4a90e2','#f5a623','#7ed321','#9b59b6','#1abc9c','#e67e22','#2ecc71','#e74c3c','#3498db','#f39c12'];
const AGE_COLORS    = _BRAND.chartAge ||
  { '0–14 Days': CHART_PRIMARY, '15–90 Days': CHART_SECONDARY, '90+ Days': '#4b000f' };
const CLASS_COLOR   = _BRAND.chartClass ||
  { 'Home Run': CHART_PRIMARY, 'On Base': CHART_SECONDARY, 'Strike Out': CHART_NEGATIVE,
    'Unclassified': CHART_NEUTRAL, 'Testing': '#9aa0a6', 'Zero Spend': CHART_NEUTRAL };

/* Ad state metadata: badge CSS class + chart colour. Colours default to the F10
 * set; BRANDING.chartState may override any subset by state name. */
const _STATE_COLORS = Object.assign(
  { 'Scaling Winner': '#7ed321', 'Efficient but Shrinking': CHART_SECONDARY, 'Fading': CHART_NEGATIVE,
    'New Entrant': '#9b59b6', 'Dropped Off': CHART_NEUTRAL, 'Steady': '#f5a623' },
  _BRAND.chartState || {});
const STATE_META = {
  'Scaling Winner':          { cls: 'b-scaling', color: _STATE_COLORS['Scaling Winner'] },
  'Efficient but Shrinking': { cls: 'b-shrink',  color: _STATE_COLORS['Efficient but Shrinking'] },
  'Fading':                  { cls: 'b-fading',  color: _STATE_COLORS['Fading'] },
  'New Entrant':             { cls: 'b-new',     color: _STATE_COLORS['New Entrant'] },
  'Dropped Off':             { cls: 'b-dropped', color: _STATE_COLORS['Dropped Off'] },
  'Steady':                  { cls: 'b-steady',  color: _STATE_COLORS['Steady'] },
};

/* ── Formatters ── */
function bqStr(v){ if(v==null) return null; if(typeof v==='object'&&v.value!==undefined) return String(v.value); return String(v); }
/* Sub-$10 values get 2 dp so a genuine sub-dollar figure (e.g. LinkedIn cost-per-
 * click, often $0.10-$0.70) doesn't round to '$0' or '$1' and read as missing/free.
 * $10+ stays whole-dollar, matching every existing dashboard's look unchanged.
 * Mirrors the same threshold fmtMetric()'s 'money' branch already uses for ROAS. */
function fmt$(n){ if(n==null||n===''||isNaN(n)) return '–'; const dp = Number(n)<10?2:0; return '$'+Number(n).toLocaleString('en-AU',{minimumFractionDigits:dp, maximumFractionDigits:dp}); }
function fmtPct(n, dp=1){ if(n==null||isNaN(n)) return '–'; return Number(n).toFixed(dp)+'%'; }
function fmtNum(n){ if(n==null||isNaN(n)) return '–'; return Number(n).toLocaleString('en-AU',{maximumFractionDigits:0}); }
function fmtRatio(n, dp=1){ if(n==null||isNaN(n)||!isFinite(n)) return '–'; return Number(n).toFixed(dp)+'x'; }
function fmtMetric(v, m){
  if(v==null||isNaN(v)||!isFinite(v)) return '–';
  const f = m && m.fmt;
  if(f==='money'){
    /* A metric with `decimals` (CP2S) shows sub-$1 values to that many places, at least 2 ($0.10, $0.061). */
    if(m.decimals!=null && Math.abs(v)<1) return '$'+Number(v).toLocaleString('en-AU',{minimumFractionDigits: 2, maximumFractionDigits: m.decimals});
    return '$'+Number(v).toLocaleString('en-AU',{maximumFractionDigits: v<10?2:0});
  }
  if(f==='ratio') return fmtRatio(v);
  return Number(v).toFixed(2)+'%';
}
/* Metric-aware table-cell formatter for the monthly lifetime/summary efficiency
 * metric (Power Law / Ad Decay / Ad Age). CPA mode renders exactly like the
 * legacy fmt$ (money, 0 dp) so CPA tables stay byte-for-byte unchanged; ROAS mode
 * renders the gated ratio (e.g. '4.8x'). Callers keep their own `> 0 ? … : '–'`
 * guard for non-positive values. */
function fmtMetricCell(v){ return targetMetric() === 'roas' ? fmtMetric(v, METRICS.ROAS) : fmt$(v); }
function fmtDate(s){ const str=bqStr(s); if(!str) return '–'; const [y,mo,d]=str.split('-').map(Number); const dt=new Date(Date.UTC(y,mo-1,d)); return dt.toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function isoOffset(isoDate, days){ const [y,mo,d]=isoDate.split('-').map(Number); const dt=new Date(Date.UTC(y,mo-1,d)); dt.setUTCDate(dt.getUTCDate()+days); return dt.toISOString().slice(0,10); }

/* ── Platform metric profiles ──
 * The creative marts differ by platform in which raw columns carry the video
 * attention gates. A profile maps the generic rate names (hook/hold/completion/
 * retention) onto the columns a given platform's mart exposes, so creativeRates()
 * stays platform-agnostic. Meta is the default and preserves prior behaviour
 * exactly (no hook gate; hold = 15s views). TikTok exposes real 2s/6s view gates,
 * so it gets a genuine hook (thumbstop) and a 6s hold rate that Meta cannot give. */
const PLATFORM_PROFILES = {
  meta: {
    hookCol:       null,              /* Meta logs a play on ~every impression, so no meaningful hook gate */
    holdCol:       'video_15s',       /* 15-sec / thruplay proxy */
    completionCol: 'video_p100',
    playsCol:      'video_plays',
    outboundCol:   'outbound_clicks',
    retentionCols: { p25:'video_p25', p50:'video_p50', p75:'video_p75', p100:'video_p100' },
    holdLabel:     'Hold %',
  },
  tiktok: {
    hookCol:       'video_watched_2s',   /* 2-sec views ÷ impr = real thumbstop rate */
    holdCol:       'video_watched_6s',   /* 6-sec views ÷ impr = hold */
    completionCol: 'video_views_p100',
    playsCol:      'video_play_actions',
    outboundCol:   null,                 /* TikTok mart has no outbound_clicks; CTR only */
    retentionCols: { p25:'video_views_p25', p50:'video_views_p50', p75:'video_views_p75', p100:'video_views_p100' },
    holdLabel:     'Hold % (6s)',
  },
  /* LinkedIn exposes no second-based view gate, but its `videoViews` metric IS an
   * early-attention gate (2 continuous seconds at 50% in view), so it is the honest
   * hook/thumbstop analogue — closer to TikTok's 2s than to Meta's play. There is no
   * time-based hold, so hold is the MIDPOINT quartile (50% of the video watched).
   * LinkedIn also has a true outbound click (`landingPageClicks`): its raw `clicks`
   * counts every click on the unit (profile, reactions, expands) and runs ~8% on the
   * live Sucasa account, so CTR alone would badly overstate intent — outbound CTR is
   * the click metric to read. Column names are the NORMALISED LinkedIn mart contract
   * (see the LinkedIn channel section of the README), which f10-linkedin.js also
   * produces from the shared all_clients_linkedin_ads tables in ACCOUNT_URN mode. */
  linkedin: {
    hookCol:       'video_views',        /* videoViews ÷ impr = 2s in-view thumbstop */
    holdCol:       'video_p50',          /* midpoint completions ÷ impr = hold */
    completionCol: 'video_p100',
    playsCol:      'video_starts',
    outboundCol:   'landing_page_clicks',
    retentionCols: { p25:'video_p25', p50:'video_p50', p75:'video_p75', p100:'video_p100' },
    holdLabel:     'Hold % (50%)',
  },
  /* Reddit: the normalised reddit_creative_reporting mart exposes 3s and 5s view gates
   * (hook = 3s views / impressions, hold = 5s views / impressions) and the four
   * quartile completions. No outbound click column, so CTR only. */
  reddit: {
    hookCol:       'video_watched_3s',
    holdCol:       'video_watched_5s',
    completionCol: 'video_p100',
    playsCol:      'video_started',
    outboundCol:   null,
    retentionCols: { p25:'video_p25', p50:'video_p50', p75:'video_p75', p100:'video_p100' },
    holdLabel:     'Hold % (5s)',
  },
};
if (typeof window !== 'undefined') window.PLATFORM_PROFILES = PLATFORM_PROFILES;

/* ── LinkedIn channel config (optional third channel) ──
 * The LinkedIn section is config-gated exactly like TikTok: no `LINKEDIN` config
 * object in the dashboard's index.html ⇒ the module, the nav group and the panels
 * do not exist. These helpers live here (not in f10-linkedin.js) because BOTH
 * f10-layout.js (nav + panel markup + benchmark copy) and f10-linkedin.js (SQL +
 * classification) need them, and a duplicated default-threshold literal is exactly
 * how the two drift apart.
 *
 * TWO MODES, and a client is in exactly one of them:
 *   1. PER-CLIENT MART (the TikTok-shaped default) — the client has their own
 *      `{PROJECT}.{DATASET}.{TABLE}` LinkedIn creative mart. DATASET defaults to the
 *      dashboard's own DATASET, TABLE to 'linkedin_creative_reporting'.
 *   2. SHARED ACCOUNT (`ACCOUNT_URN` set) — the client has NO LinkedIn mart and their
 *      spend sits in the shared `all_clients_linkedin_ads` dataset alongside other
 *      clients', separable only by ad-account URN (this is the real Skip case: their
 *      LinkedIn runs through the 'Sucasa Ad Account',
 *      urn:li:sponsoredAccount:510299552, and is in NO skip_* dataset). Setting
 *      ACCOUNT_URN switches the SQL builder to the shared tables and IGNORES
 *      DATASET/TABLE entirely — shared-account mode always wins.
 */
function linkedinEnabled(){ return typeof LINKEDIN !== 'undefined' && !!LINKEDIN; }
function linkedinConfig(){ return linkedinEnabled() ? LINKEDIN : {}; }
/* True when this dashboard reads the shared multi-client LinkedIn dataset scoped by
 * ad-account URN, rather than a per-client mart. */
function linkedinSharedAccount(){ return !!(linkedinConfig().ACCOUNT_URN); }
/* Ad-account URN, sanitised before it is inlined into SQL. LINKEDIN.ACCOUNT_URN is a
 * trusted, F10-authored dashboard constant (like DATASET/TABLE), but a URN is the one
 * value here that gets copied out of a client spreadsheet, so anything outside the
 * LinkedIn URN alphabet is stripped rather than concatenated into a query. */
function linkedinAccountUrn(){ return String(linkedinConfig().ACCOUNT_URN || '').replace(/[^A-Za-z0-9:_.-]/g, ''); }
/* Ad Production bands for LinkedIn. Deliberately NOT the Meta/TikTok defaults:
 * LinkedIn runs at a far smaller spend scale per creative and a far higher cost per
 * action (B2B auction), so the Meta HR_SPEND of $5,000 would admit ~one creative on a
 * real account. Calibrated against the live Sucasa LinkedIn account (8 months,
 * 20 creatives, median lifetime spend ≈ A$304, max ≈ A$6.8k). These are a starting
 * point, not a truth — set LINKEDIN.THRESHOLDS per client. */
const LI_THRESHOLD_DEFAULTS = { HR_SPEND: 2000, HR_CPA: 150, OB_SPEND: 750, OB_CPA: 250, SO_SPEND: 300, SO_CPA: 400, HR_ROAS: 4, OB_ROAS: 2, SO_ROAS: 1 };
function linkedinThresholds(){ return Object.assign({}, LI_THRESHOLD_DEFAULTS, linkedinConfig().THRESHOLDS || {}); }
if (typeof window !== 'undefined') window.LI_THRESHOLD_DEFAULTS = LI_THRESHOLD_DEFAULTS;

/* ── Creative-effectiveness metrics ──
 * The mart stores raw ad×day counts (video gates, outbound_clicks, plus
 * impressions/clicks). Rates are computed here at aggregation time so windowed
 * sums stay correct — never pre-divide then sum. All view rates use impressions
 * as the denominator: both Meta and TikTok auto-play, so a "play" fires on ~every
 * impression and is not a meaningful gate. The profile selects which columns feed
 * each rate; hook is null for platforms (Meta) with no early-view gate. Frequency
 * is intentionally absent — reach overlap is unknown once days are summed. */
function creativeRates(a, profile){
  const p = profile || PLATFORM_PROFILES.meta;
  const impr = (a && a.impressions) || 0;
  const pct = (n) => impr > 0 ? ((Number(n)||0) / impr) * 100 : null;
  const col = (name) => (name && a) ? a[name] : null;
  return {
    impressions: impr,
    hook:        p.hookCol ? pct(col(p.hookCol)) : null,      /* thumbstop; null when platform has no gate */
    hold:        pct(col(p.holdCol)),
    completion:  pct(col(p.completionCol)),
    ctr:         pct(a && a.clicks),
    outboundCtr: p.outboundCol ? pct(col(p.outboundCol)) : null,
    retention: {
      p25:  pct(col(p.retentionCols.p25)),
      p50:  pct(col(p.retentionCols.p50)),
      p75:  pct(col(p.retentionCols.p75)),
      p100: pct(col(p.retentionCols.p100)),
    },
    hasVideo: ((p.playsCol && a && a[p.playsCol]) || 0) > 0,
  };
}

/* Per-ad creative metrics registry. Table renderers populate this keyed by
 * ad_id so the hover preview can show metrics next to the creative. An optional
 * profile selects the platform column mapping (defaults to Meta). An optional
 * score payload (built by creativeScoreHover, US-003) rides along so the hover
 * can show the Creative Score breakdown from the SAME numbers the table used,
 * with no second computation. Callers with no score (e.g. the movement board)
 * omit it and the entry stays metrics-only, exactly as before. */
const F10_AD_METRICS = {};
if (typeof window !== 'undefined') window.F10_AD_METRICS = F10_AD_METRICS; /* expose: const is not auto-attached to window */
function registerAdMetrics(adId, agg, profile, score){
  if(adId == null) return;
  const m = creativeRates(agg, profile);
  if(score != null) m.score = score;
  F10_AD_METRICS[adId] = m;
}

/* Inline SVG sparkline for a 25/50/75/100 video-retention curve. Values are %
 * of impressions; scaled to the local max so the shape reads even when absolute
 * rates are low. Returns an <svg> string sized w×h. */
function retentionSparkline(ret, w, h){
  w = w || 132; h = h || 36;
  const pts = ret ? [ret.p25, ret.p50, ret.p75, ret.p100].map(v => v==null ? 0 : v) : [0,0,0,0];
  const max = Math.max(0.0001, ...pts);
  const step = w / (pts.length - 1);
  const coords = pts.map((v,i) => [ +(i*step).toFixed(1), +(h - (v/max)*(h-6) - 3).toFixed(1) ]);
  const line = coords.map((c,i) => (i?'L':'M')+c[0]+' '+c[1]).join(' ');
  const area = 'M0 '+h+' ' + coords.map(c => 'L'+c[0]+' '+c[1]).join(' ') + ' L'+w+' '+h+' Z';
  const dots = coords.map(c => `<circle cx="${c[0]}" cy="${c[1]}" r="2.2" fill="${CHART_PRIMARY}"/>`).join('');
  return `<svg class="f10-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`+
    `<path d="${area}" fill="${CHART_PRIMARY}21"/>`+
    `<path d="${line}" fill="none" stroke="${CHART_PRIMARY}" stroke-width="1.6"/>${dots}</svg>`;
}

/* ── DOM helpers ── */
function showEl(id){ document.getElementById(id).style.display=''; }
function hideEl(id){ document.getElementById(id).style.display='none'; }
function getCSS(v){ return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }

/* ── Table pagination ──
 * renderPagedTable(tbodyId, rowsHtml, pageSize=20, footerHtml='')
 * rowsHtml: array of <tr> HTML strings for data rows.
 * footerHtml: optional pinned row (e.g. Grand Total) always shown after the page. */
const _tablePages = {};
const _tableSort = {};   /* tbodyId -> { colIndex, ascending } for the active sort */

/* ── Ad search (client-side, filters the current view across all ad tables) ──
 * adSearchTerm is the raw lowercased text in the search box. Ad-row builders tag
 * their <tr> with data-adname (see adNameAttr); renderPagedTable filters on it.
 * Rows without the attribute (e.g. month-level summary tables) are never filtered.
 *
 * Matching ignores spacing and punctuation, because ad names are usually built
 * from underscores and run-together words ("100926_all_customer_static_movingbackin")
 * while people type plain phrases ("moving back in", "2% deposit"). Both sides are
 * reduced to letters and digits; the term is split on whitespace and every word
 * must appear in the row's key. The key covers the ad name plus the campaign and
 * ad set names, so a search for a campaign ("broker", "consideration") works too. */
let adSearchTerm = '';

/* Lowercase and keep only letters and digits (any script). */
function normaliseSearchText(s){
  return String(s == null ? '' : s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/* Split a typed search into normalised words; empty when nothing searchable. */
function adSearchTokens(term){
  return String(term == null ? '' : term).toLowerCase().split(/\s+/).map(normaliseSearchText).filter(Boolean);
}

/* Emit a data-adname attribute for an ad row's <tr> so the search filter can match
 * it without touching the visible cells. Pass the ad name first, then any other
 * names the row shows (campaign, ad set). Each name is normalised and joined with
 * '|', so a search word never matches across two names. The key holds only
 * letters, digits and '|', so it needs no attribute escaping. */
function adNameAttr(name, ...more){
  return `data-adname="${adSearchKey(name, ...more)}"`;
}

/* The search key for one ad: the same string adNameAttr writes on table rows.
 * Charts tag each mark with it so they match exactly like the tables. */
function adSearchKey(name, ...more){
  return [name].concat(more).map(normaliseSearchText).filter(Boolean).join('|');
}

/* True when a row key contains every word of the active search. */
function adSearchMatches(key, tokens){
  for(const t of tokens){ if(key.indexOf(t) === -1) return false; }
  return true;
}

/* Keep only rows that match the active ad search. Rows carrying no data-adname
 * attribute always pass, so non-ad tables are unaffected. */
function filterRowsBySearch(rowsHtml){
  const tokens = adSearchTokens(adSearchTerm);
  if(!tokens.length) return rowsHtml;
  return rowsHtml.filter(html => {
    const i = html.indexOf('data-adname="');
    if(i === -1) return true;
    const start = i + 13;
    const end = html.indexOf('"', start);
    return adSearchMatches(html.slice(start, end === -1 ? undefined : end), tokens);
  });
}

/* Wire one ad-search <input>. Every search box on the page (Meta, TikTok,
 * LinkedIn bars) shares adSearchTerm, so typing in one updates the others and
 * the filter carries across sections. onApply runs after the term changes. */
function wireAdSearchInput(input, onApply){
  if(!input) return;
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      adSearchTerm = input.value.trim().toLowerCase();
      document.querySelectorAll('.ctrl-search').forEach(el => { if(el !== input) el.value = input.value; });
      if (typeof window !== 'undefined' && window.F10A) F10A.track('ad_search', { has_term: adSearchTerm.length > 0 });
      onApply();
      refilterAdSearchCharts();
      runAdSearchHooks();
      scheduleAdSearchReload();
    }, 150);
  });
}

/* ── Ad search on charts ──
 * Charts that plot one mark per ad (Movement Map bubbles, Ad Production scatter
 * points, Ad Power Law bars) follow the search too. After building a chart, call
 * followAdSearch(slot, chart) for a chart whose points carry `_key`
 * (adSearchKey), or followAdSearch(slot, chart, keys) for a category chart,
 * where keys[i] belongs to labels[i] and to index i of every dataset. The full
 * data is kept on the chart and each search change re-filters from it, so no
 * re-query is needed. A redraw into the same slot replaces the old chart.
 * mode is passed to chart.update ('none' skips the animation). A chart can set
 * chart._adSearch.apply(keep) to filter in place instead of replacing data. */
const _adSearchCharts = {};

function followAdSearch(slot, chart, keys, mode){
  if(!chart || !chart.data) return;
  chart._adSearch = {
    keys: keys || null,
    labels: (chart.data.labels || []).slice(),
    data: chart.data.datasets.map(d => d.data.slice()),
  };
  _adSearchCharts[slot] = chart;
  applyAdSearchToChart(chart, mode);
}

function applyAdSearchToChart(chart, mode){
  const src = chart._adSearch;
  const tokens = adSearchTokens(adSearchTerm);
  const keep = key => !tokens.length || adSearchMatches(String(key || ''), tokens);
  if(src.apply){
    src.apply(keep);
  } else if(src.keys){
    const idx = src.keys.map((k, i) => keep(k) ? i : -1).filter(i => i !== -1);
    chart.data.labels = idx.map(i => src.labels[i]);
    chart.data.datasets.forEach((d, j) => { d.data = idx.map(i => src.data[j][i]); });
  } else {
    chart.data.datasets.forEach((d, j) => { d.data = src.data[j].filter(p => keep(p && p._key)); });
  }
  chart.update(mode);
}

/* Re-filter every live chart registered with followAdSearch. A destroyed or
 * detached chart is dropped from the registry. */
function refilterAdSearchCharts(){
  Object.keys(_adSearchCharts).forEach(slot => {
    const chart = _adSearchCharts[slot];
    if(!chart || !chart.canvas || chart.canvas.isConnected === false){ delete _adSearchCharts[slot]; return; }
    try { applyAdSearchToChart(chart); }
    catch(err){ console.error('Ad search: could not filter chart "' + slot + '":', err); }
  });
}

/* The revenue-integrity check is about the account's revenue tracking, so it
 * always reads every ad in the window. Summing only the ads an ad search matches
 * would raise a false warning whenever the matches happen to have no revenue. */
function windowRevenueBroken(ads){
  let revenue = 0, spend = 0;
  (ads || []).forEach(a => { revenue += (a.cur && a.cur.revenue) || 0; spend += (a.cur && a.cur.spend) || 0; });
  return revenueSignalBroken(revenue, spend);
}

/* Keep only the items whose search key matches the active search. keyFn returns
 * the key for one item (see adSearchKey). With no search, returns items as is. */
function adSearchFilter(items, keyFn){
  const tokens = adSearchTokens(adSearchTerm);
  if(!tokens.length) return items;
  return items.filter(it => adSearchMatches(String(keyFn(it) || ''), tokens));
}

/* Views computed in the browser from rows already loaded (Weekly Summary, the
 * Creative Effectiveness curve) register a redraw with onAdSearch(slot, fn). It
 * runs on every search change, straight after the charts re-filter. */
const _adSearchHooks = {};
function onAdSearch(slot, fn){ _adSearchHooks[slot] = fn; }
function runAdSearchHooks(){
  Object.keys(_adSearchHooks).forEach(slot => {
    try { _adSearchHooks[slot](); }
    catch(err){ console.error('Ad search: could not redraw "' + slot + '":', err); }
  });
}

/* Views whose totals are summed in SQL (Ad Decay, the Ad Age mix, Ads Launched
 * by month) cannot be filtered in the browser, so their queries carry the search
 * (adSearchWhere) and re-run when it changes. Each section registers a reloader
 * with onAdSearchReload(slot, fn) that re-queries its active tab and marks the
 * others stale. Reloads wait until typing pauses so each word is not a query. */
const AD_SEARCH_RELOAD_MS = 450;
const _adSearchReloaders = {};
let _adSearchReloadTimer = null;
function onAdSearchReload(slot, fn){ _adSearchReloaders[slot] = fn; }
function scheduleAdSearchReload(){
  clearTimeout(_adSearchReloadTimer);
  _adSearchReloadTimer = setTimeout(() => {
    Object.keys(_adSearchReloaders).forEach(slot => {
      try { _adSearchReloaders[slot](); }
      catch(err){ console.error('Ad search: could not reload "' + slot + '":', err); }
    });
  }, AD_SEARCH_RELOAD_MS);
}

/* SQL for the active search, matching exactly like adSearchKey: each name is
 * lowercased and reduced to letters and digits, the names are joined with '|',
 * and every search word must appear. groupCol is the ad set column ('adset_name'
 * on Meta, 'adgroup_name' on TikTok and LinkedIn). Words hold only letters and
 * digits, and are quoted anyway. Returns [] when there is no search. */
function adSearchClauses(groupCol){
  const tokens = adSearchTokens(adSearchTerm);
  if(!tokens.length) return [];
  const norm = col => `REGEXP_REPLACE(LOWER(IFNULL(CAST(${col} AS STRING), '')), r'[^\\p{L}\\p{N}]', '')`;
  const key = `CONCAT(${['ad_name', 'campaign_name', groupCol || 'adset_name'].map(norm).join(", '|', ")})`;
  return tokens.map(t => `STRPOS(${key}, ${sqlQuote(t)}) > 0`);
}
/* adSearchWhere('WHERE') starts a WHERE block; adSearchWhere() appends with AND. */
function adSearchWhere(lead, groupCol){
  const parts = adSearchClauses(groupCol);
  if(!parts.length) return '';
  return ' ' + (lead === 'WHERE' ? 'WHERE' : 'AND') + ' ' + parts.join(' AND ');
}

/* renderPagedTable(tbodyId, rowsHtml, pageSize=20, footerHtml='')
 * rowsHtml: array of <tr> HTML strings (the full, unfiltered data rows).
 * State keeps `src` (the builder's array, identity key) separate from `rows`
 * (the filtered + sorted working view that gets paged). footerHtml is a pinned
 * row (e.g. Grand Total); it is suppressed while an ad-name search is active on
 * an ad table so the total can't contradict the visible rows. */
function renderPagedTable(tbodyId, rowsHtml, pageSize, footerHtml){
  pageSize = pageSize || 20;
  footerHtml = footerHtml || '';
  const tbody = document.getElementById(tbodyId);
  if(!tbody) return;
  if(!_tablePages[tbodyId] || _tablePages[tbodyId].src !== rowsHtml){
    /* Fresh data from a builder: derive the filtered view, then reapply any
     * active sort so the user's chosen order — and the header ▲/▼ indicator —
     * survive refreshes and filter changes. */
    _tablePages[tbodyId] = { src: rowsHtml, rows: filterRowsBySearch(rowsHtml), page: 0, pageSize: pageSize, footerHtml: footerHtml };
    if(_tableSort[tbodyId]) applyTableSort(tbodyId, true);
  }
  const st = _tablePages[tbodyId];
  st.pageSize = pageSize;
  st.footerHtml = footerHtml;
  const view = st.rows;
  const hasAdRows = st.src.length > 0 && st.src[0].indexOf('data-adname="') !== -1;
  const foot = (adSearchTokens(adSearchTerm).length && hasAdRows) ? '' : footerHtml;
  const totalRows = view.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.max(0, Math.min(st.page, totalPages - 1));
  st.page = page;
  tbody.innerHTML = view.slice(page * pageSize, page * pageSize + pageSize).join('') + foot;
  const tableCard = tbody.closest('.table-card');
  if(!tableCard) return;
  let pager = tableCard.querySelector('.table-pagination[data-for="'+tbodyId+'"]');
  if(!pager){ pager = document.createElement('div'); pager.className='table-pagination'; pager.dataset.for=tbodyId; tableCard.appendChild(pager); }
  if(totalPages <= 1){ pager.style.display='none'; return; }
  pager.style.display='';
  pager.innerHTML = `<button class="pg-btn"${page===0?' disabled':''} data-prev>&#8592; Prev</button><span class="pg-info">Page ${page+1} of ${totalPages} &middot; ${totalRows} rows</span><button class="pg-btn"${page>=totalPages-1?' disabled':''} data-next>Next &#8594;</button>`;
  pager.querySelector('[data-prev]').addEventListener('click', ()=>{ st.page--; renderPagedTable(tbodyId, st.src, pageSize, footerHtml); });
  pager.querySelector('[data-next]').addEventListener('click', ()=>{ st.page++; renderPagedTable(tbodyId, st.src, pageSize, footerHtml); });
}

/* Re-apply the current ad-name search to every already-rendered paged table
 * without re-querying — used when the search box changes. */
function refilterAllTables(){
  Object.keys(_tablePages).forEach(id => {
    const st = _tablePages[id];
    if(!st) return;
    st.rows = filterRowsBySearch(st.src);
    if(_tableSort[id]) applyTableSort(id, true);
    st.page = 0;
    renderPagedTable(id, st.src, st.pageSize, st.footerHtml);
  });
}

/* ── Group filters ──
 * Dashboards may define GROUP_FILTERS = [{ col, label }, ...] to expose top-level
 * segment dropdowns (e.g. product line, marketplace). Selections scope every query
 * across all tabs. An unset/'__all__' selection means no filter on that dimension.
 */
const GROUP_ALL = '__all__';
const groupSelections = {}; /* col -> selected value (or GROUP_ALL) */

function groupFilters(){ return (typeof GROUP_FILTERS !== 'undefined' && Array.isArray(GROUP_FILTERS)) ? GROUP_FILTERS : []; }

/* SQL-escape a value for inlining inside single quotes (double any single quotes). */
function sqlQuote(v){ return "'" + String(v).replace(/'/g, "''") + "'"; }

/* Build a SQL fragment for the active group selections.
 * Pass { lead:'AND' } (default) to prefix each clause, or { lead:'WHERE' } to
 * start a WHERE block (subsequent clauses still use AND). Returns '' when nothing
 * is selected. */
function groupClauses(){
  return groupFilters()
    .filter(f => groupSelections[f.col] && groupSelections[f.col] !== GROUP_ALL)
    .map(f => `${f.col} = ${sqlQuote(groupSelections[f.col])}`);
}
function groupWhere(lead){
  const parts = groupClauses();
  if(!parts.length) return '';
  const prefix = lead === 'WHERE' ? 'WHERE' : 'AND';
  return ' ' + prefix + ' ' + parts.join(' AND ');
}

/* ── Ad status filter (currently-active ads) ──
 * statusFilter is 'all' (default) or 'active'. When 'active', queries are scoped
 * to ads whose latest Meta effective_status is ACTIVE, via the is_active column
 * on the creative_reporting mart. */
let statusFilter = 'all';
function statusClauses(){ return statusFilter === 'active' ? ['is_active'] : []; }

/* Combined query scope = group-segment filters + ad-status filter. Use this in
 * place of groupWhere() so both compose correctly and the WHERE/AND leading is
 * right whether or not any group filter is set:
 *   scopeWhere('WHERE') — start a fresh WHERE block (e.g. FROM t ${scopeWhere('WHERE')})
 *   scopeWhere()        — append to an existing WHERE (leads with AND)
 * Returns '' when nothing is active. */
function scopeClauses(){ return groupClauses().concat(statusClauses()); }
/* scopeWhere plus the ad search, for queries that sum totals across ads. */
function searchScopeWhere(lead){
  const parts = scopeClauses().concat(adSearchClauses('adset_name'));
  if(!parts.length) return '';
  const prefix = lead === 'WHERE' ? 'WHERE' : 'AND';
  return ' ' + prefix + ' ' + parts.join(' AND ');
}
function scopeWhere(lead){
  const parts = scopeClauses();
  if(!parts.length) return '';
  const prefix = lead === 'WHERE' ? 'WHERE' : 'AND';
  return ' ' + prefix + ' ' + parts.join(' AND ');
}
/* scopeWhere plus the Campaign type filter. Only the Scale & Cut tab uses it,
 * so every other tab stays byte-identical whether or not CONFIDENCE_LINES is set. */
function scaleCutScopeWhere(lead){
  const parts = scopeClauses().concat(segmentClauses());
  if(!parts.length) return '';
  const prefix = lead === 'WHERE' ? 'WHERE' : 'AND';
  return ' ' + prefix + ' ' + parts.join(' AND ');
}

/* ── Display config: conversion label + "How to read" tab notes ──
 * Optional, all defaulting to today's behaviour so existing dashboards are
 * unchanged (same guarded-global idiom as GROUP_FILTERS above). A dashboard may
 * define, BEFORE the scripts load:
 *   CONV_LABEL         — singular noun for what a "conversion" is for this
 *                        account (e.g. 'Purchase', 'Lead'). Default 'Conversion'.
 *                        Used ONLY in the how-to-read note copy — it does NOT
 *                        change any table header, tile, or dropdown label.
 *   CONV_LABEL_PLURAL  — plural form. Defaults to CONV_LABEL + 's'.
 *   SHOW_HOW_TO_NOTES  — when true, renderLayout() shows a plain-English
 *                        "How to read this tab" note (plus the conversion
 *                        definition) at the top of every tab. Default false.
 */
function convLabel(){ return (typeof CONV_LABEL !== 'undefined' && CONV_LABEL) ? String(CONV_LABEL) : 'Conversion'; }
function convLabelPlural(){
  if (typeof CONV_LABEL_PLURAL !== 'undefined' && CONV_LABEL_PLURAL) return String(CONV_LABEL_PLURAL);
  const s = convLabel();
  return /s$/i.test(s) ? s : s + 's';
}
function showHowToNotes(){ return (typeof SHOW_HOW_TO_NOTES !== 'undefined') && SHOW_HOW_TO_NOTES === true; }

/* ── Ad state display labels ──────────────────────────────────────────────
 * The state keys produced by classify() are internal and never change: every
 * lookup into STATE_META, BRANDING.chartState and the legend ordering keys off
 * them. A dashboard may rename what a PERSON reads by defining, before the
 * scripts load:
 *
 *   const STATE_LABELS = { 'Dropped Off': 'Zero Spend' };
 *
 * Only the mapped states are renamed; anything absent renders under its own
 * name. With no STATE_LABELS every dashboard reads exactly as it does today.
 *
 * Renaming here and not in classify() is deliberate. If the key moved, a client
 * config that themed 'Dropped Off' would silently stop matching and that state
 * would lose its colour. */
function stateLabels(){
  return (typeof STATE_LABELS !== 'undefined' && STATE_LABELS) ? STATE_LABELS : {};
}
function stateLabel(state){
  const map = stateLabels();
  return Object.prototype.hasOwnProperty.call(map, state) ? String(map[state]) : state;
}

/* ── Metric and state definitions (hover text) ────────────────────────────
 * Plain-English definitions surfaced as hover text on state badges, the board
 * legend and the summary tiles. The state wording below describes what
 * classify() actually does, so the two cannot drift: read it against the
 * classifier if you change either.
 *
 * A dashboard may override or extend any entry before the scripts load:
 *   const STATE_DEFINITIONS  = { 'Dropped Off': 'Custom wording.' };
 *   const METRIC_DEFINITIONS = { spend: 'Custom wording.' };
 *
 * Hover text is on by default: it is inert additional context on an element a
 * person is already looking at, and it costs nothing when unused. Set
 * SHOW_DEFINITIONS = false to turn it off for a dashboard. */
const _STATE_DEFINITIONS = {
  'Scaling Winner':
    'Spend grew more than the movement band and efficiency did not get materially worse. The ad is taking more budget and holding its result.',
  'Efficient but Shrinking':
    'Efficiency improved but spend fell more than the movement band. The ad is working better and getting less budget, so it is usually worth pushing.',
  'Fading':
    'Efficiency got materially worse, or the ad spent this window with no measurable result at all.',
  'New Entrant':
    'Spent nothing in the prior window and spent in this one. Too new to judge on efficiency yet.',
  'Dropped Off':
    'Spent nothing in this window after clearing the noise floor in the prior one. On Meta an active ad almost always picks up at least some spend, so this nearly always means the ad was turned off.',
  'Steady':
    'Neither spend nor efficiency moved more than the movement band. The ad is holding its position.',
};
const _METRIC_DEFINITIONS = {
  spend:       'Total media cost across every ad in the current window.',
  conversions: 'Total conversions across every ad in the current window, on whatever conversion this dashboard is configured to count.',
  impressions: 'Number of times an ad from this account was served in the current window.',
  cpa:         'Cost per conversion: spend divided by conversions. Lower is better.',
  cpc:         'Cost per click: spend divided by clicks. Lower is better.',
  cpm:         'Cost per thousand impressions: what it costs to reach a thousand people. Lower is better.',
  ctr:         'Click-through rate: clicks divided by impressions. Higher is better.',
  roas:        'Return on ad spend: revenue divided by spend. Higher is better.',
  revenue:     'Revenue attributed to these ads in the current window.',
  'home run':  'An ad that cleared the Home Run spend floor and beat the Home Run efficiency target. These are the ads worth scaling and worth making more of.',
  'on base':   'An ad that cleared the On Base spend floor and beat the On Base efficiency target. Working, but not yet at Home Run level.',
  'strike out':'An ad that spent enough to be judged and missed the efficiency target, including ads that spent real money and converted nothing.',
  testing:     'An ad that has spent something but not yet enough to be judged fairly against the thresholds.',
  'zero spend':'An ad with no spend in the current window. On Meta this nearly always means the ad was turned off.',
};
function showDefinitions(){ return (typeof SHOW_DEFINITIONS === 'undefined') || SHOW_DEFINITIONS !== false; }
function stateDefinition(state){
  const over = (typeof STATE_DEFINITIONS !== 'undefined' && STATE_DEFINITIONS) ? STATE_DEFINITIONS : {};
  return over[state] || _STATE_DEFINITIONS[state] || '';
}
function metricDefinition(key){
  const k = String(key || '').toLowerCase();
  const over = (typeof METRIC_DEFINITIONS !== 'undefined' && METRIC_DEFINITIONS) ? METRIC_DEFINITIONS : {};
  return over[k] || _METRIC_DEFINITIONS[k] || '';
}
/* Escaped `title=""` attribute for a definition, or '' when there is none or
 * definitions are off. Returned WITH a leading space so it drops straight into
 * a tag: `<span${defAttr(...)}>`. */
function defAttr(text){
  if(!showDefinitions() || !text) return '';
  const esc = String(text).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return ` title="${esc}"`;
}
function stateDefAttr(state){ return defAttr(stateDefinition(state)); }
function metricDefAttr(key){ return defAttr(metricDefinition(key)); }

/* ── Zero-spend filter ────────────────────────────────────────────────────
 * Hides ads that spent nothing in the current window from the Movement Board
 * and Movement Map. These are the ads classify() marks 'Dropped Off': they
 * cleared the noise floor last window and spent nothing this one, which on Meta
 * nearly always means somebody switched them off. They are real history but
 * they crowd out the ads a person can still act on.
 *
 * This is a DISPLAY filter, applied after classification rather than in SQL,
 * because 'Dropped Off' is computed client-side by comparing two windows and
 * has no column to filter on.
 *
 * Opt in per dashboard with SHOW_ZERO_SPEND_FILTER = true, which adds the
 * control. Dashboards that do not set it get no control and no filtering, so
 * nothing changes for them. */
let hideZeroSpend = false;
function zeroSpendFilterEnabled(){
  return (typeof SHOW_ZERO_SPEND_FILTER !== 'undefined') && SHOW_ZERO_SPEND_FILTER === true;
}
/* True when this ad had no spend in the current window. Uses the same 1e-6
 * epsilon as classify() so the two agree on what counts as zero. */
function isZeroSpendAd(a){ return !(a && a.sCur > 1e-6); }
function applyZeroSpendFilter(movers){
  if(!zeroSpendFilterEnabled() || !hideZeroSpend) return movers;
  return movers.filter(a => !isZeroSpendAd(a));
}

/* ── Movement Board state filter ───────────────────────────────────────────
 * A dropdown that narrows the Movement Board to a single ad state (Scaling
 * Winner, Fading, New Entrant, Efficient but Shrinking, Dropped Off, Steady).
 * Opt in per dashboard with SHOW_STATE_FILTER = true. Like the zero-spend
 * filter it is a DISPLAY filter applied after classification, and it acts on
 * the Movement Board only; the Movement Map keeps the full distribution so its
 * per-state shape stays readable. The sentinel '__all__' means no state filter.
 *
 * The dropdown VALUE is the internal state key (what classify() produces and
 * STATE_META / STATE_LABELS key off); the dropdown LABEL is the display name via
 * stateLabel(), so a renamed state (e.g. Dropped Off -> Zero Spend) reads the way
 * the rest of the board does. */
const STATE_FILTER_ALL = '__all__';
let stateFilter = STATE_FILTER_ALL;
/* Board legend / filter order, single-sourced so the dropdown and the legend
 * cannot drift. */
const STATE_ORDER = ['Scaling Winner','Fading','New Entrant','Efficient but Shrinking','Dropped Off','Steady'];
function stateFilterEnabled(){
  return (typeof SHOW_STATE_FILTER !== 'undefined') && SHOW_STATE_FILTER === true;
}
function stateFilterActive(){ return stateFilterEnabled() && stateFilter !== STATE_FILTER_ALL; }
function applyStateFilter(movers){
  if(!stateFilterActive()) return movers;
  return movers.filter(a => a.state === stateFilter);
}
/* <option> set for the state dropdown: "All states" plus one per state in
 * STATE_ORDER, value = internal key, text = display label. */
function stateFilterOptionsHTML(){
  const opts = STATE_ORDER.map(sname =>
    `<option value="${sname}">${stateLabel(sname)}</option>`).join('');
  return `<option value="${STATE_FILTER_ALL}" selected>All states</option>` + opts;
}

/* ── BQ fetch — expects BQ_FUNCTION to be defined by the dashboard ── */
/* Query results are kept for the session, keyed by the SQL text, so going back
 * to an earlier search, filter or tab is instant. Refresh clears it. */
const QUERY_CACHE_MAX = 100;
const _queryCache = new Map();
function clearQueryCache(){ _queryCache.clear(); }
async function runQuery(sql){
  if(_queryCache.has(sql)){ const hit = _queryCache.get(sql); _queryCache.delete(sql); _queryCache.set(sql, hit); return hit; }
  const p = fetchQuery(sql);
  _queryCache.set(sql, p);
  if(_queryCache.size > QUERY_CACHE_MAX) _queryCache.delete(_queryCache.keys().next().value);
  try { return await p; }
  catch(err){ _queryCache.delete(sql); throw err; }
}
async function fetchQuery(sql){ const r=await fetch(BQ_FUNCTION,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:sql})}); if(!r.ok) throw new Error(await r.text()); return r.json(); }

/* ── Aggregation helpers ── */
/* `revenue` is the gated revenue field (sourced from REVENUE_EXPR, default the
 * mart's 'revenue' column) — deliberately NOT `conv_value`, so it can never be
 * confused with the policy-forbidden raw conversion_value. It is summed with
 * `|| 0` so CPA-mode rows (which carry no revenue) contribute 0 and never poison
 * the aggregate into NaN. */
function emptyAgg(){ return { spend:0, impressions:0, clicks:0, conv:0, conv_cost_num:0, revenue:0 }; }
function addRow(a, r){ a.spend+=r.spend; a.impressions+=r.impressions; a.clicks+=r.clicks; a.conv+=r.conv; a.conv_cost_num+=r.conv_cost_num; a.revenue += r.revenue || 0; }
function metricValue(agg, m){ const den=agg[m.den]; if(!den) return null; return (agg[m.num]/den)*m.scale; }

/* ── Noise floor ── */
function passesFloor(agg, c){
  if(c.floorMode==='cpaMult') return agg.spend >= c.targetCpa * c.mult;
  if(c.floorMode==='fixed')   return agg.spend >= c.fixedSpend;
  if(c.floorMode==='conv')    return agg.conv  >= c.minConv;
  return true;
}

/* ── Ad state classifier ── */
function classify(ad, c){
  const m=c.metric;
  const qCur=passesFloor(ad.cur,c), qPri=passesFloor(ad.pri,c);
  const sCur=ad.cur.spend, sPri=ad.pri.spend;
  const mCur=metricValue(ad.cur,m), mPri=metricValue(ad.pri,m);
  let improvePct=null;
  if(mCur!=null&&mPri!=null&&mPri!==0){ improvePct=(m.dir==='lower')?(mPri-mCur)/mPri:(mCur-mPri)/mPri; }
  let state;
  if(sPri<1e-6&&sCur>0) state='New Entrant';
  else if(sCur<1e-6&&qPri) state='Dropped Off';
  else if(mCur==null&&sCur>0) state='Fading';
  else {
    const spendChg=sPri>0?(sCur-sPri)/sPri:0;
    const spendUp=spendChg>BAND, spendDown=spendChg<-BAND;
    const mImp=improvePct!=null&&improvePct>BAND, mWorse=improvePct!=null&&improvePct<-BAND;
    if(spendUp&&!mWorse) state='Scaling Winner';
    else if(mImp&&spendDown) state='Efficient but Shrinking';
    else if(mWorse) state='Fading';
    else state='Steady';
  }
  return { ...ad, qCur, qPri, sCur, sPri, mCur, mPri, improvePct, state,
    spendDelta: sCur-sPri,
    metricDelta: (mCur!=null&&mPri!=null) ? mCur-mPri : null };
}

/* ── Ad Production tier classification (metric-aware, single-sourced) ──
 * ONE SQL CASE expression grades an ad into Home Run / On Base / Strike Out /
 * Unclassified. It is used by BOTH the Production scatter (per-ad CTE) AND the
 * monthly rollup (unique_ads CTE), so the tier labels are produced once in the
 * query layer and consumed verbatim by the display shell — the shell never
 * recomputes bands (hq-classifier-own-labels-single-source).
 *
 * Polarity is metric-aware via the active target metric:
 *   CPA  (dir:'lower')  — Home Run / On Base are CPA CEILINGS to stay under
 *                         (metric > 0 AND metric < band); Strike Out is a floor
 *                         to exceed (metric > SO_CPA).
 *   ROAS (dir:'higher') — Home Run / On Base are ROAS FLOORS to clear
 *                         (metric > band); Strike Out is a ceiling to fall under
 *                         (metric < SO_ROAS). A real-spend / zero-revenue ad has
 *                         roas 0 < SO_ROAS and correctly grades Strike Out.
 *
 * Column names are passed in (spendCol, metricCol) so the same fragment is valid
 * in either query shape. NEVER hardcode one shape's column names — the scatter
 * per-ad CTE and the rollup unique_ads CTE alias the metric differently, and a
 * hardcoded name would silently break the rollup COUNTIF classification counts. */
/* ── Full-coverage tiers ──────────────────────────────────────────────────
 * The default CASE grades an ad Home Run / On Base / Strike Out and drops
 * everything else into 'Unclassified'. Two kinds of ad land there, and they are
 * not the same thing:
 *
 *   1. An ad that spent real money and converted NOTHING. In CPA mode its
 *      metric is NULL (spend / 0), so it fails the Home Run and On Base tests
 *      (which need metric > 0) AND the Strike Out test (metric > SO_CPA is NULL,
 *      never true). An ad that burned budget for no result is the clearest
 *      strike out there is, and today it is invisible.
 *   2. An ad that has not spent enough to be judged at all.
 *
 * Because both fall in the same bucket, the graded rates cannot be read as
 * shares of the ad base: Home Run + On Base + Strike Out never sums to 100%,
 * and the strike-out rate understates reality.
 *
 * Set FULL_COVERAGE_TIERS = true to grade every ad into exactly one of five
 * tiers that DO partition the base:
 *
 *   Home Run    spend >= HR_SPEND and the metric beats the Home Run target
 *   On Base     spend >= OB_SPEND and the metric beats the On Base target
 *   Strike Out  spend >= SO_SPEND and it did not, INCLUDING zero-conversion ads
 *   Testing     spent something, but under the gate to be judged fairly
 *   Zero Spend  no spend at all
 *
 * Left off (the default), the CASE is byte-for-byte what it was, so every
 * existing dashboard grades identically. */
function fullCoverageTiers(){
  return (typeof FULL_COVERAGE_TIERS !== 'undefined') && FULL_COVERAGE_TIERS === true;
}
/* The tier labels the active CASE can emit, in display order. Chart code builds
 * its buckets from this rather than hardcoding a list, so turning the flag on
 * cannot leave a tier without a bucket to land in. */
function classificationTiers(){
  return fullCoverageTiers()
    ? ['Home Run', 'On Base', 'Strike Out', 'Testing', 'Zero Spend']
    : ['Home Run', 'On Base', 'Strike Out', 'Unclassified'];
}

/* ── Per-product (per-group) thresholds ───────────────────────────────────
 * A multi-product account can convert on different actions per product, so one
 * cost scale cannot grade them all. Stake is the case in point: Trade converts
 * on app installs (~$60 each) while SMSF converts on Calendly bookings (~$255
 * each), roughly 8x apart. A single Home Run / On Base ceiling would strike out
 * every SMSF ad for missing an install-priced target it was never running for.
 *
 * A dashboard opts in by defining, before the scripts load:
 *
 *   const THRESHOLDS_BY_GROUP = {
 *     col: 'group_name',            // a real mart column to switch on
 *     groups: {
 *       SMSF: { HR_SPEND: 3000, HR_CPA: 300, OB_SPEND: 1000, OB_CPA: 1000, SO_SPEND: 1000 },
 *     },
 *   };
 *
 * A listed group grades on its own thresholds; a partial override inherits the
 * rest from the base THRESHOLDS. Any unlisted group, and NULL, falls through to
 * the base thresholds. With no config the behaviour and the emitted SQL are
 * exactly what they were.
 *
 * This governs only the Ad Production tier grading (the Meta production tab).
 * The weekly Movement states never used these thresholds, and the TikTok tab
 * keeps its own single TT_TH scale. */
function thresholdGroups(){
  const cfg = (typeof THRESHOLDS_BY_GROUP !== 'undefined' && THRESHOLDS_BY_GROUP) ? THRESHOLDS_BY_GROUP : null;
  if (!cfg || !cfg.col || !cfg.groups) return null;
  /* col is interpolated straight into SQL, so it must be a plain identifier. A
   * bad value disables per-group thresholds (falls back to base) rather than
   * risking an injected or malformed query. */
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cfg.col)){
    console.warn('THRESHOLDS_BY_GROUP.col is not a plain column identifier; ignoring per-group thresholds:', cfg.col);
    return null;
  }
  const groups = {};
  for (const [k, v] of Object.entries(cfg.groups)){
    if (v && typeof v === 'object') groups[k] = v;
  }
  if (!Object.keys(groups).length) return null;
  return { col: cfg.col, groups };
}
function thresholdGroupCol(){ const g = thresholdGroups(); return g ? g.col : null; }

/* Live, editable per-group thresholds. Seeded lazily from THRESHOLDS_BY_GROUP
 * overrides merged over the base config defaults (PRODUCTION_DEFAULTS), kept
 * separate from the base HR_SPEND... globals so a live edit to one product never
 * touches another. classificationCaseSQL and the Ad Production editor both read
 * this, so an applied edit regrades that product. */
const _groupThresholdStore = {};
function groupThresholdDefaults(name){
  const g = thresholdGroups();
  const ov = (g && g.groups[name]) || {};
  return Object.assign({}, PRODUCTION_DEFAULTS, ov);
}
function _seedGroupThresholds(){
  const g = thresholdGroups();
  if (!g) return;
  for (const name of Object.keys(g.groups)){
    if (!_groupThresholdStore[name]) _groupThresholdStore[name] = groupThresholdDefaults(name);
  }
}
/* The live threshold object for a configured group, or null if not configured. */
function getGroupThresholds(name){
  _seedGroupThresholds();
  return _groupThresholdStore[name] || null;
}

/* Which group, if any, the Ad Production panel currently reflects: the value of
 * the group filter on the threshold column, but only when it is a configured
 * group. Product = All (or a group with no override) reflects the base
 * thresholds. This governs ONLY what the editor, benchmark copy and scatter
 * guide lines show and edit; the classification SQL is always per-row and grades
 * every product on its own thresholds regardless of the filter. */
function activeThresholdGroup(){
  const g = thresholdGroups();
  if (!g) return null;
  const sel = (typeof groupSelections !== 'undefined') ? groupSelections[g.col] : null;
  if (!sel || sel === GROUP_ALL) return null;
  return Object.prototype.hasOwnProperty.call(g.groups, sel) ? sel : null;
}
/* The live store object the editor should write to (a group's set), or null when
 * the base globals are the active context. */
function _activeGroupThresholdStore(){
  const name = activeThresholdGroup();
  return name ? getGroupThresholds(name) : null;
}
/* The active threshold values as a plain object: a group's set when one is in
 * focus, else a snapshot of the base globals. Read-only view for display. */
function _activeThresholdObj(){
  const grp = _activeGroupThresholdStore();
  return grp || { HR_SPEND, HR_CPA, OB_SPEND, OB_CPA, SO_SPEND, SO_CPA, HR_ROAS, OB_ROAS, SO_ROAS };
}

/* SQL fragment that carries the threshold group column into a per-ad grouped
 * CTE, so classificationCaseSQL can switch on it in the outer SELECT. The CTEs
 * GROUP BY ad_id, and each ad belongs to one group, so ANY_VALUE is exact.
 * Returns '' when no per-group thresholds are configured, so existing query
 * shapes are untouched. */
function thresholdGroupSelect(){
  const g = thresholdGroups();
  return g ? `, ANY_VALUE(${g.col}) AS ${g.col}` : '';
}

/* Single-quoted SQL string literal, doubling any embedded quote. */
function _sqlStr(v){ return `'${String(v).replace(/'/g, "''")}'`; }

/* The live base thresholds as a plain object (both metrics' bands). */
function _baseThresholdObj(){
  return { HR_SPEND, HR_CPA, OB_SPEND, OB_CPA, SO_SPEND, SO_CPA, HR_ROAS, OB_ROAS, SO_ROAS };
}

/* The tier CASE for ONE threshold set. Everything metric-aware and the
 * full-coverage switch live here; classificationCaseSQL composes one or many of
 * these. Byte-identical to the previous inline logic when passed the base
 * thresholds. */
function _tierCaseSQL(spendCol, metricCol, th){
  const roas = targetMetric() === 'roas';
  const hr = roas
    ? `WHEN ${spendCol} >= ${th.HR_SPEND} AND ${metricCol} > ${th.HR_ROAS} THEN 'Home Run'`
    : `WHEN ${spendCol} >= ${th.HR_SPEND} AND ${metricCol} > 0 AND ${metricCol} < ${th.HR_CPA} THEN 'Home Run'`;
  const ob = roas
    ? `WHEN ${spendCol} >= ${th.OB_SPEND} AND ${metricCol} > ${th.OB_ROAS} THEN 'On Base'`
    : `WHEN ${spendCol} >= ${th.OB_SPEND} AND ${metricCol} > 0 AND ${metricCol} < ${th.OB_CPA} THEN 'On Base'`;
  if (fullCoverageTiers()){
    /* Strike Out has no metric test here on purpose: anything that cleared the
     * spend gate and did not qualify above is a strike out, INCLUDING the
     * zero-conversion ads whose metric is NULL. That is what makes the five
     * tiers a partition. */
    return `CASE ${hr} ${ob}`
         + ` WHEN ${spendCol} >= ${th.SO_SPEND} THEN 'Strike Out'`
         + ` WHEN ${spendCol} > 0 THEN 'Testing'`
         + ` ELSE 'Zero Spend' END`;
  }
  const so = roas
    ? `WHEN ${spendCol} >= ${th.SO_SPEND} AND ${metricCol} < ${th.SO_ROAS} THEN 'Strike Out'`
    : `WHEN ${spendCol} >= ${th.SO_SPEND} AND ${metricCol} > ${th.SO_CPA} THEN 'Strike Out'`;
  return `CASE ${hr} ${ob} ${so} ELSE 'Unclassified' END`;
}

function classificationCaseSQL(spendCol, metricCol){
  const base = _baseThresholdObj();
  const grp = thresholdGroups();
  if (!grp) return _tierCaseSQL(spendCol, metricCol, base);
  /* Per-group: an outer CASE on the group column dispatches each listed group to
   * a tier CASE built with that group's thresholds (its overrides merged over
   * the base, so a partial override inherits the rest). Every unlisted group,
   * and NULL, lands in the ELSE on the base thresholds. This grades correctly
   * even with the Product filter on "All", because the dispatch is per row. */
  const branches = Object.keys(grp.groups).map((name) => {
    const th = getGroupThresholds(name);
    return `WHEN ${grp.col} = ${_sqlStr(name)} THEN (${_tierCaseSQL(spendCol, metricCol, th)})`;
  });
  return `CASE ${branches.join(' ')} ELSE (${_tierCaseSQL(spendCol, metricCol, base)}) END`;
}

/* Column alias the classifier's metric column carries in the active mode. CPA
 * mode keeps `lifetime_cpa` (so every existing CPA render site is untouched);
 * ROAS mode uses `lifetime_roas`. */
function lifetimeMetricCol(){ return targetMetric() === 'roas' ? 'lifetime_roas' : 'lifetime_cpa'; }

/* SQL expression for an ad's lifetime efficiency metric (no alias). CPA mode is
 * spend / conversions (lower is better); ROAS mode is gated revenue / spend
 * (higher is better), reading the gated ${REVENUE_EXPR} column — never raw
 * conversion_value. `revenue` is referenced ONLY in ROAS mode, so CPA-mode marts
 * without a revenue column are never queried for it. spendExpr is the ad's
 * lifetime-spend SQL (e.g. ANY_VALUE(lifetime_spend)); convExpr the summed-
 * conversions SQL. */
function lifetimeMetricSQL(spendExpr, convExpr){
  return targetMetric() === 'roas'
    ? `SAFE_DIVIDE(SUM(${revenueExpr()}), NULLIF(${spendExpr}, 0))`
    : `SAFE_DIVIDE(${spendExpr}, NULLIF(${convExpr}, 0))`;
}

/* ── Scatter axis ── */
/* Upper bound for the Production spend axis, as a function of the top spender:
 * if the biggest spender clears the Home Run threshold, give it $1,000 of
 * headroom; otherwise frame the chart around the threshold itself. */
function scatterMaxSpend(topSpend){
  return topSpend > HR_SPEND ? topSpend + 1000 : HR_SPEND * 1.2;
}

/* ── Universal table sorting ──────────────────────────────────────────────
 * Click any column header to sort that table; click again to reverse. On the
 * first click numeric and date columns sort high→low (newest first) and text
 * columns A→Z. A ▲/▼ indicator marks the active column. Wired once via event
 * delegation so it covers every table, including those re-rendered after data
 * loads. Blank / "—" / "–" cells always sink to the bottom.
 *
 * For paginated tables the FULL dataset (_tablePages[id].rows) is sorted, not
 * just the visible page, then the table jumps back to page 1. The active sort
 * is remembered per table so it survives data refreshes. */
const MONTH_IDX = { jan:0, feb:1, mar:2, apr:3, may:4, jun:5, jul:6, aug:7, sep:8, oct:9, nov:10, dec:11 };

/* Classify a cell as date, number, or text so each sorts correctly. Dates use
 * the formats this library renders: "12 Jun 2026", "Jun 2026", or ISO. */
function cellSortValue(cell){
  const txt = (cell ? cell.textContent : '').trim();
  const empty = txt === '' || txt === '—' || txt === '–';
  let isDate = false, time = 0;
  if(!empty){
    let m = txt.match(/^(?:(\d{1,2})\s+)?([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})$/); /* day-month-year or month-year */
    if(m && MONTH_IDX[m[2].toLowerCase()] !== undefined){
      isDate = true; time = Date.UTC(+m[3], MONTH_IDX[m[2].toLowerCase()], m[1] ? +m[1] : 1);
    } else if((m = txt.match(/^(\d{4})-(\d{2})-(\d{2})$/))){          /* ISO yyyy-mm-dd */
      isDate = true; time = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    }
  }
  /* Numeric only if the whole cell is a number (allowing $ , % . - and parens),
   * so "12 Jun 2026" is never mistaken for 122026. */
  const numericLike = !empty && !isDate && /^[-+]?\$?\(?-?[\d,]*\.?\d+\)?%?$/.test(txt.replace(/\s/g, ''));
  const num = numericLike ? parseFloat(txt.replace(/[^0-9.\-]/g, '')) : NaN;
  const isNum = numericLike && !isNaN(num);
  return { txt, empty, isDate, time, num, isNum };
}

function compareSortValues(a, b, ascending){
  if(a.empty && b.empty) return 0;
  if(a.empty) return 1;            /* blanks always last, regardless of direction */
  if(b.empty) return -1;
  let cmp;
  if(a.isDate && b.isDate) cmp = a.time - b.time;
  else if(a.isNum && b.isNum) cmp = a.num - b.num;
  else cmp = a.txt.localeCompare(b.txt, undefined, { numeric: true, sensitivity: 'base' });
  return ascending ? cmp : -cmp;
}

/* First-click direction: text → ascending (A→Z); numbers/dates → descending. */
function defaultAscending(sample){ return !(sample.isNum || sample.isDate); }

/* Sort an array of <tr> HTML strings by a column. Cell values are parsed once. */
function sortRowsHtml(rowsHtml, colIndex, ascending){
  const holder = document.createElement('tbody');
  const keyed = rowsHtml.map(html => {
    holder.innerHTML = html;
    const tr = holder.rows[0];
    return { html, key: cellSortValue(tr ? tr.cells[colIndex] : null) };
  });
  keyed.sort((a, b) => compareSortValues(a.key, b.key, ascending));
  return keyed.map(k => k.html);
}

/* Sort the full dataset behind a paginated table; re-render from page 1 unless
 * skipRender (used when called mid-render to avoid recursion). */
function applyTableSort(tbodyId, skipRender){
  const st = _tablePages[tbodyId], s = _tableSort[tbodyId];
  if(!st || !s) return;
  const sorted = sortRowsHtml(st.rows, s.colIndex, s.ascending);
  st.rows.length = 0;
  for(let i = 0; i < sorted.length; i++) st.rows.push(sorted[i]);
  st.page = 0;
  if(!skipRender) renderPagedTable(tbodyId, st.src, st.pageSize, st.footerHtml);
}

/* DOM fallback for tables that don't use pagination. */
function sortTableByColumn(table, colIndex, ascending){
  const tbody = table.tBodies[0];
  if(!tbody) return;
  const rows = Array.from(tbody.rows).filter(r => r.cells.length > colIndex);
  rows.sort((ra, rb) => compareSortValues(cellSortValue(ra.cells[colIndex]), cellSortValue(rb.cells[colIndex]), ascending));
  rows.forEach(r => tbody.appendChild(r));
}

function initTableSorting(){
  if(window.__f10SortWired) return;
  window.__f10SortWired = true;
  document.addEventListener('click', (e) => {
    const th = e.target.closest('thead th');
    if(!th) return;
    const table = th.closest('table');
    if(!table || !table.tBodies[0]) return;
    const headRow = th.parentElement;
    const colIndex = Array.prototype.indexOf.call(headRow.cells, th);
    if(colIndex < 0) return;
    const tbody = table.tBodies[0];
    const paged = !!(tbody.id && _tablePages[tbody.id]);

    /* toggle direction; first click uses the column-type default */
    const prev = th.getAttribute('data-sort-dir');
    let ascending;
    if(prev === 'asc') ascending = false;
    else if(prev === 'desc') ascending = true;
    else {
      let sample;
      if(paged && _tablePages[tbody.id].rows.length){
        const holder = document.createElement('tbody');
        holder.innerHTML = _tablePages[tbody.id].rows[0];
        sample = cellSortValue(holder.rows[0] ? holder.rows[0].cells[colIndex] : null);
      } else if(tbody.rows.length){
        sample = cellSortValue(tbody.rows[0].cells[colIndex]);
      } else return;
      ascending = defaultAscending(sample);
    }

    if(paged){
      _tableSort[tbody.id] = { colIndex, ascending };  /* sort the whole dataset, then page 1 */
      applyTableSort(tbody.id);
    } else {
      sortTableByColumn(table, colIndex, ascending);
    }

    headRow.querySelectorAll('th').forEach(h => {
      h.removeAttribute('data-sort-dir');
      h.classList.remove('sorted-asc', 'sorted-desc');
    });
    th.setAttribute('data-sort-dir', ascending ? 'asc' : 'desc');
    th.classList.add(ascending ? 'sorted-asc' : 'sorted-desc');
  });
}

/* == Creative Score (target-anchored, metric-aware, confidence-weighted) =====
 * ONE 0 to 100 score per creative, blended from four components:
 *   efficiency   the account headline metric (CPA in CPA mode, ROAS in ROAS
 *                mode) mapped to 0..1 against the LIVE HR/OB/SO threshold bands.
 *   quality      creative-effectiveness rates (hook/hold/CTR/completion) mapped
 *                to 0..1 against tunable reference ceilings. A static image (no
 *                video gates) contributes a neutral 0.5, never 0, so it is not
 *                penalised for having no video attention to measure.
 *   durability   active days vs a maturity target, mapped to 0..1.
 *   confidence   log spend vs HR_SPEND, applied as a MULTIPLIER that pulls the
 *                headline toward the neutral midpoint (50) when volume is thin,
 *                rather than as a large additive term. A brand-new low-spend ad
 *                is therefore drawn toward neutral, not to the top.
 *
 * Single source, same discipline as classificationCaseSQL: the math is emitted
 * ONCE as SQL (creativeScoreSQL / creativeScoreComponentsSQL); the query layer
 * runs it and the display reads the produced value, never recomputing it. The
 * JS companion creativeScoreParts() mirrors the same math for badge/hover
 * packaging and for tuning; the test suite evaluates the emitted SQL and asserts
 * it equals creativeScoreParts so the two can never drift.
 *
 * Metric polarity is taken from targetMetric(): CPA rewards a LOW metric and
 * anchors to HR_CPA/OB_CPA/SO_CPA; ROAS flips to reward a HIGH metric and anchors
 * to HR_ROAS/OB_ROAS/SO_ROAS. The efficiency input is a column NAME passed by the
 * caller. In ROAS mode that column is the pre-gated roas expression (the same one
 * lifetimeMetricSQL builds from revenueExpr()); this helper never names raw
 * conversion_value, honouring policy f10-blended-roas-revenue-gating.
 *
 * Weights, the maturity target, the quality ceilings, the confidence-multiplier
 * floor and the band cutoffs are TUNABLE constants (validated on FastCover live
 * data in US-004). A dashboard may override any subset BEFORE the scripts load,
 * same guarded-global idiom as THRESHOLDS / TARGET_METRIC:
 *   const CREATIVE_SCORE_CONFIG = { wEfficiency: 0.5, maturityDays: 45 };
 * Logic and constants are kept separate so tuning never touches the formula.
 *
 * The qualityCeil here is only the SENSIBLE FALLBACK (the Meta set). Ceilings are
 * PER-PLATFORM at runtime: callers pass opts.qualityCeil (set by metaScoreOpts /
 * ttScoreOpts, validated on FastCover in US-004) to creativeScoreComponentsSQL
 * and creativeScoreParts, and it overrides this default per key. That is what
 * stops real video being under-credited against statics and stops TikTok being
 * capped. CREATIVE_SCORE_CONFIG.qualityCeil still overrides the fallback for a
 * dashboard that ships its own. */
function creativeScoreConfig(){
  const c = (typeof CREATIVE_SCORE_CONFIG !== 'undefined' && CREATIVE_SCORE_CONFIG) ? CREATIVE_SCORE_CONFIG : {};
  const num = (v, d) => Number.isFinite(Number(v)) ? Number(v) : d;
  const ceil = c.qualityCeil || {};
  return {
    wEfficiency: num(c.wEfficiency, 0.5),
    wQuality:    num(c.wQuality, 0.3),
    wDurability: num(c.wDurability, 0.2),
    maturityDays: num(c.maturityDays, 30),
    confidenceFloor: Math.min(1, Math.max(0, num(c.confidenceFloor, 0))),
    neutral: num(c.neutral, 50),
    bandStrong: num(c.bandStrong, 70),
    bandMid:    num(c.bandMid, 40),
    qualityCeil: {
      hook:       num(ceil.hook, 11),
      hold:       num(ceil.hold, 6),
      ctr:        num(ceil.ctr, 1.3),
      completion: num(ceil.completion, 2.5),
    },
  };
}

/* Emit the four component SQL expressions plus the blended score expression, all
 * as strings. spendCol and metricCol are column NAMES (metricCol is the headline
 * CPA or gated ROAS column). opts carries the rate/gate column expressions so the
 * mart shape is never hardcoded:
 *   hookExpr, holdExpr, ctrExpr, completionExpr  creative rates as a percent of
 *       impressions (0..100). Omit any the platform lacks (e.g. Meta has no hook
 *       gate) and it is dropped from the quality average.
 *   hasVideoExpr   boolean SQL that is true when the ad has video (e.g.
 *       'video_plays > 0'). When false the quality component is a flat 0.5.
 *   activeDaysExpr numeric SQL for the ad active/lifetime days (durability input).
 * All arithmetic is pure (LEAST/GREATEST/LN/IF/IFNULL/ROUND only, no CASE) so the
 * expression is a faithful, testable mirror of creativeScoreParts. */
function creativeScoreComponentsSQL(spendCol, metricCol, opts){
  opts = opts || {};
  const cfg = creativeScoreConfig();
  const clamp01 = (e) => `GREATEST(0, LEAST(1, ${e}))`;
  const width = (a, b) => (a - b) || 1; /* band width, guarded against zero */

  let efficiency;
  /* opts.lowerBands { hr, ob, so } grades a custom lower-is-better metric (e.g.
   * TikTok cost per 2s view) against its own bands instead of the CPA globals. */
  const lb = opts.lowerBands;
  if (lb){
    const upper = clamp01(`(${lb.ob} - ${metricCol}) / ${width(lb.ob, lb.hr)}`);
    const lower = clamp01(`(${lb.so} - ${metricCol}) / ${width(lb.so, lb.ob)}`);
    efficiency = `IFNULL(0.5 * ${upper} + 0.5 * ${lower}, 0)`;
  } else if (targetMetric() === 'roas'){
    const upper = clamp01(`(${metricCol} - ${OB_ROAS}) / ${width(HR_ROAS, OB_ROAS)}`);
    const lower = clamp01(`(${metricCol} - ${SO_ROAS}) / ${width(OB_ROAS, SO_ROAS)}`);
    efficiency = `IFNULL(0.5 * ${upper} + 0.5 * ${lower}, 0)`;
  } else {
    const upper = clamp01(`(${OB_CPA} - ${metricCol}) / ${width(OB_CPA, HR_CPA)}`);
    const lower = clamp01(`(${SO_CPA} - ${metricCol}) / ${width(SO_CPA, OB_CPA)}`);
    efficiency = `IFNULL(0.5 * ${upper} + 0.5 * ${lower}, 0)`;
  }

  /* Quality ceilings are PER-PLATFORM: opts.qualityCeil (set by metaScoreOpts /
   * ttScoreOpts, validated on FastCover in US-004) overrides the config default
   * per key, so real video is not under-credited against statics and TikTok is
   * not capped. A missing key falls back to creativeScoreConfig().qualityCeil. */
  const ceilFor = (k) => (opts && opts.qualityCeil && opts.qualityCeil[k] != null) ? opts.qualityCeil[k] : cfg.qualityCeil[k];
  const qParts = [];
  const pushQ = (expr, ceil) => { if (expr) qParts.push(clamp01(`(${expr}) / ${ceil || 1}`)); };
  pushQ(opts.hookExpr, ceilFor('hook'));
  pushQ(opts.holdExpr, ceilFor('hold'));
  pushQ(opts.ctrExpr, ceilFor('ctr'));
  pushQ(opts.completionExpr, ceilFor('completion'));
  const videoQuality = qParts.length ? `(${qParts.join(' + ')}) / ${qParts.length}` : '0.5';
  const quality = opts.hasVideoExpr ? `IF(${opts.hasVideoExpr}, ${videoQuality}, 0.5)` : videoQuality;

  const durability = opts.activeDaysExpr
    ? clamp01(`IFNULL(${opts.activeDaysExpr}, 0) / ${cfg.maturityDays || 1}`)
    : '0.5';

  const lnHrSpend = Math.log(1 + Math.max(0, (lb && lb.hrSpend != null) ? lb.hrSpend : HR_SPEND)) || 1;
  const confidence = `LEAST(1, GREATEST(${cfg.confidenceFloor}, LN(1 + ${spendCol}) / ${lnHrSpend}))`;

  const sumW = (cfg.wEfficiency + cfg.wQuality + cfg.wDurability) || 1;
  const raw = `100 * (${cfg.wEfficiency} * (${efficiency}) + ${cfg.wQuality} * (${quality}) + ${cfg.wDurability} * (${durability})) / ${sumW}`;
  const score = `LEAST(100, GREATEST(0, ROUND(${cfg.neutral} + ((${raw}) - ${cfg.neutral}) * (${confidence}))))`;

  return { efficiency: efficiency, quality: quality, durability: durability, confidence: confidence, score: score };
}

/* The single headline SQL expression: a 0 to 100 Creative Score. Mirror of
 * classificationCaseSQL(spendCol, metricCol) in shape (branch on targetMetric(),
 * take column names, emit one string) so a dashboard computes the score once in
 * the query and renders it verbatim. See creativeScoreComponentsSQL for opts. */
function creativeScoreSQL(spendCol, metricCol, opts){
  return creativeScoreComponentsSQL(spendCol, metricCol, opts).score;
}

/* Map a produced 0 to 100 score to a colour band, reusing the framework chart
 * palette (Strong = primary, Mid = secondary, Weak = negative) so the badge and
 * hover share one colour system. Cutoffs are tunable via CREATIVE_SCORE_CONFIG. */
function creativeScoreBand(score){
  const cfg = creativeScoreConfig();
  const s = Number(score);
  if (Number.isFinite(s) && s >= cfg.bandStrong) return { label: 'Strong', cls: 'score-strong', color: CHART_PRIMARY };
  if (Number.isFinite(s) && s >= cfg.bandMid)    return { label: 'Mid',    cls: 'score-mid',    color: CHART_SECONDARY };
  return { label: 'Weak', cls: 'score-weak', color: CHART_NEGATIVE };
}

/* JS companion / mirror of the score math. Given NUMERIC values it returns the
 * four component sub-scores (0..1 each, confidence as a 0..1 multiplier), the
 * final 0 to 100 score and its band, so the badge and hover read the same numbers
 * the SQL produced without a second, divergent computation. Represent a SQL NULL
 * (e.g. CPA of a zero-conversion ad) by passing metric: null; it grades 0.
 *   vals: { spend, metric, hook, hold, ctr, completion, hasVideo, activeDays }
 * A rate left undefined is dropped from the quality average (matching an omitted
 * *Expr in the SQL). hasVideo:false forces the quality component to a neutral 0.5.
 *
 * The optional second arg opts carries the SAME per-platform ceilings the SQL
 * emitter uses: opts.qualityCeil (from metaScoreOpts / ttScoreOpts, validated on
 * FastCover in US-004) overrides creativeScoreConfig().qualityCeil per key. Pass
 * the platform opts here so the hover and badge read the SAME ceilings the SQL
 * used; omit it (or a key) and it falls back to the config default. */
function creativeScoreParts(vals, opts){
  vals = vals || {};
  opts = opts || {};
  const cfg = creativeScoreConfig();
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const ifnull = (x, d) => (x == null || Number.isNaN(x)) ? d : x;
  const width = (a, b) => (a - b) || 1;
  const metric = (vals.metric == null) ? NaN : Number(vals.metric);

  let efficiency;
  const lb = opts.lowerBands;
  if (lb){
    const upper = clamp01((lb.ob - metric) / width(lb.ob, lb.hr));
    const lower = clamp01((lb.so - metric) / width(lb.so, lb.ob));
    efficiency = ifnull(0.5 * upper + 0.5 * lower, 0);
  } else if (targetMetric() === 'roas'){
    const upper = clamp01((metric - OB_ROAS) / width(HR_ROAS, OB_ROAS));
    const lower = clamp01((metric - SO_ROAS) / width(OB_ROAS, SO_ROAS));
    efficiency = ifnull(0.5 * upper + 0.5 * lower, 0);
  } else {
    const upper = clamp01((OB_CPA - metric) / width(OB_CPA, HR_CPA));
    const lower = clamp01((SO_CPA - metric) / width(SO_CPA, OB_CPA));
    efficiency = ifnull(0.5 * upper + 0.5 * lower, 0);
  }

  /* Same per-platform ceilings as the SQL emitter: opts.qualityCeil (from
   * metaScoreOpts / ttScoreOpts) overrides the config default per key so the
   * hover/badge read the SAME ceilings the SQL used. Missing key falls back to
   * creativeScoreConfig().qualityCeil. */
  const ceilFor = (k) => (opts && opts.qualityCeil && opts.qualityCeil[k] != null) ? opts.qualityCeil[k] : cfg.qualityCeil[k];
  const qParts = [];
  const pushQ = (v, ceil) => { if (v != null) qParts.push(clamp01(Number(v) / (ceil || 1))); };
  pushQ(vals.hook, ceilFor('hook'));
  pushQ(vals.hold, ceilFor('hold'));
  pushQ(vals.ctr, ceilFor('ctr'));
  pushQ(vals.completion, ceilFor('completion'));
  const videoQuality = qParts.length ? qParts.reduce((a, b) => a + b, 0) / qParts.length : 0.5;
  const hasVideo = (vals.hasVideo === undefined) ? true : !!vals.hasVideo;
  const quality = hasVideo ? videoQuality : 0.5;

  const durability = (vals.activeDays == null)
    ? 0.5
    : clamp01(ifnull(Number(vals.activeDays), 0) / (cfg.maturityDays || 1));

  const spend = Number.isFinite(Number(vals.spend)) ? Number(vals.spend) : 0;
  const lnHrSpend = Math.log(1 + Math.max(0, (lb && lb.hrSpend != null) ? lb.hrSpend : HR_SPEND)) || 1;
  const confidence = Math.min(1, Math.max(cfg.confidenceFloor, Math.log(1 + spend) / lnHrSpend));

  const sumW = (cfg.wEfficiency + cfg.wQuality + cfg.wDurability) || 1;
  const raw = 100 * (cfg.wEfficiency * efficiency + cfg.wQuality * quality + cfg.wDurability * durability) / sumW;
  const score = Math.min(100, Math.max(0, Math.round(cfg.neutral + (raw - cfg.neutral) * confidence)));

  return {
    efficiency: efficiency,
    quality: quality,
    durability: durability,
    confidence: confidence,
    score: score,
    band: creativeScoreBand(score),
  };
}

/* Render a produced 0 to 100 Creative Score as a colour badge for a per-ad
 * table cell (US-002). The score is computed ONCE in SQL by creativeScoreSQL and
 * passed in here verbatim -- this NEVER recomputes it. The badge text is the
 * BARE integer (no label suffix) so the universal table sort reads the cell as a
 * number and sorts high to low on first click; the colour band comes from
 * creativeScoreBand so the badge reuses the framework palette (strong/mid/weak).
 * A missing/non-numeric score renders an empty cell, which the sort treats as
 * blank and sinks to the bottom. Accepts raw BigQuery values (plain number,
 * string, or {value} wrapper) via bqStr. */
function creativeScoreBadge(score){
  const raw = bqStr(score);
  const n = (raw == null || raw === '') ? NaN : Number(raw);
  if(!Number.isFinite(n)) return '';
  const v = Math.round(n);
  return `<span class="badge ${creativeScoreBand(v).cls}">${v}</span>`;
}
if (typeof window !== 'undefined') window.creativeScoreBadge = creativeScoreBadge;

/* Package the per-ad Creative Score for the hover breakdown (US-003). The
 * headline VALUE is the score BigQuery already produced (creative_score),
 * rounded and rendered verbatim, so the hover headline always equals the table
 * badge for the same ad -- never a second, divergent computation. The four
 * component sub-scores (efficiency, creative quality, durability, and the
 * confidence multiplier applied) come from creativeScoreParts, the JS mirror of
 * the same SQL math, computed ONCE here at registration from the inputs the
 * query used, so the breakdown reconciles to the headline. `vals` is the same
 * shape creativeScoreParts takes: { spend, metric, hook, hold, ctr, completion,
 * hasVideo, activeDays }. hasVideo:false and a missing activeDays are surfaced
 * so the hover can state the neutral 0.5 contribution rather than hide it. The
 * optional third arg opts is the SAME per-platform opts (with qualityCeil) the
 * table's SQL used; it is forwarded to creativeScoreParts so the component
 * sub-scores read the same ceilings the badge did (hover == table). */
function creativeScoreHover(sqlScore, vals, opts){
  vals = vals || {};
  const parts = creativeScoreParts(vals, opts);
  const raw = bqStr(sqlScore);
  const n = (raw == null || raw === '') ? NaN : Number(raw);
  const value = Number.isFinite(n) ? Math.round(n) : null;
  return {
    value:      value,
    band:       value == null ? null : creativeScoreBand(value),
    efficiency: parts.efficiency,
    quality:    parts.quality,
    durability: parts.durability,
    confidence: parts.confidence,
    hasVideo:   (vals.hasVideo === undefined) ? true : !!vals.hasVideo,
    activeKnown: vals.activeDays != null,
  };
}
if (typeof window !== 'undefined') window.creativeScoreHover = creativeScoreHover;

/* ==== CONFIDENCE LINES START ============================================== *
 * POISSON CONFIDENCE HELPERS (creative-dashboard-confidence-lines US-001)
 *
 * Grades an ad as Scale, Testing or Cut from its spend, conversions and a
 * cost-per-conversion target with a one-sided Poisson test. Reference
 * implementation: workspace/reports/mosh-kill-line-backtest/backtest.py
 * (pois_cdf, curve). With lam = spend / target (the conversions an ad would
 * have if it ran exactly at target):
 *   Cut     P(X <= k | lam) < alpha         fewer conversions than running at
 *                                           target plausibly explains
 *   Scale   P(X >= k | lam) < alpha, k >= 1 more conversions than running at
 *                                           target plausibly explains
 *   Testing otherwise
 * alpha = 1 - confidence; the default confidence is 90% (alpha 0.10).
 *
 * Single source, same discipline as creativeScoreSQL: confidenceVerdictSQL
 * emits the verdict ONCE as a BigQuery expression; confidenceVerdict is the JS
 * mirror used for the drawn curves and the tests. Both read the same boundary
 * function, confidenceBounds(k), so they cannot drift.
 *
 * BigQuery has no Poisson or gamma CDF, so the test is inverted. For a fixed k
 * the Poisson CDF falls as lam rises, so each rule is a cut-off on lam:
 *   Cut   iff lam > kill_k   where P(X <= k | kill_k) = alpha
 *   Scale iff lam < scale_k  where P(X >= k | scale_k) = alpha (scale_0 = 0)
 * kill_k and scale_k are solved by bisection on the exact CDF for
 * k <= CONFIDENCE_TABLE_MAX and emitted into the SQL as array literals. Above
 * that the Wilson-Hilferty gamma quantile is used, in both the SQL and the JS
 * mirror (its error at the table edge is pinned by the tests).
 *
 * Unused, these helpers change nothing: no existing global, tier or score
 * output reads them (pinned by test/confidence-lines.test.js).
 * ========================================================================= */
const CONFIDENCE_TABLE_MAX = 100;
const _confidenceTables = {};

/* Normalise a confidence: 0.9 and 90 both mean 90%. Defaults to 90%. */
function _confidenceLevel(conf){
  let c = Number(conf);
  if (conf == null || !Number.isFinite(c) || c <= 0) c = 0.9;
  if (c > 1) c = c / 100;
  return Math.min(0.999999, Math.max(0.5, c));
}

/* P(X <= k) for X ~ Poisson(lam). Same result as backtest.py pois_cdf, summed
 * in log space so a large lam does not underflow exp(-lam). */
function poissonCdf(k, lam){
  lam = Number(lam);
  if (!(lam > 0)) return 1;
  const kk = Math.floor(Number(k));
  if (!(kk >= 0)) return 0;
  const lnLam = Math.log(lam);
  let logTerm = -lam;
  let total = Math.exp(logTerm);
  for (let i = 1; i <= kk; i++){
    logTerm += lnLam - Math.log(i);
    total += Math.exp(logTerm);
  }
  return Math.min(total, 1);
}

/* Inverse standard normal CDF (Acklam), used only for the Wilson-Hilferty
 * fallback above the exact table. */
function _normInv(p){
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.3577518672690, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  let q, r;
  if (p < lo){
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  }
  if (p > hi){
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) / ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);
  }
  q = p - 0.5; r = q * q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q / (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}

/* Wilson-Hilferty quantile of Gamma(shape a, scale 1) at standard normal z. */
function _gammaQuantileWH(a, z){
  const t = 1 - 1 / (9 * a) + z / (3 * Math.sqrt(a));
  return a * t * t * t;
}

/* The lam where f(lam) crosses target, for f falling in lam (bisection). */
function _solveFalling(f, target, hiGuess){
  let lo = 0, hi = hiGuess;
  while (f(hi) > target) hi *= 2;
  for (let i = 0; i < 200 && (hi - lo) > 1e-12 * hi; i++){
    const mid = (lo + hi) / 2;
    if (f(mid) > target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* Exact kill / scale cut-offs on lam for k = 0..CONFIDENCE_TABLE_MAX, plus the
 * Wilson-Hilferty z values for the fallback. Cached per confidence. */
function _confidenceTable(conf){
  const c = _confidenceLevel(conf);
  const key = String(c);
  if (_confidenceTables[key]) return _confidenceTables[key];
  const alpha = 1 - c;
  const kill = [], scale = [];
  for (let k = 0; k <= CONFIDENCE_TABLE_MAX; k++){
    const hiGuess = k + 10 + 10 * Math.sqrt(k + 1);
    kill.push(_solveFalling((lam) => poissonCdf(k, lam), alpha, hiGuess));
    scale.push(k === 0 ? 0 : _solveFalling((lam) => poissonCdf(k - 1, lam), c, hiGuess));
  }
  const t = { conf: c, alpha: alpha, kill: kill, scale: scale, zKill: _normInv(c), zScale: _normInv(alpha) };
  _confidenceTables[key] = t;
  return t;
}

/* The lam cut-offs for an ad with k conversions: { kill, scale }. Cut when
 * spend / target > kill; Scale when spend / target < scale. */
function confidenceBounds(k, conf){
  const t = _confidenceTable(conf);
  const kk = Math.max(0, Math.floor(Number(k) || 0));
  if (kk <= CONFIDENCE_TABLE_MAX) return { kill: t.kill[kk], scale: t.scale[kk] };
  return { kill: _gammaQuantileWH(kk + 1, t.zKill), scale: _gammaQuantileWH(kk, t.zScale) };
}

/* Options shared by the SQL emitter and the JS mirror (a bare number is read
 * as conf):
 *   conf    confidence, 0.9 or 90 (default 90%)
 * To kill on one event and scale on another (Scale wins a tie, so it is
 * tested first), confidenceVerdictSQL takes scaleConvCol / scaleTargetCol and
 * confidenceVerdict takes the matching values scaleConv / scaleTarget. Both
 * default to the kill inputs. */
function _confidenceOpts(opts){
  if (opts == null) return {};
  if (typeof opts === 'number' || typeof opts === 'string') return { conf: opts };
  return opts;
}

/* JS mirror of confidenceVerdictSQL: 'Cut', 'Scale' or 'Testing'. A missing or
 * non-positive target grades Testing. */
function confidenceVerdict(spend, conv, target, opts){
  const o = _confidenceOpts(opts);
  const s = Number(spend) || 0;
  const sConv = o.scaleConv !== undefined ? o.scaleConv : conv;
  const sTarget = o.scaleTarget !== undefined ? o.scaleTarget : target;
  const st = Number(sTarget) || 0;
  if (st > 0){
    const ks = Math.max(0, Math.floor(Number(sConv) || 0));
    if (s / st < confidenceBounds(ks, o.conf).scale) return 'Scale';
  }
  const kt = Number(target) || 0;
  if (kt > 0){
    const kk = Math.max(0, Math.floor(Number(conv) || 0));
    if (s / kt > confidenceBounds(kk, o.conf).kill) return 'Cut';
  }
  return 'Testing';
}

function _sqlNum(v){ return Number(v).toPrecision(15); }
function _sqlNumList(arr){ return '[' + arr.map(_sqlNum).join(', ') + ']'; }

/* BigQuery expression for the verdict. spendCol, convCol and targetCol are
 * column NAMES or expressions. Pure IF / IFNULL / SAFE_DIVIDE / GREATEST /
 * FLOOR / SQRT / POW plus array SAFE_OFFSET, no CASE, so the test suite can
 * evaluate it as arithmetic against confidenceVerdict. Every division is a
 * SAFE_DIVIDE, so a zero target or zero conversions never raises. */
function confidenceVerdictSQL(spendCol, convCol, targetCol, opts){
  const o = _confidenceOpts(opts);
  const t = _confidenceTable(o.conf);
  const spend = `IFNULL(${spendCol}, 0)`;
  const test = (conv, target, side) => {
    const k = `CAST(FLOOR(GREATEST(IFNULL(${conv}, 0), 0)) AS INT64)`;
    const tgt = `IFNULL(${target}, 0)`;
    const lam = `SAFE_DIVIDE(${spend}, ${tgt})`;
    const wh = side === 'kill'
      ? `(${k} + 1) * POW(1 - SAFE_DIVIDE(1, 9 * (${k} + 1)) + SAFE_DIVIDE(${_sqlNum(t.zKill)}, 3 * SQRT(${k} + 1)), 3)`
      : `${k} * POW(1 - SAFE_DIVIDE(1, 9 * ${k}) + SAFE_DIVIDE(${_sqlNum(t.zScale)}, 3 * SQRT(${k})), 3)`;
    const bound = `IFNULL(${_sqlNumList(side === 'kill' ? t.kill : t.scale)}[SAFE_OFFSET(${k})], ${wh})`;
    return side === 'kill'
      ? `IF(${tgt} > 0, ${lam} > ${bound}, FALSE)`
      : `IF(${tgt} > 0, ${lam} < ${bound}, FALSE)`;
  };
  const sConv = o.scaleConvCol || convCol;
  const sTarget = o.scaleTargetCol || targetCol;
  return `IF(${test(sConv, sTarget, 'scale')}, 'Scale', IF(${test(convCol, targetCol, 'kill')}, 'Cut', 'Testing'))`;
}

/* Points for drawing the kill and scale lines on a spend x cost-per-conversion
 * chart. At each spend point:
 *   kill       cost per conversion at or above which the ad is Cut: spend / K,
 *              K = the most conversions that still Cut. null while only zero
 *              conversions Cut (no finite cost per conversion cuts yet).
 *   scale      cost per conversion at or below which the ad is Scaled:
 *              spend / K, K = the fewest conversions that Scale. null at 0.
 *   killConv, scaleConv   the conversion counts behind each bound.
 * opts.steps sets the number of intervals (default 50, linear in spend). */
function confidenceCurvePoints(target, minSpend, maxSpend, conf, opts){
  const o = opts || {};
  const tg = Number(target);
  const lo = Math.max(0, Number(minSpend) || 0);
  const hi = Math.max(lo, Number(maxSpend) || 0);
  if (!(tg > 0)) return [];
  const steps = Math.max(1, Math.floor(Number(o.steps) || 50));
  const n = hi > lo ? steps : 0;
  const pts = [];
  for (let i = 0; i <= n; i++){
    const spend = n ? lo + (hi - lo) * i / n : lo;
    const lam = spend / tg;
    let killK = -1;
    while (lam > confidenceBounds(killK + 1, conf).kill) killK++;
    let scaleK = null;
    if (lam > 0){
      scaleK = 1;
      while (!(lam < confidenceBounds(scaleK, conf).scale)) scaleK++;
    }
    pts.push({
      spend: spend,
      kill: killK >= 1 ? spend / killK : null,
      scale: scaleK ? spend / scaleK : null,
      killConv: killK,
      scaleConv: scaleK,
    });
  }
  return pts;
}

if (typeof window !== 'undefined') {
  window.poissonCdf = poissonCdf;
  window.confidenceBounds = confidenceBounds;
  window.confidenceVerdict = confidenceVerdict;
  window.confidenceVerdictSQL = confidenceVerdictSQL;
  window.confidenceCurvePoints = confidenceCurvePoints;
}
/* ==== CONFIDENCE LINES END ================================================ */

/* ==== CONFIDENCE BASELINE START =========================================== *
 * CAMPAIGN TYPE SEGMENT AND MOVEABLE BASELINE (confidence-lines US-002)
 *
 * Optional, config-gated. A dashboard opts in with:
 *   const CONFIDENCE_LINES = {
 *     KILL_CONV_EXPR:  'plan_assigned',   // conversion that earns a Cut
 *     SCALE_CONV_EXPR: 'subscriptions',   // conversion that earns a Scale
 *     SEGMENT_EXPR:    "CASE ... END",    // campaign_name to campaign type
 *     BASELINE_DAYS:   90,                // optional, default 90
 *     CONFIDENCE:      0.9,               // optional, default 0.9
 *   };
 * With no CONFIDENCE_LINES every function here is inert: the layout renders no
 * Scale & Cut tab, and no other tab changes. With it set, only the Scale & Cut
 * tab reads the Campaign type filter (scaleCutScopeWhere()); Ad Production and
 * every other tab run the same queries as the ungated build.
 *
 * SEGMENT_EXPR contract: return the campaign type as a string, NULL for
 * campaigns excluded from the baseline (Awareness for Mosh), and 'Unmatched'
 * for campaigns that match no pattern. 'Unmatched' rows are kept and flagged in
 * the UI so a new campaign is never silently bucketed.
 *
 * The baseline is Meta-reported cost per conversion (spend / SUM(conv) in the
 * creative mart), per group x segment, over the trailing window that ends the
 * day before the dashboard window end. Session edits to a target live in
 * _confidenceOverrides and re-grade the Scale & Cut tab through loadScaleCut(), the same
 * way the Adjust thresholds panel works. A reload reverts them.
 */
const CONFIDENCE_MIN_CONVERSIONS = 50;
const CONFIDENCE_UNMATCHED_SEGMENT = 'Unmatched';
const CONFIDENCE_DEFAULT_BASELINE_DAYS = 90;
/* Group key used when the dashboard has no Product / Group column. */
const CONFIDENCE_SINGLE_GROUP = 'All';

function confidenceLinesConfig(){
  const c = (typeof CONFIDENCE_LINES !== 'undefined' && CONFIDENCE_LINES) ? CONFIDENCE_LINES : null;
  if (!c || typeof c !== 'object') return null;
  const str = v => (typeof v === 'string' && v.trim()) ? v.trim() : null;
  const kill = str(c.KILL_CONV_EXPR), scale = str(c.SCALE_CONV_EXPR), seg = str(c.SEGMENT_EXPR);
  if (!kill || !scale || !seg) return null;
  const days = Number(c.BASELINE_DAYS);
  return {
    killConvExpr: kill,
    scaleConvExpr: scale,
    segmentExpr: seg,
    baselineDays: (Number.isInteger(days) && days > 0) ? days : CONFIDENCE_DEFAULT_BASELINE_DAYS,
    confidence: _confidenceLevel(c.CONFIDENCE),
    killLabel: str(c.KILL_LABEL) || 'Cost per kill conversion',
    scaleLabel: str(c.SCALE_LABEL) || 'Cost per scale conversion',
    /* US-007: optional per-ad reach mart in the client's own marts dataset
     * (built by f10-dataform as ad_window_reach). A bare table name only; any
     * other value is ignored, so no CPMr option and no reach query. */
    reachTable: (str(c.REACH_TABLE) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(str(c.REACH_TABLE))) ? str(c.REACH_TABLE) : null,
  };
}
function confidenceLinesEnabled(){ return !!confidenceLinesConfig(); }

/* ── Campaign type filter ── */
let segmentSelection = GROUP_ALL;
function setSegmentSelection(v){ segmentSelection = (v == null || v === '') ? GROUP_ALL : String(v); }
function segmentClauses(){
  const cfg = confidenceLinesConfig();
  if (!cfg || !segmentSelection || segmentSelection === GROUP_ALL) return [];
  return [`(${cfg.segmentExpr}) = ${sqlQuote(segmentSelection)}`];
}

/* The column the baseline groups by: the per-group thresholds column when set
 * (the Product filter the thresholds already follow), else the first
 * GROUP_FILTERS column, else none (one account-wide group). */
function confidenceGroupCol(){
  const tc = thresholdGroupCol();
  if (tc) return tc;
  const f = groupFilters()[0];
  return (f && /^[A-Za-z_][A-Za-z0-9_]*$/.test(f.col)) ? f.col : null;
}

/* Trailing window that ends the day before the dashboard window end:
 * date_start BETWEEN end - (days + 1) AND end - 1. For days 90 and end
 * 2026-10-31 that is 2026-08-01 to 2026-10-30. Pure UTC date maths. */
function confidenceBaselineWindow(endIso, days){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(endIso == null ? '' : endIso));
  if (!m) return null;
  const n = (Number.isInteger(days) && days > 0) ? days : CONFIDENCE_DEFAULT_BASELINE_DAYS;
  const DAY = 86400000;
  const end = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const iso = t => new Date(t).toISOString().slice(0, 10);
  return { start: iso(end - (n + 1) * DAY), end: iso(end - DAY) };
}

/* One query: trailing cost per kill and per scale conversion for every
 * group x segment. Excluded campaigns (SEGMENT_EXPR NULL) drop out; Unmatched
 * rows stay so the UI can flag them. No group or status scope is applied: the
 * baseline is the account's own history. null when not configured or the end
 * date is not a date. */
function confidenceBaselineSQL(endIso){
  const cfg = confidenceLinesConfig();
  if (!cfg) return null;
  const w = confidenceBaselineWindow(endIso, cfg.baselineDays);
  if (!w) return null;
  const col = confidenceGroupCol();
  const grp = col ? `CAST(${col} AS STRING)` : sqlQuote(CONFIDENCE_SINGLE_GROUP);
  return `
    SELECT ${grp} AS grp, (${cfg.segmentExpr}) AS segment,
      ROUND(SUM(spend), 2) AS spend,
      SUM(${cfg.killConvExpr}) AS kill_conv, SUM(${cfg.scaleConvExpr}) AS scale_conv,
      SAFE_DIVIDE(SUM(spend), NULLIF(SUM(${cfg.killConvExpr}), 0)) AS cost_per_kill,
      SAFE_DIVIDE(SUM(spend), NULLIF(SUM(${cfg.scaleConvExpr}), 0)) AS cost_per_scale
    FROM \`${PROJECT}.${DATASET}.${TABLE}\`
    WHERE date_start BETWEEN '${w.start}' AND '${w.end}' AND (${cfg.segmentExpr}) IS NOT NULL
    GROUP BY 1, 2`;
}

/* Per-ad columns the production scatter needs to grade an ad. '' when off, so
 * the ungated scatter SQL is unchanged. */
function confidenceAdSelect(){
  const cfg = confidenceLinesConfig();
  if (!cfg) return '';
  const col = confidenceGroupCol();
  const grp = col ? `CAST(ANY_VALUE(${col}) AS STRING)` : sqlQuote(CONFIDENCE_SINGLE_GROUP);
  return `, ${grp} AS conf_group, ANY_VALUE(${cfg.segmentExpr}) AS conf_segment` +
    `, SUM(${cfg.killConvExpr}) AS kill_conv, SUM(${cfg.scaleConvExpr}) AS scale_conv`;
}

/* ── Baseline store and session overrides ── */
const _confidenceBaseline = { endIso: null, rows: {} };
const _confidenceOverrides = {};
function confidenceKey(group, segment){ return String(group) + '|' + String(segment); }
function _confStr(v){
  if (v == null) return null;
  if (typeof v === 'object' && 'value' in v) v = v.value;
  return v == null ? null : String(v);
}

/* Load query rows into the store. A target is null when its conversion count
 * is under CONFIDENCE_MIN_CONVERSIONS: not enough data for a baseline. */
function setConfidenceBaseline(rows, endIso){
  _confidenceBaseline.endIso = endIso == null ? null : String(endIso);
  _confidenceBaseline.rows = {};
  (rows || []).forEach(r => {
    const seg = _confStr(r.segment);
    if (seg == null || seg === '') return;
    const grp = _confStr(r.grp);
    const killConv = Number(r.kill_conv) || 0, scaleConv = Number(r.scale_conv) || 0;
    const ck = Number(r.cost_per_kill), cs = Number(r.cost_per_scale);
    _confidenceBaseline.rows[confidenceKey(grp == null ? '' : grp, seg)] = {
      group: grp, segment: seg, spend: Number(r.spend) || 0, killConv, scaleConv,
      killTarget: (killConv >= CONFIDENCE_MIN_CONVERSIONS && ck > 0) ? ck : null,
      scaleTarget: (scaleConv >= CONFIDENCE_MIN_CONVERSIONS && cs > 0) ? cs : null,
    };
  });
}
function confidenceBaselineEnd(){ return _confidenceBaseline.endIso; }
function getConfidenceBaseline(key){ return _confidenceBaseline.rows[key] || null; }
/* Spend in the window on campaigns SEGMENT_EXPR could not type. */
function confidenceUnmatchedSpend(){
  return Object.values(_confidenceBaseline.rows)
    .filter(r => r.segment === CONFIDENCE_UNMATCHED_SEGMENT)
    .reduce((s, r) => s + r.spend, 0);
}

/* The group x segment the Ad Production panel shows: needs a single group (or
 * a dashboard with no group column) and a single campaign type. null on All. */
function confidenceSelectedKey(){
  if (!confidenceLinesEnabled()) return null;
  const col = confidenceGroupCol();
  const grp = col ? groupSelections[col] : CONFIDENCE_SINGLE_GROUP;
  if (!grp || grp === GROUP_ALL) return null;
  if (!segmentSelection || segmentSelection === GROUP_ALL) return null;
  return confidenceKey(grp, segmentSelection);
}

/* Active targets for a key: the baseline with any session edit applied. kill
 * and scale are null when there is not enough data (no lines). null when the
 * key has no baseline row at all. */
function getConfidenceTargets(key){
  const b = getConfidenceBaseline(key);
  if (!b) return null;
  const o = _confidenceOverrides[key] || {};
  return {
    kill: b.killTarget == null ? null : (o.kill != null ? o.kill : b.killTarget),
    scale: b.scaleTarget == null ? null : (o.scale != null ? o.scale : b.scaleTarget),
    killBaseline: b.killTarget, scaleBaseline: b.scaleTarget,
    killConv: b.killConv, scaleConv: b.scaleConv,
    edited: o.kill != null || o.scale != null,
  };
}
/* Session-only edit. which is 'kill' or 'scale'. Rejects a non-positive value
 * or a target that has no baseline. Returns true when the edit applied. */
function setConfidenceTarget(key, which, value){
  if (which !== 'kill' && which !== 'scale') return false;
  const b = getConfidenceBaseline(key);
  if (!b || b[which + 'Target'] == null) return false;
  const v = Number(value);
  if (!(v > 0) || !isFinite(v)) return false;
  (_confidenceOverrides[key] || (_confidenceOverrides[key] = {}))[which] = v;
  return true;
}
function resetConfidenceTargets(key){
  if (key == null) Object.keys(_confidenceOverrides).forEach(k => { delete _confidenceOverrides[k]; });
  else delete _confidenceOverrides[key];
}

/* Grade one ad against its own group x segment targets with the US-001
 * confidenceVerdict. null when the ad's cell has no usable baseline. */
function confidenceGradeAd(ad){
  const cfg = confidenceLinesConfig();
  if (!cfg || !ad) return null;
  const t = getConfidenceTargets(confidenceKey(ad.group, ad.segment));
  if (!t || (t.kill == null && t.scale == null)) return null;
  return confidenceVerdict(Number(ad.spend) || 0, Number(ad.killConv) || 0, t.kill, {
    conf: cfg.confidence, scaleConv: Number(ad.scaleConv) || 0, scaleTarget: t.scale,
  });
}

if (typeof window !== 'undefined') {
  window.confidenceLinesConfig = confidenceLinesConfig;
  window.confidenceBaselineWindow = confidenceBaselineWindow;
  window.confidenceBaselineSQL = confidenceBaselineSQL;
  window.getConfidenceTargets = getConfidenceTargets;
  window.setConfidenceTarget = setConfidenceTarget;
  window.resetConfidenceTargets = resetConfidenceTargets;
  window.confidenceGradeAd = confidenceGradeAd;
}
/* ==== CONFIDENCE BASELINE END ============================================= */

/* ======================================================================== *
 * SHARED STRUCTURE WIREFRAME (Phase 3, US-022)
 *
 * One reusable renderer for a LayoutStructure doc, built once here and used
 * everywhere: the brief editor draws it under the source picker (the layout is
 * visible before compile) and the Review tab overlays it on a generated ad. It
 * is a pure string builder — no image fetch, no network, no DOM read — so it is
 * safe to call in both the browser and the offline node test sandboxes.
 *
 * The LayoutStructure contract (US-017 / the Phase 3 backend):
 *   { regions:[{id, role, box:{x,y,w,h}, ordinal, parent_id, container,
 *               copy_need, image_need}],
 *     repeats:[{group, item_role, min, max, observed}],
 *     layout_family, aspect_ratios, ... }   (boxes normalised 0..1)
 * The renderer is tolerant: it also accepts the nested authoring shape (a
 * region with `children` and/or an inline `repeat` block) so a preset or a
 * detected structure renders without a reshape.
 * ======================================================================== */

/* Escape for attribute/text interpolation. Local (utils has no shared esc). */
function f10WfEsc(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* "4:5" / "4x5" / ["4:5", ...] -> a CSS aspect-ratio "4 / 5"; default "1 / 1". */
function f10WfAspect(structure) {
  var a = structure && (structure.aspect_ratios != null ? structure.aspect_ratios : structure.aspect);
  if (Array.isArray(a)) a = a[0];
  var s = String(a == null ? '' : a).trim();
  var m = s.match(/^(\d+(?:\.\d+)?)\s*[:xX/]\s*(\d+(?:\.\d+)?)$/);
  if (m) return m[1] + ' / ' + m[2];
  return '1 / 1';
}

/* A normalised, flat region list [{id, role, box, repeat}]. Flattens `children`
 * (nested authoring shape) and attaches a repeat block whether it arrived on the
 * top-level `repeats` array (keyed by group id) or inline on the region. */
function f10WfRegions(structure) {
  structure = structure || {};
  var repByGroup = {};
  var reps = Array.isArray(structure.repeats) ? structure.repeats : [];
  reps.forEach(function (r) { if (r && r.group != null) repByGroup[String(r.group)] = r; });
  var out = [];
  function pct(v) { var n = Number(v); return (isFinite(n) ? n : 0); }
  function push(reg) {
    if (!reg || typeof reg !== 'object') return;
    var box = reg.box || {};
    var id = (reg.id != null) ? String(reg.id) : String(reg.role || '');
    var repeat = reg.repeat || repByGroup[id] || null;
    out.push({
      id: id,
      role: String(reg.role || id || ''),
      box: { x: pct(box.x), y: pct(box.y), w: pct(box.w), h: pct(box.h) },
      container: !!reg.container,
      image: !!(reg.image_need || (reg.image && reg.image.source) || /background|product-shot|person|logo/.test(String(reg.role || ''))),
      repeat: repeat,
    });
    if (Array.isArray(reg.children)) reg.children.forEach(push);
  }
  (Array.isArray(structure.regions) ? structure.regions : []).forEach(push);
  return out;
}

/* The label for a region box: the role, plus the repeat range where present
 * ("message-bubble x2-6"). Uses a plain hyphen for the range. */
function f10WfRegionLabel(reg) {
  var role = reg.role || reg.id || 'region';
  if (reg.repeat) {
    var item = reg.repeat.item_role || 'item';
    var min = (reg.repeat.min != null) ? reg.repeat.min : '';
    var max = (reg.repeat.max != null) ? reg.repeat.max : '';
    var range = (min !== '' || max !== '') ? (' x' + min + '-' + max) : '';
    return item + range;
  }
  return role;
}

/* Render a LayoutStructure as labelled, proportionally positioned boxes.
 * opts:
 *   overlay  - true to fill and sit over an ad image (transparent, tinted
 *              outlines); false (default) for a standalone light card.
 *   title    - optional caption shown above the frame (standalone only).
 *   compact  - smaller labels for tight overlays.
 * Returns an HTML string. One element with data-region-id per region, so a
 * caller (or a test) can count "one box per region". */
function f10RenderWireframe(structure, opts) {
  opts = opts || {};
  var overlay = !!opts.overlay;
  var regions = f10WfRegions(structure);
  var ar = f10WfAspect(structure);
  var fam = (structure && structure.layout_family) ? String(structure.layout_family) : '';

  var boxes = regions.map(function (reg) {
    var b = reg.box;
    var left = (b.x * 100), top = (b.y * 100), w = (b.w * 100), h = (b.h * 100);
    var label = f10WfRegionLabel(reg);
    var cls = 'f10-wf-region'
      + (reg.repeat ? ' f10-wf-repeat' : '')
      + (reg.container ? ' f10-wf-container' : '')
      + (reg.image ? ' f10-wf-image' : '');
    // Observed rows for a repeat group, stacked inside the group box. These are
    // decorative (no data-region-id), so a "box per region" count stays exact.
    var items = '';
    if (reg.repeat) {
      var n = Math.max(0, Math.min(6, Number(reg.repeat.observed) || Number(reg.repeat.min) || 2));
      var rows = [];
      for (var i = 0; i < n; i++) {
        var rt = (i * (100 / n));
        rows.push('<span class="f10-wf-item" style="position:absolute;left:6%;right:6%;top:'
          + rt.toFixed(1) + '%;height:' + (100 / n - 4).toFixed(1) + '%;"></span>');
      }
      items = rows.join('');
    }
    return '<div class="' + cls + '" data-region-id="' + f10WfEsc(reg.id) + '"'
      + ' data-role="' + f10WfEsc(reg.role) + '"'
      + (reg.repeat ? (' data-repeat="' + f10WfEsc(reg.repeat.item_role || '') + '"') : '')
      + ' style="position:absolute;left:' + left.toFixed(2) + '%;top:' + top.toFixed(2) + '%;'
      + 'width:' + w.toFixed(2) + '%;height:' + h.toFixed(2) + '%;">'
      + items
      + '<span class="f10-wf-label">' + f10WfEsc(label) + '</span>'
      + '</div>';
  }).join('');

  var frameStyle = 'position:relative;width:100%;aspect-ratio:' + ar + ';'
    + (overlay
        ? 'background:transparent;'
        : 'background:repeating-linear-gradient(45deg,rgba(0,0,0,0.02),rgba(0,0,0,0.02) 8px,rgba(0,0,0,0.04) 8px,rgba(0,0,0,0.04) 16px);'
          + 'border:1px solid rgba(0,0,0,0.15);border-radius:8px;overflow:hidden;');

  var caption = (!overlay && opts.title)
    ? '<div class="f10-wf-title" style="font-size:12px;font-weight:600;margin:0 0 6px;color:#555;">'
        + f10WfEsc(opts.title) + (fam ? ' <span style="font-weight:400;color:#888;">(' + f10WfEsc(fam) + ')</span>' : '')
        + '</div>'
    : '';
  var empty = regions.length ? '' :
    '<div class="f10-wf-empty" style="position:absolute;inset:0;display:flex;align-items:center;'
    + 'justify-content:center;color:#999;font-size:12px;">No structure to preview</div>';

  return '<div class="f10-wireframe' + (overlay ? ' f10-wireframe-overlay' : '') + '"'
    + ' data-layout-family="' + f10WfEsc(fam) + '" data-region-count="' + regions.length + '">'
    + caption
    + '<div class="f10-wf-frame" style="' + frameStyle + '">' + boxes + empty + '</div>'
    + '</div>';
}

/* The scoped CSS for the wireframe primitives. Injected once by a consumer
 * (brief editor / review) via ensureWireframeStyles(); kept here so the single
 * renderer owns its own look and both consumers stay identical. */
var F10_WIREFRAME_CSS =
  '.f10-wireframe .f10-wf-region{box-sizing:border-box;border:1.5px solid var(--brand,#7a1f2b);'
  + 'border-radius:4px;background:rgba(122,31,43,0.06);display:flex;align-items:flex-start;'
  + 'justify-content:flex-start;overflow:hidden;}'
  + '.f10-wireframe .f10-wf-region.f10-wf-container{border-style:dashed;background:rgba(0,0,0,0.02);}'
  + '.f10-wireframe .f10-wf-region.f10-wf-image{background:rgba(0,90,150,0.08);border-color:#0a6bb0;}'
  + '.f10-wireframe .f10-wf-label{font-size:10px;line-height:1.25;padding:1px 4px;color:#333;'
  + 'background:rgba(255,255,255,0.78);border-radius:0 0 3px 0;max-width:100%;overflow:hidden;'
  + 'text-overflow:ellipsis;white-space:nowrap;pointer-events:none;}'
  + '.f10-wireframe .f10-wf-item{box-sizing:border-box;border:1px dashed rgba(122,31,43,0.5);border-radius:3px;background:rgba(122,31,43,0.04);}'
  + '.f10-wireframe-overlay{position:absolute;inset:0;}'
  + '.f10-wireframe-overlay .f10-wf-frame{background:transparent!important;border:0!important;}'
  + '.f10-wireframe-overlay .f10-wf-region{border-color:#c8ff00;background:rgba(200,255,0,0.10);}'
  + '.f10-wireframe-overlay .f10-wf-region.f10-wf-image{border-color:#4ad;background:rgba(70,170,221,0.12);}'
  + '.f10-wireframe-overlay .f10-wf-label{background:rgba(0,0,0,0.62);color:#fff;}';

/* Inject the wireframe CSS once into <head> (idempotent by id). A no-op when
 * there is no document (node tests call the renderer directly). */
function f10EnsureWireframeStyles() {
  if (typeof document === 'undefined' || !document.getElementById) return;
  if (document.getElementById('f10-wireframe-styles')) return;
  var head = document.head || (document.getElementsByTagName && document.getElementsByTagName('head')[0]);
  if (!head || !head.appendChild || !document.createElement) return;
  var st = document.createElement('style');
  st.id = 'f10-wireframe-styles';
  st.textContent = F10_WIREFRAME_CSS;
  head.appendChild(st);
}

if (typeof window !== 'undefined') {
  window.f10RenderWireframe = f10RenderWireframe;
  window.f10EnsureWireframeStyles = f10EnsureWireframeStyles;
  window.F10_WIREFRAME_CSS = F10_WIREFRAME_CSS;
}
