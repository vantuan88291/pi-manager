#!/usr/bin/env python3
"""Entrypoint cho cron: lấy danh sách đấu giá khớp tiêu chí -> gửi về Telegram.

Chạy 1 lần rồi thoát. Mặc định CHỈ gửi tin MỚI (chống trùng qua state/sent_ids.json).
Đặt cron 2 lần/ngày trên Pi:
    0 8,18 * * * /bin/bash -lc '/home/<user>/auction.sh'
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402
import pipeline  # noqa: E402
import notify  # noqa: E402
import state  # noqa: E402


def _now():
    return __import__("datetime").datetime.now().isoformat(timespec="seconds")


def main():
    if not config.BOT_TOKEN or not config.CHAT_ID:
        print("Lỗi: chưa cấu hình BOT_TOKEN / CHAT_ID trong config.py", file=sys.stderr)
        sys.exit(1)

    try:
        results = pipeline.build_auction_list()
    except Exception as e:
        print(f"Lỗi pipeline: {e}", file=sys.stderr)
        sys.exit(1)

    only_new = getattr(config, "CRON_ONLY_NEW", True)

    if not only_new:
        # Chế độ cũ: luôn gửi toàn bộ list khớp
        print(f"[{_now()}] Tìm thấy {len(results)} tài sản khớp tiêu chí (gửi toàn bộ).")
        try:
            sent = notify.send_list(results, source="cron")
        except Exception as e:
            print(f"Lỗi gửi Telegram: {e}", file=sys.stderr)
            sys.exit(1)
        print(f"✅ Đã gửi {sent} message." if sent else "⏸️  Không có kết quả — không gửi.")
        return

    # Chế độ chỉ gửi tin MỚI
    st = state.load()
    new_items = [r for r in results if str(r["id"]) not in st]
    print(f"[{_now()}] Khớp tiêu chí: {len(results)} | đã gửi trước đó: "
          f"{len(results) - len(new_items)} | MỚI: {len(new_items)}")

    # Gửi trước, cập nhật state sau (nếu gửi lỗi -> không lưu -> lần sau thử lại)
    try:
        sent = notify.send_list(new_items, source="cron")
    except Exception as e:
        print(f"Lỗi gửi Telegram: {e}", file=sys.stderr)
        sys.exit(1)

    # Cập nhật state: thêm id mới + dọn id quá hạn, chỉ ghi khi có thay đổi
    now_ms = int(time.time() * 1000)
    for r in new_items:
        st[str(r["id"])] = r.get("regEnd")
    before = len(st)
    st = state.prune(st, now_ms)
    changed = bool(new_items) or (len(st) != before)
    if changed:
        try:
            state.save(st)
        except Exception as e:
            print(f"Cảnh báo: không lưu được state: {e}", file=sys.stderr)

    if sent:
        print(f"✅ Đã gửi {sent} message ({len(new_items)} tin mới).")
    else:
        print("⏸️  Không có tin mới — không gửi.")


if __name__ == "__main__":
    main()
