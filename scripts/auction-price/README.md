# Auction Price — Theo dõi đấu giá tài sản (Thái Nguyên)

Lấy thông báo đấu giá nhà/đất từ Cổng đấu giá tài sản quốc gia (`dgts.moj.gov.vn`),
lọc bằng Claude theo phường + giá trần, rồi gửi về Telegram.

> Spec chi tiết: [`IMPLEMENTATION.md`](./IMPLEMENTATION.md). Yêu cầu gốc: [`DOCS.md`](./DOCS.md).

## Cấu trúc

```
scripts/auction-price/
├── config.example.py    # template config (copy thành config.py)
├── config.py            # config thật (đã .gitignore — chứa token)
└── scripts/
    ├── api.py           # gọi API dgts.moj.gov.vn (list + detail) + dựng link chi tiết
    ├── claude_filter.py # lọc + rút gọn tên bằng `claude -p ... --model sonnet`
    ├── pipeline.py      # pipeline lõi: list -> dedup -> lọc Claude -> detail -> lọc giá
    ├── notify.py        # format HTML + gửi Telegram
    ├── cron_job.py      # entrypoint cron (gửi toàn bộ list khớp)
    └── bot.py           # Telegram bot, trả lời /info
```

## Yêu cầu

- Python 3 (chỉ dùng thư viện chuẩn — không cần `pip install`).
- **Claude Code CLI** (`claude`) có trong PATH — dùng cho bước lọc.
- Mạng truy cập được `dgts.moj.gov.vn` và `api.telegram.org`.

## Cài đặt

```bash
cd scripts/auction-price
cp config.example.py config.py
# Sửa config.py: BOT_TOKEN, CHAT_ID, WARDS, PRICE_CEILING...
```

## Chạy

```bash
# Test lấy list + link chi tiết
python3 scripts/api.py

# Test chi tiết 1 tin
python3 scripts/api.py 593642

# Chạy full pipeline (in ra JSON, chưa gửi Telegram)
python3 scripts/pipeline.py

# Cron: lấy + gửi toàn bộ list khớp về Telegram, chạy 1 lần
python3 scripts/cron_job.py

# Bot Telegram (long-poll), lắng nghe /info
python3 scripts/bot.py
```

## Cron trên Raspberry Pi (2 lần/ngày, 8h & 18h)

```cron
0 8,18 * * * cd /path/to/pi-manager/scripts/auction-price && /usr/bin/python3 scripts/cron_job.py >> /var/log/auction-price.log 2>&1
```

> Đảm bảo `claude` có trong PATH của môi trường cron (dùng đường dẫn tuyệt đối tới `python3`
> và có thể cần `export PATH` trong crontab nếu `claude` không được tìm thấy).

## Cấu hình chính (`config.py`)

| Key | Ý nghĩa |
|---|---|
| `BOT_TOKEN`, `CHAT_ID` | Telegram bot + nơi nhận thông báo (cron) |
| `PRICE_CEILING` | Giá trần (VND) — lọc `propertyStartPrice <= trần` |
| `WARDS` | Danh sách phường quan tâm (Thái Nguyên) |
| `ASSET_NAME`, `PROVINCE_ID`, `PAGES` | Tham số tìm kiếm nguồn |
| `INCLUDE_ZERO_PRICE` | Giá=0 (nhiều mảnh): vẫn gửi kèm cảnh báo "xem thủ công" |
| `NOTIFY_WHEN_EMPTY` | Cron có gửi tin khi không có kết quả không |
| `CLAUDE_MODEL`, `CLAUDE_TIMEOUT` | Model & timeout cho bước lọc Claude |

## Hành vi (đã chốt)

- Quét **1 page = 15 tin mới nhất** mỗi lần.
- Cron **luôn gửi toàn bộ** danh sách khớp (không lưu state chống trùng).
- Tài sản **giá = 0** (nhiều mảnh) vẫn gửi, đánh dấu `⚠️ cần xem chi tiết thủ công`.
