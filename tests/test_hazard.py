import numpy as np
import pandas as pd
import statsmodels.api as sm

from analysis.hazard import bh, fit


def sample(beta=0.5, n=40000, seed=1):
    r = np.random.default_rng(seed)
    d = pd.DataFrame(
        {
            "unit_id": r.integers(0, 30, n),
            "ym": r.integers(0, 12, n),
            "x": r.integers(0, 2, n),
            "online": r.uniform(0.3, 1, n),
        }
    )
    d["station"] = d.unit_id // 2
    u, m = r.normal(0, 0.5, 30), r.normal(0, 0.2, 12)
    d["y"] = r.poisson(d.online * np.exp(-3 + beta * d.x + u[d.unit_id] + m[d.ym]))
    return d


def test_matches_statsmodels_with_dummies():
    d = sample()
    t, info = fit(d, "y", ["x"])
    X = pd.get_dummies(d[["unit_id", "ym"]].astype(str), drop_first=True, dtype=float)
    X = sm.add_constant(pd.concat([d[["x"]].astype(float), X], axis=1))
    ref = sm.GLM(d.y, X, family=sm.families.Poisson(), offset=np.log(d.online)).fit(
        cov_type="cluster", cov_kwds={"groups": d.station, "use_correction": False}
    )
    assert abs(t.loc["x", "beta"] - ref.params["x"]) < 1e-5
    G = info["clusters"]
    assert abs(t.loc["x", "se"] - ref.bse["x"] * np.sqrt(G / (G - 1))) < 1e-4


def test_collapse_does_not_change_the_answer():
    d = sample()
    a, _ = fit(d, "y", ["x"], collapse=True)
    b, _ = fit(d, "y", ["x"], collapse=False)
    assert np.allclose(a.loc["x"], b.loc["x"], atol=1e-6)


def test_recovers_null():
    t, _ = fit(sample(beta=0), "y", ["x"])
    assert t.loc["x", "lo"] < 1 < t.loc["x", "hi"]


def test_bh_is_monotone_and_bounded():
    q = bh([0.001, 0.02, 0.03, 0.9])
    assert np.allclose(q, [0.004, 0.04, 0.04, 0.9])
