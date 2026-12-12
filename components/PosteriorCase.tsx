"use client";

import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { ArrowUpRight } from "./icons";
import { posterior } from "@/lib/content";
import { demoLifts, demoPhases, demoToday, demoTrend, demoWeighIns, type DemoLift } from "@/lib/posterior-demo";

/* ── the app's own math (web/src/data/strength.ts) ──────────────── */

/** The latent e1RM on a day, one value per posterior draw. */
function latent(l: DemoLift, day: number): Float64Array {
  const t = day - l.firstDay;
  const out = new Float64Array(l.S.length);
  for (let i = 0; i < out.length; i++) out[i] = l.S[i] * (1 + l.g[i] * (1 - Math.exp(-l.k[i] * t)));
  return out;
}

/** numpy's default (linear) quantile of sorted values. */
function quantile(sorted: Float64Array, p: number): number {
  const n = sorted.length;
  const h = n * p + (1 - p) - 1;
  const lo = Math.min(Math.max(Math.floor(h), 0), n - 1);
  const hi = Math.min(lo + 1, n - 1);
  const t = h - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * t;
}

function goalOdds(l: DemoLift, kg: number, day: number): number {
  const v = latent(l, day);
  let n = 0;
  for (const x of v) if (x >= kg) n++;
  return n / v.length;
}

function formatOdds(p: number): string {
  if (p < 0.005) return "<1%";
  if (p > 0.995) return ">99%";
  return `${Math.round(p * 100)}%`;
}

const kgText = (kg: number) => (Number.isInteger(kg) ? String(kg) : kg.toFixed(1));

/* ── goal chart geometry ────────────────────────────────────────── */

const VW = 720;
const VH = 360;
const M = { l: 46, r: 18, t: 22, b: 40 };
const WEEK = 7;
const MAX_WEEKS = 26;
const DMAX = demoToday + MAX_WEEKS * WEEK;
const PLATE = 2.5;

type Fan = { day: number; q: number[] }[];

function buildFan(l: DemoLift): Fan {
  const pts: Fan = [];
  for (let day = l.firstDay; ; day = Math.min(day + 3, DMAX)) {
    const v = latent(l, day).sort();
    pts.push({ day, q: [0.1, 0.25, 0.5, 0.75, 0.9].map((p) => quantile(v, p)) });
    if (day >= DMAX) return pts;
  }
}

type LiftKey = keyof typeof demoLifts;

export default function PosteriorCase() {
  const [liftKey, setLiftKey] = useState<LiftKey>("bench");
  const lift = demoLifts[liftKey];
  const [goal, setGoal] = useState(lift.goal);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  const fan = useMemo(() => buildFan(lift), [lift]);
  const dom = useMemo(() => {
    const vals = lift.sessions.map((s) => s[1]);
    const lo = Math.floor(Math.min(...vals, fan[0].q[0]) - 3);
    const hi = Math.ceil(Math.max(...vals, fan[fan.length - 1].q[4]) + 5);
    return { lo, hi };
  }, [lift, fan]);

  const sx = useCallback((d: number) => M.l + (d / DMAX) * (VW - M.l - M.r), []);
  const sy = useCallback((v: number) => VH - M.b - ((v - dom.lo) / (dom.hi - dom.lo)) * (VH - M.t - M.b), [dom]);

  const odds = useMemo(() => goalOdds(lift, goal.kg, goal.day), [lift, goal]);
  const range = useMemo(() => {
    const v = latent(lift, goal.day).sort();
    return [Math.round(quantile(v, 0.1)), Math.round(quantile(v, 0.9))];
  }, [lift, goal.day]);

  const band = (a: number, b: number) => {
    const top = fan.map((p, i) => `${i ? "L" : "M"}${sx(p.day).toFixed(1)},${sy(p.q[b]).toFixed(1)}`).join("");
    const bottom = [...fan]
      .reverse()
      .map((p) => `L${sx(p.day).toFixed(1)},${sy(p.q[a]).toFixed(1)}`)
      .join("");
    return `${top}${bottom}Z`;
  };
  const median = fan.map((p, i) => `${i ? "L" : "M"}${sx(p.day).toFixed(1)},${sy(p.q[2]).toFixed(1)}`).join("");

  const weeks = Math.round((goal.day - demoToday) / WEEK);
  const minKg = dom.lo + PLATE;
  const maxKg = dom.hi - PLATE;
  const setClamped = (kg: number, day: number) => {
    const w = Math.min(MAX_WEEKS, Math.max(1, Math.round((day - demoToday) / WEEK)));
    const k = Math.min(maxKg, Math.max(minKg, Math.round(kg / PLATE) * PLATE));
    setGoal((g) => (g.kg === k && g.day === demoToday + w * WEEK ? g : { kg: k, day: demoToday + w * WEEK }));
  };

  const toData = (e: PointerEvent) => {
    const el = svg.current;
    const ctm = el?.getScreenCTM();
    if (!el || !ctm) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const day = ((pt.x - M.l) / (VW - M.l - M.r)) * DMAX;
    const kg = dom.lo + ((VH - M.b - pt.y) / (VH - M.t - M.b)) * (dom.hi - dom.lo);
    return { day, kg };
  };

  const onDown = (e: PointerEvent<SVGElement>, fromHandle: boolean) => {
    if (!fromHandle && e.pointerType === "touch") return;
    const d = toData(e);
    if (!d || (!fromHandle && d.day < demoToday)) return;
    dragging.current = true;
    svg.current?.setPointerCapture(e.pointerId);
    setClamped(d.kg, d.day);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!dragging.current) return;
    const d = toData(e);
    if (d) setClamped(d.kg, d.day);
  };
  const onUp = (e: PointerEvent<SVGSVGElement>) => {
    dragging.current = false;
    if (svg.current?.hasPointerCapture(e.pointerId)) svg.current.releasePointerCapture(e.pointerId);
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, [number, number]> = {
      ArrowUp: [PLATE, 0],
      ArrowDown: [-PLATE, 0],
      ArrowRight: [0, WEEK],
      ArrowLeft: [0, -WEEK],
    };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    setClamped(goal.kg + m[0], goal.day + m[1]);
  };

  const pick = (k: LiftKey) => {
    setLiftKey(k);
    setGoal(demoLifts[k].goal);
  };

  const gx = sx(goal.day);
  const gy = sy(goal.kg);
  const yTicks = useMemo(() => {
    const step = dom.hi - dom.lo > 30 ? 10 : 5;
    const out: number[] = [];
    for (let v = Math.ceil(dom.lo / step) * step; v <= dom.hi; v += step) out.push(v);
    return out;
  }, [dom]);
  const liftName = lift.name.toLowerCase();
  const sentence = `${formatOdds(odds)} chance of a ${kgText(goal.kg)} kg ${liftName} in ${weeks} week${weeks === 1 ? "" : "s"}`;

  return (
    <article className="case case--posterior" aria-labelledby="posterior-title">
      <header className="case__head">
        <div className="case__label" data-reveal>
          <span className="case__num">Case 02</span>
          <span className="case__rule" aria-hidden />
          <span>Bayesian forecasting · Full stack · Self-hosted</span>
        </div>
        <div className="case__intro">
          <div>
            <h3 id="posterior-title" className="case__title" data-reveal>
              Posterior
            </h3>
            <p className="case__question" data-reveal style={{ "--d": "80ms" } as CSSProperties}>
              {posterior.question}
            </p>
            <p className="case__pitch" data-reveal style={{ "--d": "120ms" } as CSSProperties}>
              {posterior.pitch}
            </p>
          </div>
          <div className="case__aside" data-reveal style={{ "--d": "140ms" } as CSSProperties}>
            <dl className="specs">
              {posterior.specs.map((s) => (
                <div key={s.k}>
                  <dt>{s.k}</dt>
                  <dd>{s.v}</dd>
                </div>
              ))}
            </dl>
            <div className="case__links">
              <a className="btn btn--primary btn--sm" href={posterior.demo} target="_blank" rel="noopener">
                Try the demo <ArrowUpRight />
              </a>
              <span className="case__status">
                <i aria-hidden /> In progress: milestone 3 of 5
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ── goal odds ─────────────────────────────────────────── */}
      <div className="odds" data-reveal>
        <div className="odds__chart">
          <div className="odds__bar">
            <div className="tabs" role="tablist" aria-label="Lift">
              {(Object.keys(demoLifts) as LiftKey[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={k === liftKey}
                  className={`tab${k === liftKey ? " is-on" : ""}`}
                  onClick={() => pick(k)}
                >
                  {demoLifts[k].name}
                </button>
              ))}
            </div>
            <span className="odds__chip">Simulated lifter · public demo data</span>
          </div>

          <svg
            ref={svg}
            viewBox={`0 0 ${VW} ${VH}`}
            className="gchart"
            role="img"
            aria-label={`${lift.name}: ${lift.sessions.length} sessions over six months, and the model's forecast fan. ${sentence}.`}
            onPointerDown={(e) => onDown(e, false)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <defs>
              <clipPath id="gclip">
                <rect x={0} y={0} width={gx} height={VH} />
              </clipPath>
            </defs>

            <rect
              className="gchart__future"
              x={sx(demoToday)}
              y={M.t}
              width={sx(DMAX) - sx(demoToday)}
              height={VH - M.t - M.b}
            />

            {yTicks.map((v) => (
              <g key={v} className="gchart__grid">
                <line x1={M.l} x2={VW - M.r} y1={sy(v)} y2={sy(v)} />
                <text x={M.l - 10} y={sy(v) + 4} textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            {[-24, -16, -8, 0, 8, 16, 24].map((w) => (
              <text key={w} className="gchart__tick" x={sx(demoToday + w * WEEK)} y={VH - M.b + 20} textAnchor="middle">
                {w === 0 ? "today" : `${w > 0 ? "+" : "−"}${Math.abs(w)} wk`}
              </text>
            ))}
            <text className="gchart__axis" x={M.l - 10} y={M.t - 8} textAnchor="end">
              kg
            </text>

            <g clipPath="url(#gclip)" className="gchart__fan">
              <path d={band(0, 4)} className="b80" />
              <path d={band(1, 3)} className="b50" />
              <path d={median} className="med" />
            </g>

            <line className="gchart__today" x1={sx(demoToday)} x2={sx(demoToday)} y1={M.t} y2={VH - M.b} />

            {lift.sessions.map(([d, v]) => (
              <circle key={d} className="gchart__dot" cx={sx(d)} cy={sy(v)} r={3.2} />
            ))}

            <g className="gchart__goal">
              <line x1={sx(demoToday)} x2={gx} y1={gy} y2={gy} />
              <line x1={gx} x2={gx} y1={gy} y2={VH - M.b} />
              <text x={gx + (gx > VW * 0.62 ? -16 : 16)} y={gy - 14} textAnchor={gx > VW * 0.62 ? "end" : "start"}>
                {kgText(goal.kg)} kg · +{weeks} wk
              </text>
              <g
                className="gchart__handle"
                transform={`translate(${gx} ${gy})`}
                tabIndex={0}
                role="slider"
                aria-label="Goal: arrow keys change the weight and the date"
                aria-valuemin={minKg}
                aria-valuemax={maxKg}
                aria-valuenow={goal.kg}
                aria-valuetext={sentence}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onDown(e, true);
                }}
                onKeyDown={onKey}
              >
                <circle r={34} className="hit" />
                <circle r={11} className="halo" />
                <circle r={5.5} className="core" />
              </g>
            </g>
          </svg>
          <p className="odds__hint">Drag the goal, or focus it and use the arrow keys.</p>
        </div>

        <aside className="odds__panel" aria-live="polite">
          <p className="panel__kicker">Goal odds</p>
          <p className="odds__big">{formatOdds(odds)}</p>
          <p className="odds__goal">
            chance of a <b>{kgText(goal.kg)} kg</b> {liftName} in{" "}
            <b>
              {weeks} week{weeks === 1 ? "" : "s"}
            </b>
          </p>
          <p className="odds__range">
            Likely {range[0]} to {range[1]} kg by then.
          </p>
          <dl className="odds__facts">
            <div>
              <dt>500</dt>
              <dd>posterior draws</dd>
            </div>
            <div>
              <dt>{lift.sessions.length}</dt>
              <dd>sessions</dd>
            </div>
            <div>
              <dt>1.002</dt>
              <dd>max R-hat</dd>
            </div>
          </dl>
          <p className="panel__note">
            The share of the model&rsquo;s posterior draws whose growth curve reaches the goal by its date. Same math as
            the app, which works the odds out on the phone, offline.
          </p>
        </aside>
      </div>

      {/* ── three models ───────────────────────────────────────── */}
      <div className="pmodels">
        {posterior.models.map((m, i) => (
          <article
            key={m.id}
            className={`pmodel pmodel--${m.id}`}
            data-reveal
            style={{ "--d": `${i * 90}ms` } as CSSProperties}
          >
            <div className="pmodel__viz">
              {m.id === "e1rm" ? <E1rmViz /> : m.id === "kalman" ? <KalmanViz /> : <PriorsViz />}
            </div>
            <p className="panel__kicker">{m.kicker}</p>
            <h4 className="pmodel__title">{m.title}</h4>
            <p className="pmodel__body">{m.body}</p>
          </article>
        ))}
      </div>

      {/* ── where it runs + how it's graded ────────────────────── */}
      <div className="pbottom">
        <section className="panel parch" data-reveal aria-labelledby="parch-title">
          <div className="panel__head">
            <p className="panel__kicker">Self-hosted</p>
            <h4 id="parch-title">My data never leaves my server.</h4>
          </div>
          <div className="parch__flow">
            <div className="parch__node">
              <b>iPhone</b>
              <span>Offline-first PWA. Sets are saved on the phone and sync when they can.</span>
            </div>
            <div className="parch__link">
              <span>private HTTPS over Tailscale</span>
            </div>
            <div className="parch__node parch__node--server">
              <b>Home server · Docker</b>
              <span>FastAPI, Postgres, and a memory-capped worker that refits the models every night.</span>
              <ul className="tags">
                <li>nightly backups</li>
                <li>encrypted off-site copy</li>
                <li>restore drills</li>
              </ul>
            </div>
            <div className="parch__node parch__node--demo">
              <b>Public demo · Vercel</b>
              <span>
                Same app on a simulated lifter. No route to the server, and CI fails the build if one appears.
              </span>
            </div>
          </div>
          <ol className="pmiles" aria-label="Milestones">
            {posterior.milestones.map((m) => (
              <li key={m.id} className={`pmiles__m is-${m.state}`}>
                <i aria-hidden />
                <b>{m.id}</b>
                <span>{m.label}</span>
              </li>
            ))}
          </ol>
        </section>

        <section
          className="panel pgrade"
          data-reveal
          style={{ "--d": "100ms" } as CSSProperties}
          aria-labelledby="pgrade-title"
        >
          <div className="panel__head">
            <p className="panel__kicker">Graded, not just predicted</p>
            <h4 id="pgrade-title">Every forecast is archived, then scored when its date arrives.</h4>
          </div>
          <div
            className="pgrade__chart"
            role="img"
            aria-label="Forecast error by horizon. Growth curve: 2.3% at 7 days to 2.7% at 56 days. Straight-line trend: 2.7% to 5.9%."
          >
            {posterior.backtest.map((b, i) => (
              <div key={b.ahead} className="pgrade__row" style={{ "--i": i } as CSSProperties}>
                <span className="pgrade__ahead">{b.ahead}</span>
                <span className="pgrade__bars">
                  <span className="pgrade__bar pgrade__bar--curve" style={{ "--w": b.curve / 6 } as CSSProperties}>
                    <em>{b.curve.toFixed(1)}%</em>
                  </span>
                  <span className="pgrade__bar pgrade__bar--line" style={{ "--w": b.line / 6 } as CSSProperties}>
                    <em>{b.line.toFixed(1)}%</em>
                  </span>
                </span>
              </div>
            ))}
          </div>
          <p className="pgrade__legend" aria-hidden>
            <span>
              <i className="sw-curve" /> Bayesian growth curve
            </span>
            <span>
              <i className="sw-line" /> straight-line trend
            </span>
          </p>
          <p className="panel__note">
            Forecast error (MAPE) by how far ahead, from a weekly backtest on the demo&rsquo;s simulated lifter: 24
            fits, all past the diagnostics gate. The live report card on my own lifts comes with milestone 5.
          </p>
        </section>
      </div>
    </article>
  );
}

/* ── model micro-vizzes ─────────────────────────────────────────── */

function E1rmViz() {
  const [reps, setReps] = useState(5);
  const [rir, setRir] = useState(1);
  const w = 82.5;
  const ok = reps + rir <= 12;
  const est = w * (1 + (reps + rir) / 30);
  return (
    <div className="e1v">
      <div className="e1v__set">
        <span>{w} kg</span>
        <span className="e1v__x">×</span>
        <span className="e1v__step">
          <button type="button" aria-label="Fewer reps" onClick={() => setReps((r) => Math.max(1, r - 1))}>
            −
          </button>
          <b>{reps}</b> reps
          <button type="button" aria-label="More reps" onClick={() => setReps((r) => Math.min(15, r + 1))}>
            +
          </button>
        </span>
        <span className="e1v__step">
          <button type="button" aria-label="Fewer reps in reserve" onClick={() => setRir((r) => Math.max(0, r - 1))}>
            −
          </button>
          <b>{rir}</b> in reserve
          <button type="button" aria-label="More reps in reserve" onClick={() => setRir((r) => Math.min(5, r + 1))}>
            +
          </button>
        </span>
      </div>
      <p className="e1v__formula">
        {w} × (1 + ({reps} + {rir}) / 30)
      </p>
      <p className={`e1v__out${ok ? "" : " is-off"}`} aria-live="polite">
        {ok ? (
          <>
            <b>{est.toFixed(1)} kg</b> estimated max
          </>
        ) : (
          <>Over 12 reps to failure: not counted</>
        )}
      </p>
    </div>
  );
}

function KalmanViz() {
  const W = 300;
  const H = 150;
  const P = { l: 4, r: 4, t: 20, b: 8 };
  const last = demoTrend[demoTrend.length - 1];
  const vals = demoWeighIns.map((r) => r[1]);
  const lo = Math.min(...vals) - 0.4;
  const hi = Math.max(...vals) + 0.4;
  const x = (d: number) => P.l + (d / last[0]) * (W - P.l - P.r);
  const y = (v: number) => H - P.b - ((v - lo) / (hi - lo)) * (H - P.t - P.b);
  const Z = 1.2816;
  const top = demoTrend
    .map((s, i) => `${i ? "L" : "M"}${x(s[0]).toFixed(1)},${y(s[1] + Z * s[2]).toFixed(1)}`)
    .join("");
  const bot = [...demoTrend]
    .reverse()
    .map((s) => `L${x(s[0]).toFixed(1)},${y(s[1] - Z * s[2]).toFixed(1)}`)
    .join("");
  const line = demoTrend.map((s, i) => `${i ? "L" : "M"}${x(s[0]).toFixed(1)},${y(s[1]).toFixed(1)}`).join("");
  const names: Record<string, string> = { cut: "cut", maintenance: "maint.", bulk: "lean bulk" };
  return (
    <div className="kv">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="kv__svg"
        role="img"
        aria-label="Six months of noisy weigh-ins with the Kalman trend and its 80% band through a cut, maintenance and a lean bulk."
      >
        {demoPhases.map((p, i) => (
          <g key={p.name} className="kv__phase">
            {i ? <line x1={x(p.from)} x2={x(p.from)} y1={P.t - 6} y2={H - P.b} /> : null}
            <text x={x(p.from) + 5} y={P.t - 8}>
              {names[p.name] ?? p.name}
            </text>
          </g>
        ))}
        <path d={`${top}${bot}Z`} className="kv__band" />
        {demoWeighIns.map(([d, v], i) => (
          <circle key={i} cx={x(d)} cy={y(v)} r={1.6} className="kv__dot" />
        ))}
        <path d={line} className="kv__line" />
      </svg>
      <p className="kv__read">
        <span>
          trend <b>{last[1].toFixed(1)} kg</b>
        </span>
        <span>
          burn <b>{last[3].toLocaleString("en-US")} kcal/day</b>
        </span>
      </p>
    </div>
  );
}

function PriorsViz() {
  const max = 10;
  const ages = ["0–1 yr", "1–3 yr", "3+ yr"];
  return (
    <div className="pv">
      <div
        className="pv__grid"
        role="img"
        aria-label="Median first-year gain for men by training age. Squat 9.4%, 4.6%, 2.7%. Bench 7.3%, 3.9%, 1.7%. Deadlift 7.0%, 3.0%, 1.7%."
      >
        {posterior.priorGains.map((r) => (
          <div key={r.lift} className="pv__lift">
            <div className="pv__bars">
              {r.gains.map((g, i) => (
                <span key={i} className={`pv__bar pv__bar--${i}`} style={{ "--h": g / max } as CSSProperties}>
                  <em>{g.toFixed(1)}%</em>
                </span>
              ))}
            </div>
            <b>{r.lift}</b>
          </div>
        ))}
      </div>
      <p className="pv__cap">Median first-year gain, men, from 1,034,988 meet results</p>
      <p className="pv__key">
        {ages.map((a, i) => (
          <span key={a}>
            <i className={`pv__sw pv__sw--${i}`} /> {a}
          </span>
        ))}
      </p>
    </div>
  );
}
