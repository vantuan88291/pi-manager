#!/usr/bin/env python3
"""Entrypoint cho cron: lấy danh sách đấu giá khớp tiêu chí -> gửi TOÀN BỘ về Telegram.

Chạy 1 lần rồi thoát. Đặt cron 2 lần/ngày trên Pi:
    0 8,18 * * * cd /path/to/pi-manager/scripts/auction-price && \
        /usr/bin/python3 scripts/cron_job.py >> /var/log/auction-price.log 2>&1
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import config  # noqa: E402
import pipeline  # noqa: E402
import notify  # noqa: E402


def main():
    if not config.BOT_TOKEN or not config.CHAT_ID:
        print("Lỗi: chưa cấu hình BOT_TOKEN / CHAT_ID trong config.py", file=sys.stderr)
        sys.exit(1)

    try:
        results = pipeline.build_auction_list()
    except Exception as e:
        print(f"Lỗi pipeline: {e}", file=sys.stderr)
        sys.exit(1)

    print(f"[{__import__('datetime').datetime.now().isoformat(timespec='seconds')}] "
          f"Tìm thấy {len(results)} tài sản khớp tiêu chí.")

    try:
        sent = notify.send_list(results)
    except Exception as e:
        print(f"Lỗi gửi Telegram: {e}", file=sys.stderr)
        sys.exit(1)

    if sent:
        print(f"✅ Đã gửi {sent} message Telegram.")
    else:
        print("⏸️  Không có kết quả — không gửi (NOTIFY_WHEN_EMPTY=False).")


if __name__ == "__main__":
    main()
