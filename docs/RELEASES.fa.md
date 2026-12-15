# بسته‌ها و شیوهٔ انتشار

## ماتریس خروجی

| فایل | محتوا | دستگاه/کاربرد | وضعیت |
|---|---|---|---|
| `digitalwrt-dns-ui-<version>.tar.gz` | رابط ایستا | نصب آزمایشی روی OpenWrt دارای SmartDNS UI سازگار | ساخته و محلی آزموده شده |
| `digitalwrt-dns-ui-<version>.zip` | همان رابط ایستا | بازبینی در Windows/Linux و استخراج دستی | ساخته و محلی آزموده شده |
| `install-ui-openwrt.sh` | نصب/بازگشت رابط | OpenWrt دارای SmartDNS UI سازگار | روی fixture و از نظر سازگاری shell دستگاه بررسی شده |
| `SHA256SUMS` | digest آرشیوها | تأیید دانلود | ساخته شده |
| Source archive | منبع همین tag | توسعه‌دهنده | GitHub از tag می‌سازد |
| `digitalwrt-dns_*.ipk` | هسته و افزونه برای OpenWrt مبتنی بر opkg | X28 با `aarch64_generic` | **هنوز ساخته و تأیید نشده** |
| `digitalwrt-dns_*.apk` | بستهٔ OpenWrt مبتنی بر apk | هدف‌های سازگار جدید | **هنوز ساخته و تأیید نشده** |
| Firmware image | سیستم‌عامل کامل | دستگاه مشخص | **در این پروژه موجود نیست** |

OpenWrt ‎25.12 از `apk` استفاده می‌کند و دستورهای بستهٔ آن با `opkg` فرق دارند؛ X28 آزموده‌شده OpenWrt ‎23.05.5 و `opkg` دارد. بنابراین پسوند بسته، معماری و ABI باید از **خود firmware هدف** تعیین شوند. [اعلام رسمی OpenWrt دربارهٔ تغییر مدیر بسته](https://lists.openwrt.org/pipermail/openwrt-announce/2026-March/000081.html)

## ساخت آرشیوهای UI

بعد از `npm ci` و `npm run build` در `ui/`:

```sh
bash scripts/package-ui.sh
cd dist
sha256sum -c SHA256SUMS
```

برای ساخت بیرون از دیسک پروژه، `UI_OUT` و `DIST_DIR` را به مسیرهای مطلق بدهید. `VERSION` نام نسخهٔ پیش‌نمایش را تعیین می‌کند. اسکریپت فقط خروجی build موجود را بسته‌بندی می‌کند؛ `npm` یا سرویس DNS را در مودم اجرا نمی‌کند.

## دروازهٔ انتشار

1. commit منبع، نسخه و مجوزهای upstream ثبت شده باشند.
2. `npm run lint`، `npm run typecheck` و build ایستا موفق باشند.
3. checksum هر دو آرشیو و installer، محتوا و آزمون نصب/بازگشت روی fixture موفق باشند.
4. نصب روی دستگاه هدف با backup، HTTPS، API، LuCI و پرس‌وجوی DNS واقعی بررسی شود.
5. برای ادعای «سبک‌تر»، حجم نصب‌شده و RAM/CPU/latency با workload یکسان اندازه‌گیری شوند.

نسخهٔ پیش‌نمایش UI عمداً از انتشار پایدار و بستهٔ کامل هسته جدا نام‌گذاری می‌شود. هیچ فایل `.ipk` یا `.apk` نباید با تغییر نام آرشیو UI ساخته شود.

CI ساخت و آزمون آرشیوها را انجام می‌دهد. فایل‌های دانلودی پس از موفقیت آزمون‌ها به GitHub Release پیوست می‌شوند؛ CI به فضای Actions Artifact وابسته نیست.
