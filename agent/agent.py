"""
NexConnect Windows Desktop Control Agent (ws://localhost:9001)
Listens for authorized remote-control events forwarded by the Host browser
and executes real OS mouse & keyboard actions via pyautogui.
"""

import asyncio
import json
import pyautogui
import websockets

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0

SCREEN_W, SCREEN_H = pyautogui.size()

KEY_MAP = {
    "Enter": "enter",
    "Backspace": "backspace",
    "Tab": "tab",
    "Escape": "esc",
    "ArrowUp": "up",
    "ArrowDown": "down",
    "ArrowLeft": "left",
    "ArrowRight": "right",
    "Delete": "delete",
    "Home": "home",
    "End": "end",
    "PageUp": "pageup",
    "PageDown": "pagedown",
    " ": "space",
    "Shift": "shift",
    "Control": "ctrl",
    "Alt": "alt",
    "Meta": "win",
}


def execute_input(event: dict):
    t = event.get("type")
    x = max(0.0, min(1.0, float(event.get("x", 0))))
    y = max(0.0, min(1.0, float(event.get("y", 0))))
    px = int(x * (SCREEN_W - 1))
    py = int(y * (SCREEN_H - 1))
    btn_map = {0: "left", 1: "middle", 2: "right", "left": "left", "middle": "middle", "right": "right"}
    btn = btn_map.get(event.get("button"), "left")

    if t == "mousemove":
        pyautogui.moveTo(px, py)
    elif t == "mousedown":
        pyautogui.mouseDown(x=px, y=py, button=btn)
    elif t == "mouseup":
        pyautogui.mouseUp(x=px, y=py, button=btn)
    elif t == "dblclick":
        pyautogui.doubleClick(x=px, y=py)
    elif t == "wheel":
        delta_y = int(-float(event.get("deltaY", 0)))
        delta_x = int(float(event.get("deltaX", 0)))
        if delta_y != 0:
            pyautogui.scroll(delta_y)
        if delta_x != 0 and hasattr(pyautogui, "hscroll"):
            pyautogui.hscroll(delta_x)
    elif t == "keydown":
        key = event.get("key", "")
        mods = []
        if event.get("ctrlKey"):
            mods.append("ctrl")
        if event.get("altKey"):
            mods.append("alt")
        if event.get("shiftKey") and len(key) > 1:
            mods.append("shift")

        if mods and key not in ("Control", "Alt", "Shift", "Meta"):
            target = KEY_MAP.get(key, key.lower() if len(key) == 1 else "")
            if target:
                pyautogui.hotkey(*mods, target)
            return

        if len(key) == 1 and not event.get("ctrlKey") and not event.get("altKey") and not event.get("metaKey"):
            pyautogui.write(key)
        elif key in KEY_MAP:
            pyautogui.keyDown(KEY_MAP[key])
    elif t == "keyup":
        key = event.get("key", "")
        if key in KEY_MAP:
            pyautogui.keyUp(KEY_MAP[key])


async def handle_client(ws):
    print("[NexConnect Agent] Host browser attached on ws://localhost:9001")
    try:
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("type") == "hello":
                print(f"[NexConnect Agent] Paired with session {msg.get('sessionCode')}")
                await ws.send(json.dumps({"type": "attached", "screen": {"width": SCREEN_W, "height": SCREEN_H}}))
            elif msg.get("type") == "input" and isinstance(msg.get("event"), dict):
                execute_input(msg["event"])
    except websockets.ConnectionClosed:
        print("[NexConnect Agent] Host browser detached.")


async def main():
    print("====================================================")
    print("  NexConnect Windows Desktop Control Agent (9001)   ")
    print("====================================================")
    print(f"Screen resolution: {SCREEN_W}x{SCREEN_H}")
    print("Listening on ws://localhost:9001 ...")
    async with websockets.serve(handle_client, "127.0.0.1", 9001):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
