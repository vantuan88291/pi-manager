#!/bin/bash
# Wrapper để cron chạy cron_job.py (lấy tin đấu giá -> gửi Telegram).
# Cron gọi file này, không gọi python trực tiếp -> gọn crontab + set PATH đúng chỗ.

AUCTION_DIR="/home/vantuan88291/.openclaw/workspace/code/reactnative/pi-manager/scripts/auction-price"

# Cron ở đây chạy dưới quyền ROOT (sudo crontab) -> phải ép HOME + PATH về của user
# vantuan88291, nếu không `claude` sẽ không tìm thấy lệnh & không thấy credentials đã login.
export HOME="/home/vantuan88291"
export PATH="/home/vantuan88291/.local/bin:/usr/local/bin:/usr/bin:/bin"

cd "$AUCTION_DIR" || exit 1

# Mốc thời gian mỗi lần chạy -> dùng để xác nhận cron có gọi script hay không
echo "===== $(date '+%Y-%m-%d %H:%M:%S') RUN (user=$(whoami)) =====" >> "$AUCTION_DIR/cron.log"
python3 scripts/cron_job.py >> "$AUCTION_DIR/cron.log" 2>&1
