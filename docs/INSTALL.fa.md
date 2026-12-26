# نصب رابط و بازگشت

## محدوده

آرشیو UI **فقط رابط ایستای DigitalWRT DNS** را نصب می‌کند. انتشار 1.1.0 همچنین یک افزونهٔ API جدا برای ترمینال فرمان X28 DU دارد. موتور DNS، پیکربندی شبکه و firmware جایگزین نمی‌شوند. X28 DU آزموده‌شده OpenWrt ‎23.05.5 با معماری `aarch64_generic` و `opkg` دارد؛ آرشیو UI مستقل از معماری است، ولی فایل افزونه فقط برای همین هدف آزموده شده است.

## پیش‌نیاز و بررسی

1. از اتصال به **مودم درست** و امکان بازیابی آن مطمئن شوید. روی X28 آزموده‌شده نشانی مدیریت `192.168.70.1` بود.
2. خروجی تنظیمات و پوشهٔ `/usr/share/smartdns/wwwroot` را بیرون از مودم نگه دارید. نصب‌کننده یک backup روی مودم هم می‌سازد؛ آن جای backup بیرونی را نمی‌گیرد.
3. فایل `digitalwrt-dns-ui-<version>.tar.gz`، فایل `SHA256SUMS` و `scripts/install-ui-openwrt.sh` را از **همان انتشار** بگیرید. Checksum آرشیو را روی رایانه با `sha256sum -c SHA256SUMS` بررسی کنید.
4. از طریق SSH روی مودم بررسی کنید که `smartdns` و رابط قبلی وجود دارند و فضای آزاد برای یک نسخهٔ جدید و backup کافی است:

```sh
cat /etc/openwrt_release
pidof smartdns
test -f /usr/share/smartdns/wwwroot/index.html
df -k /usr/share/smartdns
```

## نصب روی OpenWrt

### افزونهٔ API ترمینال در نسخهٔ 1.1.0

فقط روی X28 DU منطبق، فایل‌های `digitalwrt-dns-x28-api-1.1.0.so` و `install-x28-terminal-plugin.sh` را از همان انتشار دریافت و SHA-256 آن‌ها را با `SHA256SUMS-X28` تطبیق دهید. فایل‌ها را به `/tmp/` مودم منتقل کنید و در نشست SSH اجرا کنید:

```sh
sh /tmp/install-x28-terminal-plugin.sh install \
  /tmp/digitalwrt-dns-x28-api-1.1.0.so <sha256-of-plugin>
```

اسکریپت از افزونه و `/etc/smartdns/custom.conf` نسخهٔ بازگشت می‌گیرد، `smartdns-ui.enable-terminal yes` را فعال می‌کند، SmartDNS را ری‌استارت می‌کند و DNS و HTTPS API را بررسی می‌کند. اگر بررسی رد شود، نسخه‌های قبلی را خودکار برمی‌گرداند. ورود به ترمینال هم نشست معتبر داشبورد و هم ورود مجدد حساب سیستم می‌خواهد. قابلیت را روی Wi-Fi باز در اختیار افراد ناشناس نگذارید.

### رابط کاربری

آرشیو و اسکریپت را به مسیر موقت مودم منتقل کنید. نمونه، با SSH تنظیم‌شده برای همان مودم:

```sh
scp digitalwrt-dns-ui-<version>.tar.gz scripts/install-ui-openwrt.sh root@192.168.70.1:/tmp/
```

از `SHA256SUMS`، مقدار ۶۴ کاراکتری روبه‌روی نام آرشیو `tar.gz` را بردارید. سپس در نشست SSH مودم اجرا کنید:

```sh
sh /tmp/install-ui-openwrt.sh install /tmp/digitalwrt-dns-ui-<version>.tar.gz <sha256-from-SHA256SUMS>
```

نصب‌کننده checksum و ساختار آرشیو را بررسی می‌کند، فایل `x28-luci-sso.html` موجود را حفظ می‌کند، وب‌روت قبلی را به `.digitalwrt-backup-*` تغییر نام می‌دهد و وب‌روت تازه را جایگزین می‌کند. **مسیر backup چاپ‌شده را یادداشت کنید.** سرویس DNS restart نمی‌شود.

برای یکدست‌کردن LuCI، سه فایل `digitalwrt-dns-luci.js`، `digitalwrt-dns-luci-sso.html` و `digitalwrt-dns-luci-menu.json` در همان انتشار هستند. پیش از نصب، از نمای فعلی LuCI، فایل ورود یکپارچه و منوی `/usr/share/luci/menu.d/luci-app-smartdns.json` پشتیبان بگیرید. منوی نمونه را فقط پس از تطبیق مسیرها و ACL با فایل همان مودم اعمال کنید. نام فایل‌های مقصد سازگار با بستهٔ نصب‌شده باقی می‌ماند؛ متن قابل‌دیدن آن‌ها DigitalWRT DNS است.

## پذیرش نصب

- `https://192.168.70.1:6080/dashboard` باید با نشست معتبر باز شود؛ نام و آمار واقعی دیده شوند.
- «گزارش درخواست‌ها»، «سرورهای بالادستی» و «دستگاه‌ها» باید از API موجود داده بگیرند.
- در LuCI، پیوند DigitalWRT DNS و ورود یکپارچهٔ موجود را جداگانه بررسی کنید.
- یک پرس‌وجوی DNS واقعی از کلاینت شبکه بگیرید و همان پاسخ مورد انتظار قبلی را تأیید کنید.
- روی گوشی، چیدمان RTL و اسکرول جدول‌ها را بررسی کنید.

اگر یکی از مسیرها خطا داشت، backup را نگه دارید و بازگردانی کنید. صرف باز شدن صفحهٔ login اثبات کارکرد API یا DNS نیست.

## بازگشت

نام واقعی backup چاپ‌شده در نصب را جایگزین کنید:

```sh
sh /tmp/install-ui-openwrt.sh rollback /usr/share/smartdns/.digitalwrt-backup-YYYYMMDD-HHMMSS-PID
```

بازگردانی، رابط جدید را در `.digitalwrt-replaced-*` نگه می‌دارد و رابط قبلی را فعال می‌کند. پس از تأیید بازگشت، پوشه‌های اضافی را با توجه به فضای مودم و backup بیرونی پاک‌سازی کنید. اگر مودم اصلاً بالا نمی‌آید، این اسکریپت ابزار بازیابی firmware یا NAND نیست.

برای بازگرداندن افزونهٔ API و تنظیماتِ بلافاصله پیش از نسخهٔ 1.1.0:

```sh
sh /tmp/install-x28-terminal-plugin.sh rollback
```

این فرمان نسخهٔ پشتیبان `smartdns_ui.so.dwrt-pre110` و `custom.conf.dwrt-pre110` را برمی‌گرداند و سلامت DNS و HTTPS را دوباره بررسی می‌کند. اگر بعد از نصب، تنظیمات دیگری تغییر کرده‌اند، پیش از بازگردانی کامل `custom.conf` آن تغییرات را جداگانه بررسی کنید.
