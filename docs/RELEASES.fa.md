# بسته‌ها و شیوهٔ انتشار

## نسخهٔ فعلی X28 DU

نسخهٔ پایدار v1.2.3 برای X28 DU با OpenWrt 23.05.5 شامل هستهٔ 0.1.4، رکوردهای محلی TXT و SRV در LuCI، بستهٔ بازگشت 0.1.3 و دادهٔ خام آزمون کش سرد است. [دانلود از GitHub](https://github.com/Digitalvps-Ir/Digitalwrt-Dns/releases/tag/v1.2.3)

پیش از نصب، [راهنمای جاری](INSTALL.fa.md)، [یادداشت آزمون X28](releases/v1.2.3-x28-du.md) و فایل SHA256SUMS را بررسی کنید. [ساخت پشتیبانی بومی nftables](X28-NFTABLES.md) وابسته به کرنل و ابزار ساخت مطابق با DU است.

جدول پایین، خروجی‌های تاریخی و وضعیت آن‌ها را نیز ثبت می‌کند.

## ماتریس خروجی

| فایل | محتوا | دستگاه/کاربرد | وضعیت |
|---|---|---|---|
| `digitalwrt-dns-ui-<version>.tar.gz` | رابط ایستا | نصب روی OpenWrt دارای API و وب‌روت سازگار | نسخهٔ 1.1.0 روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-ui-<version>.zip` | همان رابط ایستا | بازبینی در Windows/Linux و استخراج دستی | ساخته و محلی آزموده شده |
| `install-ui-openwrt.sh` | نصب/بازگشت رابط | OpenWrt دارای API و وب‌روت سازگار | نصب زنده و بازگشت روی fixture آزموده شد |
| `digitalwrt-dns-luci.js` | نمای LuCI | جایگزینی پس از پشتیبان‌گیری در مسیر نمای فعلی | روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-luci-sso.html` | ورود یکپارچهٔ LuCI | جایگزینی پس از پشتیبان‌گیری در وب‌روت | روی X28 DU نصب و بررسی شد |
| `digitalwrt-dns-luci-menu.json` | عنوان منوی LuCI | فقط پس از تطبیق مسیرها و ACL با فایل دستگاه | روی X28 DU نصب و بررسی شد |
| `SHA256SUMS` | digest آرشیوها | تأیید دانلود | ساخته شده |
| `digitalwrt-dns-x28-api-1.1.0.so` | افزونهٔ API و ترمینال | X28 DU، OpenWrt 23.05.5، `aarch64_generic` | با هستهٔ نصب‌شده روی همان مودم آزموده و نصب شد |
| `install-x28-terminal-plugin.sh` | نصب/بازگشت افزونه | همان X28 DU | نصب زنده و بررسی DNS/API گذشت؛ فایل‌های بازگشت تطبیق داده شدند، بازگشت واقعی روی سرویس تولید اجرا نشد |
| `SHA256SUMS-X28` | digest افزونه و نصب‌کننده | تأیید دانلود | ساخته شده |
| Source archive | منبع همین tag | توسعه‌دهنده | GitHub از tag می‌سازد |
| `digitalwrt-dns-engine_0.1.0-rc12_aarch64_generic.ipk` | هستهٔ مستقل با اعتبارسنجی تنظیمات | همان X28 DU آزموده‌شده | نصب و DNS زنده بررسی شد؛ نصب عمومی مدل‌های دیگر تأیید نشده |
| `digitalwrt-dns-engine_0.1.0-rc14_aarch64_generic.ipk` | هستهٔ مستقل با رویدادهای حافظه‌ای | همان X28 DU آزموده‌شده | نصب و DNS/API رویداد زنده در گذشته بررسی شد |
| `digitalwrt-dns-engine_0.1.0-rc16_aarch64_generic.ipk` | هستهٔ مستقل با hosts و CNAME محدود | همان X28 DU آزموده‌شده | تاریخی؛ DNS پورت 53 و قواعد جدید روی پورت جانبی بررسی شدند |
| `digitalwrt-dns-engine_0.1.0-rc8_aarch64_generic.ipk` | هستهٔ مستقل با سرویس جانبی خاموش | X28 DU و فقط آزمون loopback | شمارنده‌های ساعتی/روزانه، نصب، بازگشت واقعی به `rc7` و ارتقای دوباره آزموده شد؛ انتشار تولیدی نیست |
| `digitalwrt-dns_*.ipk` | موتور DNS کامل و افزونه برای OpenWrt مبتنی بر opkg | X28 با `aarch64_generic` | **هنوز به‌عنوان بستهٔ تولیدی ساخته و تأیید نشده** |
| `digitalwrt-dns_*.apk` | بستهٔ OpenWrt مبتنی بر apk | هدف‌های سازگار جدید | **هنوز ساخته و تأیید نشده** |
| Firmware image | سیستم‌عامل کامل | دستگاه مشخص | **در این پروژه موجود نیست** |

OpenWrt ‎25.12 از `apk` استفاده می‌کند و دستورهای بستهٔ آن با `opkg` فرق دارند؛ X28 آزموده‌شده OpenWrt ‎23.05.5 و `opkg` دارد. بنابراین پسوند بسته، معماری و ABI باید از **خود firmware هدف** تعیین شوند. [اعلام رسمی OpenWrt دربارهٔ تغییر مدیر بسته](https://lists.openwrt.org/pipermail/openwrt-announce/2026-March/000081.html)

## ساخت آرشیوهای UI

بعد از `npm ci` و `NEXT_PUBLIC_DW_LUCI_MODE=1 npm run build` در `ui/`:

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
