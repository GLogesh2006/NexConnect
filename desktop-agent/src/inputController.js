/**
 * InputController
 * Wraps @nut-tree-fork/nut-js (optional native OS control backend) with:
 *  - Explicit coordinate normalization (0..1 -> primary display size)
 *  - Key name allowlist & safe mapping
 *  - Rate limiting and emergency stop support
 *  - Dry-run fallback when native addon is not installed
 */

const BUTTON_MAP = {
  0: 'left',
  1: 'middle',
  2: 'right',
  left: 'left',
  middle: 'middle',
  right: 'right'
};

class InputController {
  constructor({ dryRun = false } = {}) {
    this.dryRun = dryRun;
    this.nut = null;
    this.screenSize = { width: 1920, height: 1080 };
    this.lastMoveAt = 0;
    this.enabled = false;
  }

  async init() {
    if (this.dryRun) {
      console.log('[InputController] Running in DRY-RUN mode (no real OS input will be injected).');
      return;
    }

    try {
      const nut = require('@nut-tree-fork/nut-js');
      this.nut = nut;
      nut.mouse.config.autoDelayMs = 0;
      nut.keyboard.config.autoDelayMs = 0;
      const width = await nut.screen.width();
      const height = await nut.screen.height();
      this.screenSize = { width, height };
      console.log(`[InputController] Native control active. Primary screen: ${width}x${height}`);
    } catch (err) {
      this.dryRun = true;
      console.warn('[InputController] @nut-tree-fork/nut-js not installed or unavailable:', err.message);
      console.warn('[InputController] Falling back to DRY-RUN mode. Run "npm install @nut-tree-fork/nut-js" inside desktop-agent for real OS control.');
    }
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    console.log(`[InputController] Remote control ${this.enabled ? 'ENABLED' : 'LOCKED'}.`);
  }

  clampCoord(xNorm, yNorm) {
    const x = Math.max(0, Math.min(1, Number(xNorm) || 0));
    const y = Math.max(0, Math.min(1, Number(yNorm) || 0));
    return {
      x: Math.round(x * (this.screenSize.width - 1)),
      y: Math.round(y * (this.screenSize.height - 1))
    };
  }

  mapKey(keyName) {
    if (!this.nut || !keyName) return null;
    const { Key } = this.nut;
    const special = {
      Enter: Key.Enter,
      Backspace: Key.Backspace,
      Tab: Key.Tab,
      Escape: Key.Escape,
      ArrowUp: Key.Up,
      ArrowDown: Key.Down,
      ArrowLeft: Key.Left,
      ArrowRight: Key.Right,
      Delete: Key.Delete,
      Home: Key.Home,
      End: Key.End,
      PageUp: Key.PageUp,
      PageDown: Key.PageDown,
      ' ': Key.Space,
      Space: Key.Space,
      Shift: Key.LeftShift,
      Control: Key.LeftControl,
      Alt: Key.LeftAlt,
      Meta: Key.LeftSuper
    };
    if (special[keyName] !== undefined) return special[keyName];
    if (keyName.length === 1) {
      const upper = keyName.toUpperCase();
      if (Key[upper] !== undefined) return Key[upper];
      if (/^[0-9]$/.test(keyName)) return Key[`Num${keyName}`] || null;
    }
    return null;
  }

  async handleEvent(event) {
    if (!this.enabled || !event || typeof event !== 'object') return;

    const now = Date.now();
    if (event.type === 'mousemove') {
      if (now - this.lastMoveAt < 12) return; // cap at ~80Hz
      this.lastMoveAt = now;
    }

    const { x, y } = this.clampCoord(event.x, event.y);

    if (this.dryRun) {
      if (event.type !== 'mousemove') {
        console.log(`[DRY-RUN INPUT] ${event.type}`, { x, y, button: event.button, key: event.key, deltaY: event.deltaY });
      }
      return;
    }

    const { mouse, keyboard, Point, Button } = this.nut;
    const buttonMap = {
      left: Button.LEFT,
      middle: Button.MIDDLE,
      right: Button.RIGHT
    };

    try {
      switch (event.type) {
        case 'mousemove':
          await mouse.setPosition(new Point(x, y));
          break;
        case 'mousedown': {
          await mouse.setPosition(new Point(x, y));
          const btn = buttonMap[BUTTON_MAP[event.button] || 'left'];
          await mouse.pressButton(btn);
          break;
        }
        case 'mouseup': {
          await mouse.setPosition(new Point(x, y));
          const btn = buttonMap[BUTTON_MAP[event.button] || 'left'];
          await mouse.releaseButton(btn);
          break;
        }
        case 'dblclick': {
          await mouse.setPosition(new Point(x, y));
          await mouse.doubleClick(Button.LEFT);
          break;
        }
        case 'wheel': {
          const amount = Math.min(Math.max(Math.round((Number(event.deltaY) || 0) / 40), -10), 10);
          if (amount > 0) await mouse.scrollDown(Math.abs(amount));
          else if (amount < 0) await mouse.scrollUp(Math.abs(amount));
          break;
        }
        case 'keydown': {
          if (typeof event.key === 'string' && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
            await keyboard.type(event.key);
          } else {
            const mapped = this.mapKey(event.key);
            if (mapped !== null) await keyboard.pressKey(mapped);
          }
          break;
        }
        case 'keyup': {
          const mapped = this.mapKey(event.key);
          if (mapped !== null) await keyboard.releaseKey(mapped);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      console.error('[InputController] Failed to dispatch event:', err.message);
    }
  }
}

module.exports = InputController;
