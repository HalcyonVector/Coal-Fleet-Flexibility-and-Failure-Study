import { Seam } from './Coal.jsx';
import { REPO } from './util.js';

const A = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

export default function Footer() {
  return (
    <>
      <Seam seed={11} />
      <footer className="foot">
        <div className="foot-cols">
          <section>
            <h2>About</h2>
            <p>
              A fleet-wide test of whether stopping and restarting India’s coal units makes their
              boiler tubes leak, built only from public daily reports.
            </p>
            <p>
              A student research project, not an engineering assessment of any plant. Not affiliated
              with CEA, NTPC or Grid-India.
            </p>
            <p>
              <A href={REPO}>Source code</A>
            </p>
          </section>
          <section>
            <h2>Data</h2>
            <ul>
              <li>
                <A href="https://npp.gov.in/publishedReports">CEA daily generation reports</A>,
                National Power Portal: daily output, outage times and reasons for each unit
              </li>
              <li>
                <A href="https://cea.nic.in/api/cdm-report-version/view-pdf/en/82">
                  CEA CO₂ baseline database
                </A>
                : commissioning dates, fuel and owner
              </li>
              <li>
                <A href="https://grid-india.in/en/reports/daily-psp-report">
                  Grid-India daily PSP reports
                </A>
                : national solar output and demand, parsed by{' '}
                <A href="https://github.com/Deducinnamoroll/Grid-Sentinel">Grid-Sentinel</A>
              </li>
            </ul>
          </section>
          <section>
            <h2>References</h2>
            <ul>
              <li>
                <A href="https://www.downtoearth.org.in/energy/cea-panel-backs-deeper-coal-flexibility-but-concerns-over-long-term-impacts-demand-stronger-evidence">
                  CEA panel backs flexible coal power
                </A>
                , Down To Earth, September 2026
              </li>
              <li>
                <A href="https://doi.org/10.1214/aos/1176345976">
                  Cox’s regression model for counting processes
                </A>
                , Andersen and Gill, 1982
              </li>
              <li>
                <A href="https://doi.org/10.1097/EDE.0b013e3181d61eeb">Negative controls</A>,
                Lipsitch and others, 2010
              </li>
              <li>
                <A href="https://doi.org/10.1111/j.2517-6161.1995.tb02031.x">
                  Controlling the false discovery rate
                </A>
                , Benjamini and Hochberg, 1995
              </li>
              <li>
                <A href="https://arxiv.org/abs/1603.02754">XGBoost</A>, Chen and Guestrin, 2016
              </li>
            </ul>
          </section>
        </div>
        <p className="foot-bar">
          <span>
            Built by <b>Sagnik</b>
          </span>{' '}
          <A href="https://github.com/HalcyonVector">GitHub @HalcyonVector</A>{' '}
          <A href={REPO}>Repository</A> <A href={`${REPO}/blob/main/LICENSE`}>MIT License</A>
        </p>
      </footer>
    </>
  );
}
