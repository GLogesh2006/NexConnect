"""
NexConnect Local Desktop Control Agent (Python)
Listens on ws://127.0.0.1:9876 for the Host browser session and executes
real OS mouse & keyboard events only when the Host has Unlocked control.

Install requirements:
  pip install pyautogui websockets

Run:
  python desktop-agent/local-agent.py --session <CODE>
"""

import argparse
import asyncio
import json

import pyautogui
import websockets

pyautogui.FAILSAFE = False
pyautogui.PAUSE = 0

SCREEN_W, SCREEN_H = pyautogui.size()


def handle_input(event: dict):
    t = event.get("type")
    x = max(0.0, min(1.0, float(event.get("x", 0))))
    y = max(0.0, min(1.0, float(event.get("y", 0))))
    px = int(x * (SCREEN_W - 1))
    py = int(y * (SCREEN_H - 1))
    btn_map = {0: "left", 1: "middle", 2: "right", "left": "left", "right": "right"}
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
        delta = int(-float(event.get("deltaY", 0)))
        if delta != 0:
            pyautogui.scroll(delta)
    elif t == "keydown":
        key = event.get("key", "")
        key_map = {
            "Enter": "enter",
            "Backspace": "backspace",
            "Tab": "tab",
            "Escape": "esc",
            "ArrowUp": "up",
            "ArrowDown": "down",
            "ArrowLeft": "left",
            "ArrowRight": "right",
            "Delete": "delete",
            " ": "space",
        }
        if len(key) == 1:
            pyautogui.write(key)
        elif key in key_map:
            pyautogui.press(key_map[key])


async def client_handler(ws):
    print("[NexConnect Agent] Browser session attached on ws://127.0.0.1:9876")
    try:
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("type") == "hello":
                print(f"[NexConnect Agent] Paired with session {msg.get('sessionCode')}")
            elif msg.get("type") == "input" and isinstance(msg.get("event"), dict):
                handle_input(msg["event"])
    except websockets.ConnectionClosed:
        print("[NexConnect Agent] Browser session detached.")


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--session", default="", help="Active NexConnect Session Code")
    args = parser.parse_args()
    print(f"NexConnect Local Desktop Agent ready ({SCREEN_W}x{SCREEN_H}) for session {args.session or 'ANY'}")
    async with websockets.serve(client_handler, "127.0.0.1", 9876):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
