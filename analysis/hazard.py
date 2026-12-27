"""Poisson rate model with absorbed fixed effects and cluster-robust errors.

Daily failures are rare, so a Poisson model on unit-days with a log online-time offset
is a piecewise-exponential survival model: exp(beta) is a rate (hazard) ratio.
"""

import numpy as np
import pandas as pd
import scipy.sparse as sp
from scipy.stats import norm


def _dummies(codes, drop_first=False):
    k = codes.max() + 1
    m = sp.csr_matrix((np.ones(len(codes)), (np.arange(len(codes)), codes)), shape=(len(codes), k))
    return m[:, 1:] if drop_first else m


def fit(df, y, x, fe=("unit_id", "ym"), exposure="online", cluster="station", collapse=True, tol=1e-9):
    """Returns (table, info). Units with no event carry no within-unit information and drop out."""
    x = list(x)
    d = df[[y, exposure, cluster, *fe, *x]].dropna()
    for f in fe:  # a fixed-effect level with zero events has rate zero: remove it
        tot = d.groupby(f, observed=True)[y].transform("sum")
        d = d[tot > 0]
    if collapse:
        d = d.groupby([*fe, cluster, *x], observed=True, sort=False)[[y, exposure]].sum().reset_index()
    fcodes = [pd.factorize(d[f])[0] for f in fe]
    X = d[x].to_numpy(float)
    keep = [i for i in range(len(x)) if X[:, i].std() > 0]
    names = [x[i] for i in keep]
    X = X[:, keep]
    mu_x, sd_x = X.mean(0), X.std(0)
    Z = sp.hstack([sp.csr_matrix((X - mu_x) / sd_x)] + [_dummies(c, i > 0) for i, c in enumerate(fcodes)]).tocsr()
    Y = d[y].to_numpy(float)
    off = np.log(np.maximum(d[exposure].to_numpy(float), 1 / 48))
    p = len(names)
    b = np.zeros(Z.shape[1])
    b[p : p + fcodes[0].max() + 1] = np.log(Y.sum() / np.exp(off).sum())
    dev = np.inf
    for _ in range(60):
        eta = Z @ b
        m = np.exp(np.clip(eta + off, -30, 10))
        H = (Z.T @ Z.multiply(m[:, None])).toarray()
        H[np.diag_indices_from(H)] += 1e-9
        step = np.linalg.solve(H, Z.T @ (Y - m))
        b += np.clip(step, -4, 4)
        new = -2 * (Y @ (Z @ b + off) - np.exp(np.clip(Z @ b + off, -30, 10)).sum())
        if abs(new - dev) < tol * (abs(new) + 1):
            break
        dev = new
    m = np.exp(Z @ b + off)
    H = (Z.T @ Z.multiply(m[:, None])).toarray()
    H[np.diag_indices_from(H)] += 1e-9
    A = np.linalg.inv(H)[:p]
    g = pd.factorize(d[cluster])[0]
    G = g.max() + 1
    S = (_dummies(g).T @ Z.multiply((Y - m)[:, None])).toarray()
    V = (A @ (S.T @ S) @ A.T) * G / (G - 1)
    V = V / np.outer(sd_x, sd_x)
    beta = b[:p] / sd_x
    se = np.sqrt(np.diag(V))
    t = pd.DataFrame(
        {
            "term": names,
            "beta": beta,
            "se": se,
            "rr": np.exp(beta),
            "lo": np.exp(beta - 1.96 * se),
            "hi": np.exp(beta + 1.96 * se),
            "p": 2 * norm.sf(np.abs(beta / se)),
        }
    ).set_index("term")
    info = {
        "events": int(Y.sum()),
        "unit_days": float(d[exposure].sum()),
        "clusters": int(G),
        "units": int(fcodes[0].max() + 1),
        "V": pd.DataFrame(V, names, names),
    }
    return t, info


def contrast(table, info, weights: dict):
    """Linear combination of coefficients: (estimate, se, p)."""
    w = pd.Series(weights).reindex(table.index).fillna(0).to_numpy()
    est = float(w @ table.beta)
    se = float(np.sqrt(w @ info["V"].to_numpy() @ w))
    return est, se, float(2 * norm.sf(abs(est / se)))


def bh(p):
    """Benjamini-Hochberg adjusted p-values."""
    p = np.asarray(p, float)
    o = np.argsort(p)
    q = np.minimum.accumulate((p[o] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
    out = np.empty_like(p)
    out[o] = np.minimum(q, 1)
    return out
