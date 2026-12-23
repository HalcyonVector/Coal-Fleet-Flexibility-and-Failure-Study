import { useLayoutEffect, useRef, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Theme } from '@astryxdesign/core/theme';
import { boilerTheme } from './theme/boiler.js';
import Wall from './Wall.jsx';
import { Seam } from './Coal.jsx';
import Fleet, { UnitFinder } from './Fleet.jsx';
import { Forest, HazardCurve, YearLines } from './charts.jsx';
import { longDate, num, parseDay, useSize } from './util.js';

export default function Home({ site, cells, open, restore }) {
  const { results: R, counts, coverage, yearly } = site;
  const [ret, setRet] = useState('rsd');
  useLayoutEffect(() => { document.title = 'Does flexing break coal plants?'; window.scrollTo(0, restore || 0); }, [restore]);
  const H = [['Subcritical units', R.h4_supercritical.no], ['Supercritical units', R.h4_supercritical.yes], ['Under 25 years old', R.h4_age.no], ['25 years or older', R.h4_age.yes]];
  const names = { tube: 'Boiler tube leaks', mechanical: 'Other boiler and turbine faults', electrical: 'Electrical faults', external: 'Fuel, water and grid' };
  const cur = R.curve_tube[ret]; const ctl = R.curve_external[ret];
  return (
    <>
      <section className="hero">
        <nav aria-label="Page"><b>India’s coal fleet, daily</b><span><a href="#finding" onClick={jump}>The finding</a><a href="#fleet" onClick={jump}>Fleet today</a><a href="#method" onClick={jump}>Method</a></span></nav>
        <div className="hero-head">
          <h1>Does flexing break coal plants?</h1>
          <p>{num(site.units.length)} Indian coal units, {num(counts.tube)} boiler tube leaks, every day since April 2019.</p>
        </div>
        <Theme theme={boilerTheme} mode="dark"><Wall site={site} cells={cells} open={open} /></Theme>
      </section>

      <section className="question">
        <h2>Solar pushes coal units down at noon. Someone has to say what that costs.</h2>
        <div>
          <p>In August 2026 a Central Electricity Authority committee found no significant damage from running coal units at 55% load. Its damage analysis covered two units, both NTPC’s, and its statistics could not settle the matter.</p>
          <p>NTPC disagrees and blames flexing for tube leaks. CEA’s own daily reports list every stop and its reason, so the whole fleet can be tested.</p>
        </div>
      </section>
      <Seam flip />

      <section className="finding" id="finding">
        <header>
          <h2>FINDING HEAD</h2>
          <p>FINDING TEXT</p>
        </header>
        <div className="finding-pick">
          <span>Days after coming back from</span>
          <SegmentedControl label="Return to service after" value={ret} onChange={setRet}>
            <SegmentedControlItem value="rsd" label="Reserve shutdown" />
            <SegmentedControlItem value="other" label="Any other stop" />
          </SegmentedControl>
        </div>
        <HazardCurve tube={cur} control={ctl} />
      </section>

      <section className="versus">
        <header><h2>VERSUS HEAD</h2><p>VERSUS TEXT</p></header>
        <Forest caption="Change in tube-leak rate per dose of flexing" rows={[
          { label: 'One more reserve shutdown', note: 'in the past 30 days', ...R.m2.terms.starts_30d, strong: true },
          { label: 'Ten more low-load days', note: 'under 55%, in the past 30', ...R.m2.terms.low10, strong: true },
          { label: 'Wider load swings', note: '10 points more, past 7 days', ...R.m2.terms.swing },
        ]} />
      </section>

      <section className="which">
        <header><h2>WHICH HEAD</h2><p>WHICH TEXT</p></header>
        <Forest caption="Change in tube-leak rate in the 30 days after a reserve shutdown, by unit type" rows={H.map(([label, r]) => ({ label, ...r }))} />
      </section>

      <section className="atlas">
        <header><h2>ATLAS HEAD</h2><p>ATLAS TEXT</p></header>
        <YearLines rows={yearly} series={[
          { key: 'solar', label: 'Solar output, GWh a day', unit: '', dp: 0 },
          { key: 'low', label: 'Days run under 55% load', unit: '%', dp: 0 },
          { key: 'tube', label: 'Tube leaks per 1,000 unit-days', unit: '', dp: 1 },
        ]} partial="PARTIAL" />
      </section>

      <Theme theme={boilerTheme} mode="dark"><Fleet site={site} cells={cells} open={open} /><div className="finder"><UnitFinder units={site.units} open={open} /></div></Theme>

      <section className="method" id="method">
        <header><h2>METHOD HEAD</h2><p>METHOD TEXT</p></header>
        <div className="method-grid">
          <div><h3>Same test, other failures</h3><Forest caption="Main model on each cause of failure" rows={Object.keys(names).map((k) => ({ label: names[k], note: `${num(R.m3[k].events)} events`, ...R.m3[k], strong: k === 'tube' }))} /></div>
          <div><h3>Same test, other samples</h3><Forest caption="Main model on other samples and definitions" rows={R.robustness.m1.map((r, i) => ({ ...r, note: undefined, strong: !i }))} /></div>
        </div>
        <Placebo draws={R.placebo} real={R.m1.primary.rr} />
        <div className="limits">
          <h3>What this cannot see</h3>
          <ul>
            <li>Ramps inside a day. A unit averaging 70% may have dipped to 55% at noon.</li>
            <li>The true cause. Reasons are what stations reported to CEA.</li>
            <li>Slow wear. The window is 30 days; fatigue can take years.</li>
          </ul>
          <p className="note">Coverage: {num(coverage.ok)} of {num(coverage.days)} daily reports, {coverage.failed} of which could not be read. Record runs to {longDate(parseDay(site.to))}.</p>
        </div>
      </section>
    </>
  );
}

function jump(e) {
  e.preventDefault();
  const t = document.querySelector(e.currentTarget.getAttribute('href'));
  t.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function Placebo({ draws, real }) {
  const ref = useRef(null); const w = useSize(ref) || 600;
  const lo = Math.min(...draws, real, 0.85); const hi = Math.max(...draws, real, 1.15);
  const x = (v) => 20 + ((w - 40) * (v - lo)) / (hi - lo);
  const seen = {};
  return (
    <figure className="placebo">
      <div ref={ref}><svg width={w} height="130" role="img" aria-label={`${draws.length} runs with fake restart dates gave rate ratios from ${Math.min(...draws).toFixed(2)} to ${Math.max(...draws).toFixed(2)}. The real dates gave ${real.toFixed(2)}.`}>
        <line x1="0" x2={w} y1="100" y2="100" className="grid one" />
        {draws.map((d, i) => { const b = Math.round(x(d) / 9); seen[b] = (seen[b] || 0) + 1; return <circle key={i} cx={b * 9} cy={100 - 8 * seen[b] + 2} r="3.4" className="fake" />; })}
        <line x1={x(real)} x2={x(real)} y1="22" y2="100" className="real" />
        <text x={x(real)} y="15" textAnchor={x(real) > w - 120 ? 'end' : x(real) < 120 ? 'start' : 'middle'}>real dates {real.toFixed(2)}×</text>
        <text x={x(1)} y="122" textAnchor="middle">no change</text>
      </svg></div>
      <figcaption>Each dot reruns the test with every unit’s restart dates replaced by random ones.</figcaption>
    </figure>
  );
}
