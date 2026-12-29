# فهرست قابلیت‌ها و برابری DigitalWRT DNS

مبنای شمارش: سورس SmartDNS ثبت‌شده در `UPSTREAM.md`، فرم LuCI همان سورس و
مسیرهای افزونهٔ وب آن. [فهرست کامل و قابل پردازش](data/smartdns-inventory.json)
نام، بخش، مسیر فایل و شمارهٔ خط تک‌تک **114 دستور هسته، 145 فیلد LuCI و 34
مسیر API** را دارد. `scripts/smartdns_inventory.py` آن را از سورس بازتولید
می‌کند. هستهٔ مستقل در rc14 دارای 26 دستور پیکربندی است؛ یکسان‌نبودن نام‌ها
به‌تنهایی به معنای نبود یا وجود یک رفتار نیست. بررسی شاخهٔ اصلی SmartDNS در
زمان این ممیزی نشان داد همان 114 نام دستور
هنوز وجود دارند؛ در API رسمی، مسیر Prometheus جای مسیر اطلاعات اختصاصی مخزن
ما را گرفته است. تغییرات آیندهٔ بالادست خودکار وارد این فهرست نمی‌شوند.

این اعداد «تعداد قابلیت» نیستند: برخی نام‌ها مترادف‌اند، بعضی فیلدها فقط
نمایش یا بارگذاری فایل‌اند، و یک قابلیت می‌تواند چندین دستور داشته باشد.
پذیرش هر مورد به آزمون رفتار، مهاجرت تنظیمات و سنجش منابع روی X28 نیاز دارد.

## فهرست کامل بخش‌های LuCI قدیمی

| بخش | زیرصفحه | کلیدهای موجود در سورس |
| --- | --- | --- |
| تنظیمات | عمومی | `enabled`, `server_name`, `port`, `auto_set_dnsmasq` |
| تنظیمات | پیشرفته | `speed_check_mode`, `response_mode`, `tcp_server`, `tls_server`, `tls_server_port`, `doh_server`, `ddr`, `doh_server_port`, `bind_cert`, `bind_cert_key`, `bind_cert_key_pass`, `ipv6_server`, `bind_device`, `bind_device_name`, `dualstack_ip_selection`, `prefetch_domain`, `serve_expired`, `cache_size`, `cache_persist`, `resolve_local_hostnames`, `mdns_lookup`, `force_aaaa_soa`, `force_https_soa`, `ipset_name`, `ipset_no_speed`, `nftset_name`, `nftset_no_speed`, `rr_ttl`, `rr_ttl_min`, `rr_ttl_max`, `rr_ttl_reply_max`, `server_flags`, `conf_files`, `hosts_files` |
| تنظیمات | سرور دوم | `seconddns_enabled`, `seconddns_port`, `seconddns_tcp_server`, `seconddns_server_group`, `seconddns_no_speed_check`, `seconddns_no_rule_addr`, `seconddns_no_rule_nameserver`, `seconddns_no_rule_ipset`, `seconddns_no_rule_soa`, `seconddns_no_dualstack_selection`, `seconddns_no_cache`, `seconddns_force_aaaa_soa`, `seconddns_force_https_soa`, `seconddns_no_ip_alias`, `seconddns_ipset_name`, `seconddns_nftset_name`, `seconddns_server_flags` |
| تنظیمات | DNS64 | `dns64` |
| تنظیمات | فایل و دانلود | `enable_auto_update`, `auto_update_week_time`, `auto_update_day_time`, `upload_conf_file`, `upload_list_file`, `upload_other_file`, `_update`, `__files__`؛ در جدول فایل‌ها: `name`, `url`, `type`, `desc` |
| تنظیمات | پروکسی | `proxy_server` |
| تنظیمات | سفارشی و لاگ | `custom_conf`, `coredump`, `log_level`, `log_output_mode`, `log_size`, `log_num`, `log_file`, `enable_audit_log`, `audit_log_output_mode`, `audit_log_size`, `audit_log_num`, `audit_log_file` |
| بالادستی‌ها | عمومی و پیشرفته | `enabled`, `name`, `ip`, `port`, `type`, `server_group`, `exclude_default_group`, `blacklist_ip`, `tls_host_verify`, `no_check_certificate`, `host_name`, `http_host`, `spki_pin`, `set_mark`, `use_proxy`, `addition_arg` |
| قوانین کلاینت | پایه، پیشرفته و مسدودسازی | `enabled`, `client_addr`, `client_addr_file`, `server_group`, `speed_check_mode`, `dualstack_ip_selection`, `force_aaaa_soa`, `force_https_soa`, `ipset_name`, `nftset_name`, `conf_files`, `block_domain_set_file` |
| قوانین دامنه | هدایت، مسدودسازی، فهرست و نشانی | `server_group`, `speed_check_mode`, `dualstack_ip_selection`, `force_aaaa_soa`, `ipset_name`, `nftset_name`, `addition_flag`, `forwarding_domain_set_file`, `domain_forwarding_list`, `block_domain_set_file`, `domain_block_list`, `__domain-rule-list__`, `enabled`, `name`, `domain_list_file`, `block_domain_type`, `address_conf` |
| قوانین IP | فهرست و بلاک | `__ip-rule-list__`, `enabled`, `name`, `ip_set_file`, `ip_addr`, `whitelist_ip`, `blacklist_ip`, `ignore_ip`, `bogus_nxdomain`, `ip_alias`, `addition_flag`, `blackip_ip_conf` |

صفحات وب قبلی شامل داشبورد، گزارش درخواست، بالادستی‌ها، کلاینت‌ها، تنظیمات،
لاگ، ترمینال و ورود بودند. فهرست دقیق 34 مسیر و روش HTTP در JSON آمده است؛
از جمله مدیریت کش، دامنه و کلاینت، تنظیمات، وضعیت، آمار، لاگ و ترمینال.

در رابط `v1.2.0-rc12` برای هر 26 دستور فعلی هسته، فرم ساختاریافته و نمای فایل کامل وجود دارد. این فرم مقدارها را از فایل فعال `/etc/digitalwrt-dns/engine.conf` می‌خواند و از همان مسیر اعتبارسنجی/بازگشت LuCI استفاده می‌کند. این کار به معنی انتقال 145 فیلد قدیمی نیست؛ گزینه‌هایی که هستهٔ مستقل نمی‌فهمد در فرم قابل ذخیره نیستند. نسخهٔ پیش از تغییر نیز روی مودم برای بازگشت نگه داشته شده است.

## وضعیت عملی هستهٔ مستقل روی X28 DU

| حوزه | وضعیت | شواهد و فاصلهٔ باقی‌مانده |
| --- | --- | --- |
| UDP/TCP، چند نشانی، DNS از راه dnsmasq | موفق در محدودهٔ آزمون | پورت 6053 و dnsmasq:53 فعال؛ A، AAAA، TCP و NXDOMAIN آزموده شدند. DoT/DoH به‌عنوان **سرور ورودی** هنوز نیست. |
| بالادستی‌های UDP، TCP، DoT و DoH | بخشی موفق | TCP مستقل روی X28 در پورت آزمایشی پاسخ داد؛ DoT/DoH در آزمون TLS محلی گذشتند. DoQ، DoH3، گروه‌ها، bootstrap و تنظیمات اختصاصی هر سرور کامل نیستند. |
| پروکسی SOCKS5/HTTP | بخشی موفق | تونل بدون احراز هویت برای TCP، DoT و DoH در آزمون محلی گذشت. پیکربندیِ دارای UDP و پروکسی با هم رد می‌شود تا خروج مستقیم رخ ندهد. پروکسی UDP، احراز هویت، تنظیمات هر بالادستی و پذیرش روی X28 باقی‌اند. |
| انتخاب سریع‌ترین IP و دوپشته | باقی‌مانده | شاخهٔ قدیمی روی X28 گزینهٔ dual-stack را فعال داشت؛ هستهٔ مستقل هنوز آزمون سرعت IP و گزینش A/AAAA ندارد. |
| کش، TTL و پاسخ منقضی | بخشی موفق | کش محدود، کف TTL و stale فعال‌اند. فایل کش و تازه‌سازی دوره‌ای اختیاری پیاده شده‌اند ولی روی پیکربندی فعال با برابری کامل آزموده نشده‌اند. |
| قوانین دامنه، نشانی محلی و مسدودسازی | بخشی موفق | قوانین سادهٔ exact/suffix، address و block وجود دارند؛ domain-set، هدایت گروهی، CNAME/SRV/TXT/HTTPS و فایل‌های کامل باقی‌اند. |
| قوانین کلاینت و کنترل والدین | باقی‌مانده | dnsmasq به هسته از `127.0.0.1` می‌فرستد؛ انتساب کلاینت و قانون IP/MAC به مسیر معتبر نیاز دارد. |
| قوانین IP، ipset/nftset و ECS | باقی‌مانده | در هستهٔ مستقل موجود نیستند. |
| DNS64، mDNS، PTR و DHCP/hosts | بخشی/باقی‌مانده | نام‌های محلی فعلاً به dnsmasq سپرده شده‌اند؛ سایر رفتارها هم‌ارز نیستند. |
| آمار، تاریخچه، داشبورد و کش | بخشی موفق | 9 مسیر داده و پاک‌سازی کش با POST، 12 تست هسته و آزمون زندهٔ LuCI وجود دارد؛ API کامل CRUD، گزارش و خروجی Prometheus نیست. |
| پیکربندی و احراز هویت | بخشی موفق | خواندن و ذخیرهٔ فایل با نشست LuCI، CSRF، اعتبارسنجی و بازگشت آزموده شد؛ فرم‌های تفکیک‌شده و احراز هویت مستقل API کامل نیستند. |
| لاگ عملیاتی، audit و ترمینال | بخشی موفق | رویدادهای خرابی/بازیابی بالادستی با سقف حافظه و پاک‌سازی دستی ثبت می‌شوند. کنسول فرمان غیرتعاملی با نشست LuCI، CSRF و سقف زمان/خروجی روی X28 آزموده شد. PTY تعاملی، لاگ ماندگار/جریانی و audit درخواست‌ها هنوز نیستند. |
| پروفایل منابع و پایداری | نامشخص | نمونهٔ کوتاه RAM جای آزمون بار هم‌ارز، چندروزه و بوت واقعی را نمی‌گیرد. |

## قابلیت‌های افزودهٔ هدف‌گذاری‌شده

این موارد در SmartDNS مبنای مقایسهٔ بالا نیستند و هنوز به‌عنوان قابلیت تحویل‌شده
علامت نمی‌خورند:

| قابلیت | رفتار مورد انتظار | معیار پذیرش |
| --- | --- | --- |
| پیش‌نمایش قانون | نشان‌دادن مسیر بالادستی، پاسخ و دلیل انتخاب برای یک دامنه و کلاینت، پیش از ذخیره | نتیجه با درخواست واقعی همان قانون یکسان باشد و آزمایش هیچ تغییری در پیکربندی ندهد |
| اعمال با بازگشت خودکار | اعتبارسنجی پیکربندی تازه، ذخیرهٔ اتمی و برگشت به نسخهٔ سالم هنگام شکست DNS | خطای عمدی در تنظیمات، DNS فعال و فایل قبلی را حفظ کند |
| بودجهٔ صریح منابع | سقف قابل تنظیم برای کش، تاریخچه، صف کار و فایل‌های ماندگار | در بار ثابت، RSS و فضای دیسک از سقف تعریف‌شده فراتر نروند |
| تشخیص مسیر هر بالادستی | زمان‌سنجی و علت خطای جداگانه برای UDP، TCP، DoT، DoH و پروکسی | خطای گواهی، timeout و قطع پروکسی در پنل تفکیک شوند |
| نگهداری خصوصی تاریخچه | خاموشی پیش‌فرض ثبت نام دامنه، مدت نگهداری محدود و پاک‌سازی قابل آزمون | پس از پاک‌سازی، داده در API و فایل ماندگار دیده نشود |

برای ادعای «سریع‌تر و سبک‌تر»، دو هسته باید روی همین سخت‌افزار، با تنظیمات و
بالادستی یکسان، مجموعهٔ درخواست یکسان و پنجرهٔ زمانی یکسان اجرا شوند. معیارها:
نرخ پاسخ درست، median/p95/p99 تأخیر، RSS و peak RAM، CPU، حجم فایل و تعداد
نوشتن روی فلش. تا آن آزمون، مزیت مصرف منابع یک **هدف** است.

## معیار پذیرش نسخهٔ پایدار

برای هر سطر باید پیاده‌سازی، آزمون پروتکل و امنیت، آزمون LuCI در گوشی و دسکتاپ،
مهاجرت تنظیمات فعال، سنجش median/p95 و RAM/CPU/flash در بار هم‌ارز و مسیر
بازگشت واقعی ثبت شود. قابلیت اضافهٔ جدید هم باید کاربرد مشخص و بودجهٔ منابع
داشته باشد. هیچ علامت «موفق» در جدول، برابری کل SmartDNS یا برتری سرعت را ثابت
نمی‌کند.
