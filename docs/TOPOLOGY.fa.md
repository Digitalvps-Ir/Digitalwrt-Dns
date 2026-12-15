# توپولوژی و مسیر ترافیک

## X28 DU آزموده‌شده

نمونهٔ فیزیکی مورد بررسی، X28 DU با OpenWrt ‎23.05.5، معماری `aarch64_generic` و مدیر بستهٔ `opkg` است. این مشخصات برای **همین مودم** اندازه‌گیری شده‌اند و نصب روی دستگاه دیگر به بررسی جداگانه نیاز دارد.

```mermaid
flowchart TB
    SIM[سیم‌کارت و شبکهٔ موبایل] --> WAN[رابط WAN مودم X28]
    Phone[گوشی و لپ‌تاپ روی Wi-Fi یا LAN] --> LAN[شبکهٔ محلی X28]
    LAN --> Dnsmasq[dnsmasq و DHCP]
    Dnsmasq -->|ارجاع DNS طبق تنظیمات دستگاه| Resolver[SmartDNS / DigitalWRT DNS Resolver]
    Resolver -->|cache hit| LAN
    Resolver -->|cache miss| WAN
    WAN --> Upstream[DNS بالادستی: UDP، TCP، DoT یا DoH طبق پیکربندی]
    Admin[مرورگر مدیر] -->|HTTPS مدیریت| UI[رابط ایستای DigitalWRT DNS]
    UI -->|API همان مبدأ| Plugin[افزونهٔ Rust داخل SmartDNS]
    Plugin --> Resolver
```

نمودار مسیر منطقی را نشان می‌دهد. پورت DNS، روش ارجاع dnsmasq و سرورهای بالادستی از تنظیمات واقعی هر دستگاه خوانده می‌شوند و در این سند به‌عنوان مقدار ثابت معرفی نمی‌شوند. نصب بستهٔ **UI-only** این مسیر DNS را تغییر نمی‌دهد.

## جریان‌های شبکه و امنیت

| مبدأ | مقصد | کاربری | وضعیت بستهٔ UI |
|---|---|---|---|
| کلاینت LAN | resolver مودم | پاسخ DNS | بدون تغییر |
| resolver | بالادست از راه WAN | تکمیل cache miss | بدون تغییر |
| مدیر | HTTPS رابط مودم | مدیریت | فایل‌های UI جایگزین می‌شوند |
| رابط | `/api/*` روی همان origin | آمار و تنظیمات | به API موجود وابسته است |
| LuCI | SSO helper اختصاصی X28 | ورود یکپارچهٔ موجود | installer فایل helper را، اگر موجود باشد، حفظ می‌کند |

## توپولوژی توسعه

```mermaid
flowchart LR
    Git[مخزن Git] --> WSL[Ubuntu-Dev: build و آزمون]
    WSL --> Archive[UI tar.gz و zip + SHA256SUMS]
    Archive --> Router[X28: نصب آزمایشی UI]
    WSL --> Later[آینده: toolchain سازگار OpenWrt برای بستهٔ هسته]
```

نسخهٔ پشتیبان وب‌روت قبل از نصب روی مودم ساخته می‌شود؛ برای بازیابی پس از خرابی کامل دستگاه باید یک نسخهٔ خارج از مودم نیز نگهداری شود. بستهٔ UI و پشتیبان آن firmware یا پشتیبان NAND نیستند.
