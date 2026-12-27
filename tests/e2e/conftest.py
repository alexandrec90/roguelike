"""Fixtures for the local end-to-end tier: a Vite dev server of its own and a real Chrome.

Everything here needs this workstation -- Node with the checkout's `node_modules`, and an
installed Google Chrome with a GPU behind it -- which is why the tests that use it carry
the `local` marker that `addopts` deselects everywhere but `scripts/e2e.py`.

**Why a browser at all.** Nearly all of this game's logic is TypeScript tested by Vitest
in Node, and Node has no WebGL or WebGPU. A shader that fails to compile, a pass sampling
the wrong texture, a backend that never resolves: each type-checks, passes every unit
test and shows as a black canvas on the first frame (`CLAUDE.md`, *Testing*). Loading the
page is the only thing that catches them, so this tier loads it.

**The installed Chrome, not a downloaded one.** `channel="chrome"` drives the browser the
owner plays in, with the machine's own GPU, and costs no browser download; a machine
without it fails here and says so, rather than skipping.

The server is started on a port the OS just handed out, never the worktree's derived dev
port, so the tier cannot collide with a `/preview` server someone left running. Its
output goes to `logs/e2e-vite.log`.
"""

from __future__ import annotations

import base64
import os
import socket
import subprocess
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from playwright.sync_api import Browser, ConsoleMessage, Error, Page, sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[2]
VITE = REPO_ROOT / "node_modules" / "vite" / "bin" / "vite.js"
VITE_LOG = REPO_ROOT / "logs" / "e2e-vite.log"
LOOPBACK = "127.0.0.1"
SERVER_TIMEOUT_S = 90.0
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

# The window every page is opened in: the size the owner's captures are taken at.
VIEWPORT = {"width": 1280, "height": 720}

# A page asks for /favicon.ico on its own and none exists; that 404 is the browser's,
# not the game's.
IGNORED_RESOURCES = ("/favicon.ico",)


def free_port() -> int:
    """A port nothing is listening on, which the OS picked."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((LOOPBACK, 0))
        return int(probe.getsockname()[1])


def answering(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            return bool(response.status == 200)
    except (urllib.error.URLError, OSError):
        return False


@pytest.fixture(scope="session")
def server() -> Iterator[str]:
    """The base URL of a Vite dev server serving this checkout, for the whole run."""
    if not VITE.is_file():
        pytest.fail(f"no {VITE.relative_to(REPO_ROOT)}: run `npm ci` in {REPO_ROOT}")
    port = free_port()
    base = f"http://{LOOPBACK}:{port}"
    VITE_LOG.parent.mkdir(parents=True, exist_ok=True)
    with VITE_LOG.open("w", encoding="utf-8") as log:
        process = subprocess.Popen(
            ["node", str(VITE), "--port", str(port), "--strictPort", "--host", LOOPBACK],
            cwd=REPO_ROOT,
            stdout=log,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            creationflags=NO_WINDOW,
        )
        try:
            deadline = time.monotonic() + SERVER_TIMEOUT_S
            while not answering(f"{base}/"):
                if process.poll() is not None:
                    pytest.fail(f"Vite exited with {process.returncode}; see {VITE_LOG}")
                if time.monotonic() > deadline:
                    pytest.fail(f"Vite did not answer on {base} in {SERVER_TIMEOUT_S:.0f} s; see {VITE_LOG}")
                time.sleep(0.5)
            yield base
        finally:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()


@pytest.fixture(scope="session")
def browser() -> Iterator[Browser]:
    """The installed Google Chrome, headless."""
    with sync_playwright() as playwright:
        try:
            launched = playwright.chromium.launch(channel="chrome", headless=os.environ.get("E2E_HEADED") != "1")
        except Error as error:
            pytest.fail(f"cannot start the installed Google Chrome (channel 'chrome'): {error.message}")
        try:
            yield launched
        finally:
            launched.close()


@dataclass
class Faults:
    """What a page said went wrong: uncaught exceptions and console errors."""

    errors: list[str] = field(default_factory=list)

    def console(self, message: ConsoleMessage) -> None:
        if message.type != "error":
            return
        url = str(message.location.get("url", ""))
        if any(url.endswith(resource) for resource in IGNORED_RESOURCES):
            return
        self.errors.append(f"console: {message.text} ({url})")

    def uncaught(self, error: Error) -> None:
        self.errors.append(f"uncaught: {error.message}")


@dataclass
class GamePage:
    """A Chrome tab on the dev server, with everything it reported going wrong."""

    page: Page
    base: str
    faults: Faults
    infos: list[str]

    def open(self, path: str) -> None:
        self.page.goto(f"{self.base}{path}", wait_until="load")

    def until(self, expression: str, timeout_s: float = 60.0) -> object:
        """Poll `expression` in the page until it is truthy; fail with the page's faults if never."""
        deadline = time.monotonic() + timeout_s
        while True:
            value = self.page.evaluate(expression)
            if value:
                return value
            if time.monotonic() > deadline:
                pytest.fail(f"never true after {timeout_s:.0f} s: {expression}; faults: {self.faults.errors}")
            self.page.wait_for_timeout(500)

    def colours(self, data_url: str | None = None) -> int:
        """Distinct colours in a PNG data URL, or else in a screenshot of the whole tab.

        A blank canvas has one or two; a black game tab ~150, from the text drawn over it.
        """
        if data_url is None:
            png = base64.b64encode(self.page.screenshot()).decode("ascii")
        else:
            png = data_url.removeprefix(PNG_DATA_URL)
        return int(self.page.evaluate(COUNT_COLOURS, png))

    def draws(self, at_least: int, timeout_s: float = 60.0) -> int:
        """Wait for the tab to show at least `at_least` colours; the number it reached."""
        deadline = time.monotonic() + timeout_s
        while True:
            seen = self.colours()
            if seen >= at_least:
                return seen
            if time.monotonic() > deadline:
                pytest.fail(f"the page showed {seen} colours after {timeout_s:.0f} s, wanted {at_least}; faults: {self.faults.errors}")
            self.page.wait_for_timeout(1000)


PNG_DATA_URL = "data:image/png;base64,"

# Decoded in the page because the page already has a PNG decoder; Python's stdlib does not.
COUNT_COLOURS = """async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4) {
    seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  }
  return seen.size;
}"""


@pytest.fixture
def game(browser: Browser, server: str) -> Iterator[GamePage]:
    """A fresh tab whose faults the test asserts on."""
    context = browser.new_context(viewport=VIEWPORT)
    page = context.new_page()
    faults = Faults()
    infos: list[str] = []
    page.on("console", faults.console)
    page.on("console", lambda message: infos.append(message.text) if message.type == "info" else None)
    page.on("pageerror", faults.uncaught)
    try:
        yield GamePage(page, server, faults, infos)
    finally:
        context.close()
