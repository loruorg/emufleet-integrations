// @ts-check
/// <reference lib="dom" />
// The page of a live screen. It sends taps, swipes and keys to the extension, which calls the app.
(() => {
  // @ts-ignore: VS Code gives this function to its pages.
  const vscode = acquireVsCodeApi();
  const screen = /** @type {HTMLImageElement} */ (document.getElementById("screen"));
  const problem = /** @type {HTMLElement} */ (document.getElementById("problem"));

  /** A move shorter than this part of the screen is a tap. */
  const TAP = 0.02;
  const TYPE_DELAY = 40;
  /** @type {Record<string, string>} */
  const KEYS = {
    Enter: "ENTER",
    Backspace: "DEL",
    Delete: "FORWARD_DEL",
    Escape: "BACK",
    Tab: "TAB",
    ArrowUp: "DPAD_UP",
    ArrowDown: "DPAD_DOWN",
    ArrowLeft: "DPAD_LEFT",
    ArrowRight: "DPAD_RIGHT",
  };

  /** @param {string} tool @param {object} args */
  const send = (tool, args) => vscode.postMessage({ tool, args });

  addEventListener("message", ({ data }) => {
    if (data.kind === "picture") {
      screen.src = `data:image/jpeg;base64,${data.data}`;
      screen.hidden = false;
      problem.hidden = true;
    } else {
      problem.textContent = data.text;
      problem.hidden = false;
    }
  });

  /** @param {PointerEvent} event */
  const point = (event) => {
    const box = screen.getBoundingClientRect();
    const part = (/** @type {number} */ value) => Math.min(1, Math.max(0, value));
    return { x: part((event.clientX - box.left) / box.width), y: part((event.clientY - box.top) / box.height) };
  };

  /** @type {{ x: number; y: number; at: number } | null} */
  let down = null;
  screen.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    screen.setPointerCapture(event.pointerId);
    screen.focus();
    down = { ...point(event), at: performance.now() };
  });
  screen.addEventListener("pointerup", (event) => {
    if (!down) return;
    const { x, y, at } = down;
    down = null;
    const to = point(event);
    const time = Math.min(10_000, Math.round(performance.now() - at));
    if (Math.hypot(to.x - x, to.y - y) < TAP) send("tap", time > 400 ? { x, y, hold_ms: time } : { x, y });
    else send("swipe", { from_x: x, from_y: y, to_x: to.x, to_y: to.y, duration_ms: Math.max(80, time) });
  });
  screen.addEventListener("pointercancel", () => {
    down = null;
  });

  let text = "";
  /** @type {number | undefined} */
  let timer;
  const type = () => {
    if (text) send("type_text", { text });
    text = "";
  };
  screen.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const key = KEYS[event.key];
    if (!key && event.key.length !== 1) return;
    // Shift+Tab leaves the screen, so that a keyboard user is not caught in it.
    if (event.key === "Tab" && event.shiftKey) return;
    event.preventDefault();
    clearTimeout(timer);
    if (key) {
      type();
      send("press_key", { key });
    } else {
      text += event.key;
      timer = setTimeout(type, TYPE_DELAY);
    }
  });

  for (const button of document.querySelectorAll("button")) {
    const { tool = "", key } = button.dataset;
    button.addEventListener("click", () => send(tool, key ? { key } : {}));
  }
})();
