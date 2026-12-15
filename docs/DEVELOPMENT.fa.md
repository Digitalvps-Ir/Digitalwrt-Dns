# راهنمای توسعه

## محیط

توسعهٔ این پروژه روی Ubuntu-Dev در WSL 2 و کاربر معمولی انجام می‌شود. Node و npm باید از محیط لینوکس همان نشست قابل اجرا باشند؛ هسته به ابزارهای C و افزونه به Rust/Cargo نیاز دارد. فضای build را از فضای منبع جدا نگه دارید؛ `node_modules` و `target` روی درایو منبع commit نمی‌شوند.

## رابط کاربری

```sh
cd ui
npm ci
npm run lint
npm run typecheck
npm run build
```

خروجی ایستا در `ui/out/` قرار می‌گیرد. برای build روی دیسک دیگری، محتویات `ui/` را با حذف `node_modules` و `.next` به محل scratch کپی کنید، همان دستورها را آنجا اجرا کنید، سپس از ریشهٔ مخزن بسته بسازید:

```sh
UI_OUT=/absolute/path/to/scratch/ui/out DIST_DIR=/absolute/path/to/dist \
  VERSION=0.1.0-preview.1 bash scripts/package-ui.sh
TMPDIR=/absolute/path/to/scratch bash scripts/test-ui-installer.sh \
  /absolute/path/to/dist/digitalwrt-dns-ui-0.1.0-preview.1.tar.gz
```

## هسته و API

Resolver در `core/src/`، API در `core/plugin/smartdns-ui/src/` و آزمون‌های یکپارچهٔ Rust در `core/plugin/smartdns-ui/tests/` هستند. برای تست محلی افزونه از `make test` در پوشهٔ افزونه استفاده کنید. نتیجهٔ build محلی، سازگاری binary با X28 را اثبات نمی‌کند؛ بستهٔ هدف باید با toolchain/SDK منطبق با OpenWrt هدف ساخته شود.

## قرارداد تغییر

- ابتدا مسیر داده و احراز هویت API را مشخص کنید؛ برای مسیر مدیریتیِ تازه، تست نشست معتبر و نامعتبر بگذارید.
- متن فارسی و چیدمان RTL را در عرض موبایل و دسکتاپ بررسی کنید؛ متن انگلیسی و مقادیر فنی لاتین باید خوانا بمانند.
- تغییرات کارایی را با فایل، RAM، CPU و latency گزارش کنید؛ مقایسه باید همان firmware، تنظیمات و بار را داشته باشد.
- تغییر در وب‌روت، package یا تنظیمات مودم به backup و آزمون rollback نیاز دارد.
- رمز، کلید، کوکی نشست و لاگ واقعی کاربران را در commit، issue، تصویر عمومی یا گزارش قرار ندهید.

ساختار جزئی کد و ریسک‌های فعلی در `docs/codebase/` ثبت شده‌اند.
