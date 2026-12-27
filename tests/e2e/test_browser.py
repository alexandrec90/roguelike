"""The game in a real browser: every page loads, draws, and says nothing went wrong.

The local tier (`.claude/rules/local-e2e.md`): `scripts/e2e.py` runs it, nothing else does.
Each test is a page an agent would otherwise only ever check by hand - both skins, both
of the low-poly skin's backends, the asset lab, the tree lab's GPU parity diff and the
`?bench=1` route, which presses the keys a player would.
"""

from __future__ import annotations

import pytest
from conftest import PNG_DATA_URL, GamePage

pytestmark = pytest.mark.local

# A drawn frame of either skin shows thousands of colours; a black tab shows ~150, all
# from the text over it. The bar sits far enough above the second to mean "drew".
DRAWN = 500
# The lab's default capture, the idle hero on dark and light, is ~35 colours; its two
# grounds alone are two or three.
LAB_DRAWN = 10

# `src/game/bench.ts` `BENCH_ROUTE`, in order.
BENCH_SEGMENTS = ["stand", "north", "strafe", "diagonal", "fight"]


@pytest.mark.parametrize("gpu", ["webgpu", "webgl"])
def test_lowpoly_skin_draws_with_each_backend(game: GamePage, gpu: str) -> None:
    game.open(f"/?skin=lowpoly&gpu={gpu}")
    game.until("() => typeof window.__lowpoly === 'object'")
    # `?gpu=` only orders the tries; a backend that failed falls back in silence but
    # for this line, and a fallback is the failure this test exists to see.
    assert f"Low-poly skin: drawing with {gpu}" in game.infos
    game.draws(DRAWN)
    assert game.faults.errors == []


def test_pixel_skin_draws(game: GamePage) -> None:
    game.open("/?skin=pixel")
    game.until("() => typeof window.__game === 'object'")
    game.draws(DRAWN)
    assert game.faults.errors == []


def test_asset_lab_captures_a_frame(game: GamePage) -> None:
    game.open("/lab.html")
    count = game.until("() => window.assetLab !== undefined && window.assetLab.assets().length")
    assert isinstance(count, int) and count > 0
    snapshot = game.page.evaluate("() => window.assetLab.snapshot()")
    assert snapshot.startswith(PNG_DATA_URL)
    assert game.colours(snapshot) >= LAB_DRAWN
    assert game.faults.errors == []


def test_tree_lab_gpu_matches_the_cpu(game: GamePage) -> None:
    """The volume shader and its CPU reference agree pixel for pixel - the check only this page runs."""
    game.open("/trees.html?renderer=diff")
    game.until("() => window.treeGallery !== undefined && window.treeGallery.parity().bodies > 0")
    parity = game.page.evaluate("() => window.treeGallery.parity()")
    assert parity["webgl2"] is True
    assert parity["mismatched"] == 0, f"{parity['mismatched']} pixels differ across {parity['bodies']} bodies"
    assert game.faults.errors == []


def test_bench_route_walks_and_fights(game: GamePage) -> None:
    """`?bench=1` presses each gait's keys and then fights; every segment must have run frames."""
    game.open("/?skin=pixel&bench=1")
    reports = game.until("() => window.__bench", timeout_s=120.0)
    assert isinstance(reports, list)
    assert [report["name"] for report in reports] == BENCH_SEGMENTS
    for report in reports:
        assert report["work"]["n"] > 0, f"segment {report['name']} drew no frames"
    assert game.faults.errors == []
