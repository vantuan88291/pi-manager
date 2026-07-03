"""Config mẫu cho auction-price.

Copy file này thành `config.py` rồi điền thông tin thật:
    cp config.example.py config.py

`config.py` chứa token nên đã được .gitignore — KHÔNG commit.
"""

# ── Telegram ─────────────────────────────────────────────
BOT_TOKEN = "123456:ABC..."      # token bot Telegram
CHAT_ID   = "-1001234567890"     # chat/nhóm nhận thông báo (dùng cho cron)

# ── Tiêu chí lọc ─────────────────────────────────────────
PRICE_CEILING = 1_000_000_000    # giá trần (VND), vd 1 tỷ
WARDS = [                        # danh sách phường quan tâm (Thái Nguyên)
    "Phan Đình Phùng",
    "Linh Sơn",
    "Phổ Yên",
    # thêm phường khác...
]

# ── Nguồn dữ liệu ────────────────────────────────────────
ASSET_NAME  = "thái nguyên"      # từ khoá tìm
PROVINCE_ID = "102377"           # ID tỉnh Thái Nguyên
PAGES = 1                        # số trang quét mỗi lần (15 tin/trang)
# Link chi tiết = slug hoá propertyName + "-{id}.html" (xem api.build_detail_url)
DETAIL_BASE_URL = "https://dgts.moj.gov.vn/thong-bao-cong-khai-viec-dau-gia"

# ── Hành vi ──────────────────────────────────────────────
INCLUDE_ZERO_PRICE = True        # tài sản nhiều mảnh (giá=0) vẫn gửi kèm cảnh báo
NOTIFY_WHEN_EMPTY  = False       # cron: có gửi tin khi không có kết quả không (mặc định im lặng)
CRON_ONLY_NEW      = True        # cron: chỉ gửi tin MỚI (chưa gửi lần nào), tránh spam trùng
                                 #   False = luôn gửi full list mỗi lần. (Bot /info luôn full, không bị ảnh hưởng)

# ── Claude ───────────────────────────────────────────────
CLAUDE_MODEL = "sonnet"
CLAUDE_TIMEOUT = 120             # giây
