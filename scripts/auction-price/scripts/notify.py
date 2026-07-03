#!/usr/bin/env python3
"""Format danh sách đấu giá thành message HTML và gửi Telegram."""
import html
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402

TG_LIMIT = 4096  # giới hạn ký tự 1 message Telegram
VN_TZ = timezone(timedelta(hours=7))

# Nhãn phân biệt nguồn gửi
SOURCE_LABELS = {
    "cron": "⏰ Tự động (định kỳ)",
    "bot": "💬 Theo yêu cầu /info",
}


def _fmt_date(epoch_ms):
    if not epoch_ms:
        return "—"
    try:
        return datetime.fromtimestamp(epoch_ms / 1000, VN_TZ).strftime("%d/%m/%Y")
    except (ValueError, TypeError, OSError):
        return "—"


def _now_str():
    return datetime.now(VN_TZ).strftime("%d/%m/%Y %H:%M")


def _esc(s):
    return html.escape(str(s))


def format_item(item):
    """Trả về 1 block HTML cho 1 tài sản."""
    lines = [
        f"🔹 <b>{_esc(item['shortName'])}</b>",
        f"📍 Vị trí: {_esc(item['place'])}",
    ]
    if item.get("manualReview"):
        lines.append("⚠️ <b>Nhiều tài sản — cần xem chi tiết thủ công</b>")
    else:
        lines.append(f"💰 Giá khởi điểm: <b>{_esc(item['startPriceStr'])}</b>")
        lines.append(f"🔖 Đặt trước: {_esc(item['depositStr'])}")
    lines.append(f"🏢 Tổ chức ĐG: {_esc(item.get('orgName', '—'))}")
    lines.append(f"📆 Bắt đầu ĐK: {_fmt_date(item.get('regStart'))}")
    lines.append(f"⏰ Hết hạn ĐK: {_fmt_date(item.get('regEnd'))}")
    lines.append(f"🔗 <a href=\"{_esc(item['detailUrl'])}\">Xem chi tiết</a>")
    return "\n".join(lines)


def build_messages(items, source=None):
    """Ghép các block thành 1 hoặc nhiều message (không vượt 4096 ký tự)."""
    ceiling = f"{config.PRICE_CEILING:,}"
    src_line = f"{SOURCE_LABELS[source]}\n" if source in SOURCE_LABELS else ""
    header = (
        f"🏠 <b>Đấu giá tài sản — Thái Nguyên</b>\n"
        f"{src_line}"
        f"📅 <i>Cập nhật: {_now_str()}</i>\n"
        f"Tìm thấy <b>{len(items)}</b> tài sản khớp tiêu chí (giá ≤ {ceiling})\n"
    )
    blocks = [format_item(it) for it in items]

    messages = []
    current = header
    for block in blocks:
        candidate = current + "\n" + block + "\n"
        if len(candidate) > TG_LIMIT:
            messages.append(current.rstrip())
            current = block + "\n"
        else:
            current = candidate
    if current.strip():
        messages.append(current.rstrip())
    return messages


def send_telegram(text, chat_id=None, bot_token=None):
    chat_id = chat_id or config.CHAT_ID
    bot_token = bot_token or config.BOT_TOKEN
    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = json.dumps({
        "chat_id": chat_id,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read())


def send_list(items, chat_id=None, bot_token=None, notify_when_empty=None, source=None):
    """Gửi toàn bộ danh sách. Trả số message đã gửi."""
    if notify_when_empty is None:
        notify_when_empty = getattr(config, "NOTIFY_WHEN_EMPTY", False)

    if not items:
        if notify_when_empty:
            src_line = f"{SOURCE_LABELS[source]}\n" if source in SOURCE_LABELS else ""
            send_telegram(f"🏠 <b>Đấu giá tài sản — Thái Nguyên</b>\n{src_line}"
                          "Hiện chưa có tài sản nào khớp tiêu chí.",
                          chat_id, bot_token)
            return 1
        return 0

    messages = build_messages(items, source=source)
    for msg in messages:
        send_telegram(msg, chat_id, bot_token)
    return len(messages)


if __name__ == "__main__":
    # Test format với dữ liệu giả (không gửi)
    demo = [
        {"shortName": "Đấu giá nhà đất tại phường Linh Sơn, Thái Nguyên",
         "place": "phường Linh Sơn, tỉnh Thái Nguyên", "startPriceStr": "950,000,000 VNĐ",
         "depositStr": "190,000,000 VNĐ", "manualReview": False,
         "orgName": "Công ty đấu giá hợp danh Hùng Dũng",
         "detailUrl": "https://dgts.moj.gov.vn/...-592241.html",
         "regStart": 1782262800000, "regEnd": 1783675800000},
        {"shortName": "Đấu giá mảnh đất tại phường Quyết Thắng, Thái Nguyên",
         "place": "phường Quyết Thắng", "manualReview": True,
         "orgName": "Trung tâm dịch vụ đấu giá tài sản",
         "detailUrl": "https://dgts.moj.gov.vn/...-594653.html",
         "regStart": 1782693000000, "regEnd": 1784109600000},
    ]
    for m in build_messages(demo):
        print(m)
        print("-" * 40)
