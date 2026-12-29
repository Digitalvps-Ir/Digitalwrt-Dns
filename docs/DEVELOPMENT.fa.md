# راهنمای توسعه

## محیط

توسعهٔ این پروژه روی Ubuntu-Dev در WSL 2 و کاربر معمولی انجام می‌شود. Node و npm باید از محیط لینوکس همان نشست قابل اجرا باشند؛ هسته به ابزارهای C و افزونه به Rust/Cargo نیاز دارد. فضای build را از فضای منبع جدا نگه دارید؛ `node_modules` و `target` روی درایو منبع commit نمی‌شوند.

## رابط کاربری

```sh
cd ui
npm ci
npm run lint
npm run typecheck
NEXT_PUBLIC_DW_LUCI_MODE=1 npm run build
```

خروجی ایستا در `ui/out/` قرار می‌گیرد. برای build روی دیسک دیگری، محتویات `ui/` را با حذف `node_modules` و `.next` به محل scratch کپی کنید، همان دستورها را آنجا اجرا کنید، سپس از ریشهٔ مخزن بسته بسازید:
این متغیر برای مسیر `/digitalwrt-dns-ui` در LuCI ضروری است؛ بسته‌ساز باید خروجی فاقد آن را رد کند.

```sh
UI_OUT=/absolute/path/to/scratch/ui/out DIST_DIR=/absolute/path/to/dist \
  VERSION=1.1.0 bash scripts/package-ui.sh
TMPDIR=/absolute/path/to/scratch bash scripts/test-ui-installer.sh \
  /absolute/path/to/dist/digitalwrt-dns-ui-1.1.0.tar.gz
```

## هسته و API

موتور تازه و مستقل در `engine/` قرار دارد و هیچ وابستگی کدی به `core/` ندارد. راه‌اندازی جانبی، آزمون‌ها و محدودیت‌های آن در [engine/README.md](../engine/README.md) ثبت شده‌اند. برای ساخت ARM64 با SDK همین مودم، از `scripts/build-independent-engine-x28.sh` استفاده کنید؛ این اسکریپت فقط باینری آزمایشی می‌سازد و سرویس فعال را تغییر نمی‌دهد.

Resolver در `core/src/`، API در `core/plugin/smartdns-ui/src/` و آزمون‌های یکپارچهٔ Rust در `core/plugin/smartdns-ui/tests/` هستند. برای تست محلی افزونه از `make test` در پوشهٔ افزونه استفاده کنید. نتیجهٔ build محلی، سازگاری binary با X28 را اثبات نمی‌کند؛ بستهٔ هدف باید با toolchain/SDK منطبق با OpenWrt هدف ساخته شود.

### ساخت آزمایشی برای X28 DU

فایل SDK رسمی `openwrt-sdk-23.05.5-armsr-armv8_gcc-12.3.0_musl.Linux-x86_64.tar.xz` را از [OpenWrt](https://downloads.openwrt.org/releases/23.05.5/targets/armsr/armv8/) بگیرید و SHA-256 آن را با `8a6008388911dfaa10789c1266c0bc7166576d898b6764da7471b4df66abc55e` تطبیق دهید. در SDK، وابستگی OpenSSL را بسازید تا `staging_dir/target-aarch64_generic_musl/usr/include/openssl/ssl.h` و کتابخانه‌های آن حاضر شوند. هدف Rust با `rustup target add aarch64-unknown-linux-musl` نصب می‌شود.

```sh
bash scripts/build-x28-binaries.sh /absolute/path/to/sdk \
  /absolute/path/to/empty-scratch /absolute/path/to/cargo-target

# ساخت افزونه با پروفایل کوچک‌سازی در همان پوشهٔ آزمایشی
DWRT_RESUME=1 DWRT_PROFILE=size bash scripts/build-x28-binaries.sh \
  /absolute/path/to/sdk /absolute/path/to/empty-scratch \
  /absolute/path/to/cargo-target
```

اسکریپت فقط ELF هسته و افزونه را در فضای آزمایشی می‌سازد و معماری و SHA-256 آن‌ها را چاپ می‌کند. پوشه‌های `target` محلی وارد scratch نمی‌شوند. این خروجی هنوز firmware یا بستهٔ تولیدیِ کامل موتور نیست؛ پیش از نصب باید وابستگی‌های ABI، backup، rollback و رفتار DNS/API روی همان X28 بررسی شوند.

اگر `qemu-user` نصب است، اسکریپت `scripts/smoke-x28-qemu.py` را با مسیر `staging_dir/target-aarch64_generic_musl/root-armsr` در SDK، فایل اجرایی هسته و فایل `.so` افزونه اجرا کنید. این آزمون اتصال هسته و افزونه، پاسخ DNS محلی، پاسخ مسیر عمومی نسخه، و رد درخواست بی‌نشست به API مدیریتی را در پورت‌های تصادفی محلی بررسی می‌کند.

برای آزمون فیزیکی بدون جایگزینی سرویس، `scripts/package-x28-probe.sh` از دو ELF یک بستهٔ `digitalwrt-dns-x28-probe` می‌سازد. این بسته فقط فایل‌ها را زیر `/usr/lib/digitalwrt-dns-x28-probe/` قرار می‌دهد؛ init script، تنظیمات و DNS فعال را تغییر نمی‌دهد. با `scripts/test-x28-probe.sh` خود بسته را باز کنید و همان فایل‌های درون آن را با QEMU بیازمایید. برای آزمون WebSocket در loopback، تونل SSH فقط به پورت آزمایشی بسازید و `scripts/test-x28-sidecar-ws.py` را اجرا کنید؛ رمز آزمایشی را در prompt وارد کنید و در فایل ننویسید. بستهٔ probe جزو انتشار تولیدی 1.1.0 نیست.

## قرارداد تغییر

- ابتدا مسیر داده و احراز هویت API را مشخص کنید؛ برای مسیر مدیریتیِ تازه، تست نشست معتبر و نامعتبر بگذارید.
- متن فارسی و چیدمان RTL را در عرض موبایل و دسکتاپ بررسی کنید؛ متن انگلیسی و مقادیر فنی لاتین باید خوانا بمانند.
- تغییرات کارایی را با فایل، RAM، CPU و latency گزارش کنید؛ مقایسه باید همان firmware، تنظیمات و بار را داشته باشد.
- تغییر در وب‌روت، package یا تنظیمات مودم به backup و آزمون rollback نیاز دارد.
- رمز، کلید، کوکی نشست و لاگ واقعی کاربران را در commit، issue، تصویر عمومی یا گزارش قرار ندهید.

ساختار جزئی کد و ریسک‌های فعلی در `docs/codebase/` ثبت شده‌اند.
