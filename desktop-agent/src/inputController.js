const { spawn } = require('child_process');

/**
 * InputController
 * Dispatches real OS mouse & keyboard input on the Host computer:
 *  1. Uses @nut-tree-fork/nut-js when installed.
 *  2. On Windows, falls back to a persistent PowerShell user32.dll bridge
 *     (SetCursorPos, mouse_event, keybd_event) so remote control works
 *     out of the box without C++ build tools.
 *  3. Tracks held mouse buttons & modifier keys and releases all on lock/disconnect.
 */

const BUTTON_MAP = {
  0: 'left',
  1: 'middle',
  2: 'right',
  left: 'left',
  middle: 'middle',
  right: 'right'
};

// Windows Virtual-Key codes for common keys & modifiers
const WIN_VK = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0D,
  Shift: 0x10,
  Control: 0x11,
  Alt: 0x12,
  Escape: 0x1B,
  ' ': 0x20,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  Delete: 0x2E,
  Meta: 0x5B
};

function toWinVk(keyName) {
  if (!keyName || typeof keyName !== 'string') return null;
  if (WIN_VK[keyName] !== undefined) return WIN_VK[keyName];
  if (keyName.length === 1) {
    const code = keyName.toUpperCase().charCodeAt(0);
    if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5A)) {
      return code;
    }
  }
  return null;
}

class InputController {
  constructor({ dryRun = false } = {}) {
    this.dryRun = dryRun;
    this.nut = null;
    this.winPs = null;
    this.screenSize = { width: 1920, height: 1080 };
    this.lastMoveAt = 0;
    this.enabled = false;
    this.heldKeys = new Set();
    this.heldButtons = new Set();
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
      console.log(`[InputController] Native nut-js active. Screen: ${width}x${height}`);
      return;
    } catch {
      // Fall through to native Windows user32.dll bridge
    }

    if (process.platform === 'win32') {
      try {
        await this.initWindowsBridge();
        console.log(`[InputController] Native Windows user32.dll bridge active. Screen: ${this.screenSize.width}x${this.screenSize.height}`);
        return;
      } catch (err) {
        console.warn('[InputController] Windows bridge unavailable:', err.message);
      }
    }

    this.dryRun = true;
    console.warn('[InputController] Falling back to DRY-RUN mode.');
  }

  initWindowsBridge() {
    return new Promise((resolve, reject) => {
      const psScript = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class NexWinInput {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
}
"@
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
Write-Output ("SCREEN:" + $bounds.Width + "x" + $bounds.Height)
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $parts = $line -split "\\|"
  $cmd = $parts[0]
  try {
    switch ($cmd) {
      "MOVE" { [NexWinInput]::SetCursorPos([int]$parts[1], [int]$parts[2]) | Out-Null }
      "MDOWN" {
        [NexWinInput]::SetCursorPos([int]$parts[1], [int]$parts[2]) | Out-Null
        $f = if ($parts[3] -eq "right") { 0x0008 } elseif ($parts[3] -eq "middle") { 0x0020 } else { 0x0002 }
        [NexWinInput]::mouse_event($f, 0, 0, 0, [UIntPtr]::Zero)
      }
      "MUP" {
        [NexWinInput]::SetCursorPos([int]$parts[1], [int]$parts[2]) | Out-Null
        $f = if ($parts[3] -eq "right") { 0x0010 } elseif ($parts[3] -eq "middle") { 0x0040 } else { 0x0004 }
        [NexWinInput]::mouse_event($f, 0, 0, 0, [UIntPtr]::Zero)
      }
      "WHEEL" {
        [NexWinInput]::mouse_event(0x0800, 0, 0, [int]$parts[1], [UIntPtr]::Zero)
      }
      "KDOWN" {
        [NexWinInput]::keybd_event([byte][int]$parts[1], 0, 0, [UIntPtr]::Zero)
      }
      "KUP" {
        [NexWinInput]::keybd_event([byte][int]$parts[1], 0, 2, [UIntPtr]::Zero)
      }
      "TYPE" {
        $text = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($parts[1]))
        [System.Windows.Forms.SendKeys]::SendWait($text)
      }
    }
  } catch {}
}
`;
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let resolved = false;
      child.stdout.on('data', (chunk) => {
        const txt = chunk.toString();
        const m = txt.match(/SCREEN:(\d+)x(\d+)/);
        if (m) {
          this.screenSize = { width: Number(m[1]), height: Number(m[2]) };
          this.winPs = child;
          if (!resolved) {
            resolved = true;
            resolve();
          }
        }
      });

      child.on('error', (err) => {
        if (!resolved) {
          resolved = true;
          reject(err);
        }
      });

      child.on('exit', () => {
        this.winPs = null;
      });

      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          reject(new Error('Timed out initializing Windows input bridge'));
        }
      }, 6000);
    });
  }

  sendWinCmd(cmd) {
    if (this.winPs && this.winPs.stdin.writable) {
      this.winPs.stdin.write(`${cmd}\n`);
    }
  }

  setEnabled(flag) {
    const next = Boolean(flag);
    if (!next && this.enabled) {
      this.releaseAll();
    }
    this.enabled = next;
    console.log(`[InputController] Remote control ${this.enabled ? 'ENABLED' : 'LOCKED'}.`);
  }

  async releaseAll() {
    // Prevent stuck mouse buttons or modifier keys on disconnect/lock
    for (const btn of Array.from(this.heldButtons)) {
      if (this.winPs) this.sendWinCmd(`MUP|0|0|${btn}`);
      this.heldButtons.delete(btn);
    }
    for (const key of Array.from(this.heldKeys)) {
      const vk = toWinVk(key);
      if (vk !== null && this.winPs) this.sendWinCmd(`KUP|${vk}`);
      this.heldKeys.delete(key);
    }
  }

  clampCoord(xNorm, yNorm) {
    const x = Math.max(0, Math.min(1, Number(xNorm) || 0));
    const y = Math.max(0, Math.min(1, Number(yNorm) || 0));
    return {
      x: Math.round(x * (this.screenSize.width - 1)),
      y: Math.round(y * (this.screenSize.height - 1))
    };
  }

  escapeSendKeys(ch) {
    if ('+^%~(){}[]'.includes(ch)) return `{${ch}}`;
    return ch;
  }

  async handleEvent(event) {
    if (!this.enabled || !event || typeof event !== 'object') return;

    const now = Date.now();
    if (event.type === 'mousemove') {
      if (now - this.lastMoveAt < 12) return;
      this.lastMoveAt = now;
    }

    const { x, y } = this.clampCoord(event.x, event.y);
    const btnName = BUTTON_MAP[event.button] || 'left';

    if (this.dryRun) {
      if (event.type !== 'mousemove') {
        console.log(`[DRY-RUN INPUT] ${event.type}`, { x, y, button: btnName, key: event.key });
      }
      return;
    }

    if (this.winPs) {
      switch (event.type) {
        case 'mousemove':
          this.sendWinCmd(`MOVE|${x}|${y}`);
          break;
        case 'mousedown':
          this.heldButtons.add(btnName);
          this.sendWinCmd(`MDOWN|${x}|${y}|${btnName}`);
          break;
        case 'mouseup':
          this.heldButtons.delete(btnName);
          this.sendWinCmd(`MUP|${x}|${y}|${btnName}`);
          break;
        case 'dblclick':
          this.sendWinCmd(`MDOWN|${x}|${y}|left`);
          this.sendWinCmd(`MUP|${x}|${y}|left`);
          this.sendWinCmd(`MDOWN|${x}|${y}|left`);
          this.sendWinCmd(`MUP|${x}|${y}|left`);
          break;
        case 'wheel': {
          const delta = Math.max(-360, Math.min(360, Math.round(-(Number(event.deltaY) || 0))));
          if (delta !== 0) this.sendWinCmd(`WHEEL|${delta}`);
          break;
        }
        case 'keydown': {
          if (typeof event.key === 'string' && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
            const b64 = Buffer.from(this.escapeSendKeys(event.key), 'utf8').toString('base64');
            this.sendWinCmd(`TYPE|${b64}`);
          } else {
            const vk = toWinVk(event.key);
            if (vk !== null) {
              this.heldKeys.add(event.key);
              this.sendWinCmd(`KDOWN|${vk}`);
            }
          }
          break;
        }
        case 'keyup': {
          const vk = toWinVk(event.key);
          if (vk !== null) {
            this.heldKeys.delete(event.key);
            this.sendWinCmd(`KUP|${vk}`);
          }
          break;
        }
      }
      return;
    }

    // Fallback to nut-js if active
    const { mouse, keyboard, Point, Button } = this.nut;
    const buttonMap = { left: Button.LEFT, middle: Button.MIDDLE, right: Button.RIGHT };
    try {
      if (event.type === 'mousemove') await mouse.setPosition(new Point(x, y));
      else if (event.type === 'mousedown') { await mouse.setPosition(new Point(x, y)); await mouse.pressButton(buttonMap[btnName]); }
      else if (event.type === 'mouseup') { await mouse.setPosition(new Point(x, y)); await mouse.releaseButton(buttonMap[btnName]); }
      else if (event.type === 'dblclick') { await mouse.setPosition(new Point(x, y)); await mouse.doubleClick(Button.LEFT); }
      else if (event.type === 'wheel') {
        const amt = Math.min(Math.max(Math.round((Number(event.deltaY) || 0) / 40), -10), 10);
        if (amt > 0) await mouse.scrollDown(Math.abs(amt));
        else if (amt < 0) await mouse.scrollUp(Math.abs(amt));
      } else if (event.type === 'keydown' && typeof event.key === 'string' && event.key.length === 1) {
        await keyboard.type(event.key);
      }
    } catch (err) {
      console.error('[InputController] Failed to dispatch event:', err.message);
    }
  }

  destroy() {
    this.releaseAll();
    if (this.winPs) {
      try { this.winPs.stdin.end(); } catch { /* ignore */ }
      this.winPs = null;
    }
  }
}

module.exports = InputController;
