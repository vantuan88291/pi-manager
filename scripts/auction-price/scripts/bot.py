#!/usr/bin/env python3
"""Telegram bot long-polling: trả lời /info bằng danh sách đấu giá khớp tiêu chí."""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402
import pipeline  # noqa: E402
import notify  # noqa: E402

HELP_TEXT = (
    "🤖 <b>Bot đấu giá tài sản — Thái Nguyên</b>\n\n"
    "/info — Danh sách tài sản đấu giá (nhà/đất) khớp tiêu chí hiện tại\n"
    "/help — Trợ giúp"
)


def _api(method, params=None, timeout=35):
    url = f"https://api.telegram.org/bot{config.BOT_TOKEN}/{method}"
    if params is not None:
        data = json.dumps(params).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    else:
        req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def get_updates(offset=None, timeout=30):
    params = {"timeout": timeout, "allowed_updates": ["message"]}
    if offset is not None:
        params["offset"] = offset
    url = (f"https://api.telegram.org/bot{config.BOT_TOKEN}/getUpdates?"
           + urllib.parse.urlencode(params))
    with urllib.request.urlopen(urllib.request.Request(url), timeout=timeout + 5) as r:
        return json.loads(r.read())


def handle_info(chat_id):
    notify.send_telegram("⏳ Đang lấy danh sách đấu giá, chờ chút...", chat_id=chat_id)
    try:
        results = pipeline.build_auction_list()
    except Exception as e:
        notify.send_telegram(f"❌ Lỗi khi lấy dữ liệu đấu giá: {e}", chat_id=chat_id)
        return
    # bot luôn trả lời, kể cả khi rỗng
    notify.send_list(results, chat_id=chat_id, notify_when_empty=True, source="bot")


def handle_help(chat_id):
    notify.send_telegram(HELP_TEXT, chat_id=chat_id)


COMMANDS = {
    "/info": handle_info,
    "/start": handle_help,
    "/help": handle_help,
}


def main():
    if not config.BOT_TOKEN:
        print("Lỗi: chưa cấu hình BOT_TOKEN trong config.py", file=sys.stderr)
        sys.exit(1)

    print("🤖 Bot đấu giá đang chạy... (Ctrl+C để dừng)")
    offset = None
    while True:
        try:
            resp = get_updates(offset=offset)
            for update in resp.get("result", []):
                offset = update["update_id"] + 1
                msg = update.get("message", {})
                text = (msg.get("text") or "").strip()
                chat_id = msg.get("chat", {}).get("id")
                if not chat_id or not text:
                    continue
                cmd = text.split("@")[0].split()[0].lower()
                handler = COMMANDS.get(cmd)
                if handler:
                    print(f"[{chat_id}] {text}")
                    try:
                        handler(chat_id)
                    except Exception as e:
                        print(f"Lỗi xử lý {cmd}: {e}", file=sys.stderr)
        except KeyboardInterrupt:
            print("\nBot đã dừng.")
            break
        except Exception as e:
            print(f"Lỗi polling: {e}", file=sys.stderr)
            time.sleep(5)


if __name__ == "__main__":
    main()
