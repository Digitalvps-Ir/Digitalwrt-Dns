# بسته‌ها و شیوهٔ انتشار

## ماتریس خروجی

| فایل | محتوا | دستگاه/کاربرد | وضعیت |
|---|---|---|---|
| `digitalwrt-dns-ui-<version>.tar.gz` | رابط ایستا | نصب روی OpenWrt دارای API و وب‌روت سازگار | نسخهٔ 1.0.0 روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-ui-<version>.zip` | همان رابط ایستا | بازبینی در Windows/Linux و استخراج دستی | ساخته و محلی آزموده شده |
| `install-ui-openwrt.sh` | نصب/بازگشت رابط | OpenWrt دارای API و وب‌روت سازگار | نصب زنده و بازگشت روی fixture آزموده شد |
| `digitalwrt-dns-luci.js` | نمای LuCI | جایگزینی پس از پشتیبان‌گیری در مسیر نمای فعلی | روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-luci-sso.html` | ورود یکپارچهٔ LuCI | جایگزینی پس از پشتیبان‌گیری در وب‌روت | روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-luci-menu.json` | عنوان منوی LuCI | فقط پس از تطبیق مسیرها و ACL با فایل دستگاه | روی X28 DU نصب و بررسی شد |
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

برای ساخت بیرون از دیسک پروژه، `UI_OUT` و `DIST_DIR` را به مسیرهای مطلق بدهید. `VERSION` نام نسخه را تعیین می‌کند. اسکریپت فقط خروجی build موجود را بسته‌بندی می‌کند؛ `npm` یا سرویس DNS را در مودم اجرا نمی‌کند.

## دروازهٔ انتشار

1. commit منبع، نسخه و مجوزهای upstream ثبت شده باشند.
2. `npm run lint`، `npm run typecheck` و build ایستا موفق باشند.
3. checksum هر دو آرشیو و installer، محتوا و آزمون نصب/بازگشت روی fixture موفق باشند.
4. نصب روی دستگاه هدف با backup، HTTPS، API، LuCI و پرس‌وجوی DNS واقعی بررسی شود.
5. برای ادعای «سبک‌تر»، حجم نصب‌شده و RAM/CPU/latency با workload یکسان اندازه‌گیری شوند.

نسخهٔ پایدار UI از انتشار هسته جداست. هیچ فایل `.ipk` یا `.apk` نباید با تغییر نام آرشیو UI ساخته شود.

CI ساخت و آزمون آرشیوها را انجام می‌دهد. فایل‌های دانلودی پس از موفقیت آزمون‌ها به GitHub Release پیوست می‌شوند؛ CI به فضای Actions Artifact وابسته نیست.
