'use strict';
'require view';
'require poll';

var apiBase = '/cgi-bin/luci/admin/services/digitalwrt-dns-api/';
var number = new Intl.NumberFormat('en-US');

function read(kind) {
	return fetch(apiBase + kind, { credentials: 'same-origin', cache: 'no-store' }).then(function (response) {
		if (!response.ok) throw new Error('HTTP ' + response.status);
		return response.json();
	});
}

function metric(label, value, note) {
	return E('article', { class: 'dw-metric' }, [
		E('span', { class: 'dw-metric-label' }, label),
		E('strong', { class: 'dw-metric-value' }, value),
		E('span', { class: 'dw-metric-note' }, note)
	]);
}

function renderUpstreams(items) {
	return (items || []).map(function (item, index) {
		var attempts = Number(item.attempts) || 0;
		var failures = Number(item.failures) || 0;
		var trouble = item.last_error && item.last_error !== 'none';
		var state = attempts === 0 ? 'هنوز آزموده نشده' : trouble ? 'دارای خطا' : 'پاسخ‌گو';
		var tone = attempts === 0 ? 'idle' : trouble ? 'warn' : 'ok';
		return E('article', { class: 'dw-upstream' }, [
			E('div', { class: 'dw-upstream-head' }, [
				E('span', { class: 'dw-upstream-index' }, number.format(index + 1)),
				E('code', { dir: 'ltr' }, String(item.address || '—')),
				E('span', { class: 'dw-health dw-health-' + tone }, state)
			]),
			E('div', { class: 'dw-upstream-meta' }, [
				E('span', {}, 'نوع: ' + String(item.transport || '—')),
				E('span', {}, 'موفق: ' + number.format(Number(item.successes) || 0)),
				E('span', {}, 'خطا: ' + number.format(failures)),
				E('span', {}, 'آخرین خطا: ' + (item.last_error === 'none' ? 'ندارد' : String(item.last_error || '—')))
			])
		]);
	});
}

function renderQueries(items) {
	if (!items || !items.length) return [E('p', { class: 'dw-empty' }, 'هنوز گزارشی ثبت نشده است')];
	return items.slice(0, 20).map(function (item) {
		return E('div', { class: 'dw-query' }, [
			E('span', { class: 'dw-query-domain', dir: 'ltr' }, String(item.domain || '—')),
			E('span', { class: 'dw-query-client', dir: 'ltr' }, String(item.client || '—')),
			E('span', { class: 'dw-query-time' }, number.format(Math.round((Number(item.duration_us) || 0) / 1000)) + ' ms')
		]);
	});
}

function renderEvents(items) {
	if (!items || !items.length) return [E('p', { class: 'dw-empty' }, 'رویدادی ثبت نشده است')];
	return items.slice(0, 40).map(function (item) {
		var failed = item.kind === 'upstream_failed';
		var label = failed ? 'خطای بالادستی' : 'بازیابی بالادستی';
		var time = item.timestamp ? new Date(Number(item.timestamp) * 1000).toLocaleTimeString('en-GB', { hour12: false }) : '—';
		return E('div', { class: 'dw-event ' + (failed ? 'dw-event-failed' : 'dw-event-ok') }, [
			E('span', { class: 'dw-event-mark', 'aria-hidden': 'true' }),
			E('div', {}, [E('strong', {}, label), E('small', { dir: 'ltr' }, String(item.reason || 'none'))]),
			E('span', { class: 'dw-event-target' }, 'سرور ' + number.format(Number(item.upstream) || 0)),
			E('time', { dir: 'ltr' }, time)
		]);
	});
}

function setText(node, value) {
	if (node && node.textContent !== value) node.textContent = value;
}

function syncRows(container, items, keyOf, create) {
	var existing = new Map();
	Array.from(container.children).forEach(function (node) {
		if (node.dataset && node.dataset.key) existing.set(node.dataset.key, node);
	});
	var keep = new Set();
	items.forEach(function (item, index) {
		var key = keyOf(item, index);
		keep.add(key);
		var node = existing.get(key);
		if (!node) {
			node = create(item, index);
			node.dataset.key = key;
		}
		if (container.children[index] !== node) container.insertBefore(node, container.children[index] || null);
	});
	Array.from(container.children).forEach(function (node) {
		if (!keep.has(node.dataset.key)) node.remove();
	});
}

function updateUpstreams(container, items) {
	items = items || [];
	syncRows(container, items, function (item) {
		return String(item.transport || '') + '|' + String(item.address || '');
	}, function (item, index) { return renderUpstreams([item])[0]; });
	Array.prototype.forEach.call(container.children, function (node, index) {
		var item = items[index];
		var attempts = Number(item.attempts) || 0;
		var failures = Number(item.failures) || 0;
		var health = node.querySelector('.dw-health');
		var trouble = item.last_error && item.last_error !== 'none';
		var tone = attempts === 0 ? 'idle' : trouble ? 'warn' : 'ok';
		setText(node.querySelector('.dw-upstream-index'), number.format(index + 1));
		setText(node.querySelector('code'), String(item.address || '—'));
		setText(health, attempts === 0 ? 'هنوز آزموده نشده' : trouble ? 'دارای خطا' : 'پاسخ‌گو');
		health.className = 'dw-health dw-health-' + tone;
		var meta = node.querySelector('.dw-upstream-meta').children;
		setText(meta[0], 'نوع: ' + String(item.transport || '—'));
		setText(meta[1], 'موفق: ' + number.format(Number(item.successes) || 0));
		setText(meta[2], 'خطا: ' + number.format(failures));
		setText(meta[3], 'آخرین خطا: ' + (item.last_error === 'none' ? 'ندارد' : String(item.last_error || '—')));
	});
}

function updateQueries(container, items) {
	var recent = (items || []).slice(0, 20);
	if (!recent.length) {
		if (!container.querySelector('.dw-empty')) container.replaceChildren(renderQueries([])[0]);
		return;
	}
	var occurrences = Object.create(null);
	syncRows(container, recent, function (item) {
		var base = [item.timestamp, item.client, item.domain, item.qtype, item.rcode, item.duration_us].join('|');
		occurrences[base] = (occurrences[base] || 0) + 1;
		return base + '|' + occurrences[base];
	}, function (item) { return renderQueries([item])[0]; });
}

function updateEvents(container, items) {
	items = (items || []).slice(0, 40);
	if (!items.length) {
		if (!container.querySelector('.dw-empty')) container.replaceChildren(renderEvents([])[0]);
		return;
	}
	var occurrences = Object.create(null);
	syncRows(container, items, function (item) {
		var base = [item.timestamp, item.upstream, item.kind, item.reason].join('|');
		occurrences[base] = (occurrences[base] || 0) + 1;
		return base + '|' + occurrences[base];
	}, function (item) { return renderEvents([item])[0]; });
}

function updateLeaders(container, items, field) {
	items = (items || []).slice(0, 10);
	var maximum = Math.max(1, Number(items[0] && items[0].queries) || 0);
	syncRows(container, items, function (item) { return String(item[field] || ''); }, function (item) {
		return E('li', { class: 'dw-leader' }, [
			E('span', { class: 'dw-leader-name', dir: 'ltr' }, String(item[field] || '—')),
			E('strong', { class: 'dw-leader-count' }, '—'),
			E('span', { class: 'dw-leader-meter' }, E('i'))
		]);
	});
	Array.prototype.forEach.call(container.children, function (node, index) {
		var item = items[index];
		if (!item) return;
		setText(node.querySelector('.dw-leader-count'), number.format(Number(item.queries) || 0));
		node.querySelector('.dw-leader-meter i').style.width = Math.round((Number(item.queries) || 0) / maximum * 100) + '%';
	});
}

function updateBuckets(container, data, field) {
	if (!data || !data.enabled) {
		if (!container.querySelector('.dw-empty')) container.replaceChildren(E('p', { class: 'dw-empty' }, 'آمار زمانی غیرفعال است'));
		return;
	}
	var items = (data[field] || []).slice(-24);
	var maximum = Math.max.apply(null, [1].concat(items.map(function (item) { return Number(item.queries) || 0; })));
	syncRows(container, items, function (item) { return String(item.period); }, function () {
		return E('span', { class: 'dw-bucket' }, E('i'));
	});
	Array.prototype.forEach.call(container.children, function (node, index) {
		var item = items[index];
		var count = Number(item.queries) || 0;
		node.title = number.format(count) + ' درخواست';
		node.querySelector('i').style.height = Math.max(3, Math.round(count / maximum * 100)) + '%';
	});
}

function updateAnalytics(root) {
	if (root._dwAnalyticsUpdating) return root._dwAnalyticsUpdating;
	root._dwAnalyticsUpdating = Promise.allSettled([read('domains'), read('clients'), read('hourly'), read('daily')]).then(function (results) {
		if (results[0].status === 'fulfilled') updateLeaders(root.querySelector('#dw-engine-top-domains'), results[0].value.domains, 'domain');
		if (results[1].status === 'fulfilled') updateLeaders(root.querySelector('#dw-engine-top-clients'), results[1].value.clients, 'client');
		if (results[2].status === 'fulfilled') updateBuckets(root.querySelector('#dw-engine-hourly'), results[2].value, 'hourly');
		if (results[3].status === 'fulfilled') updateBuckets(root.querySelector('#dw-engine-daily'), results[3].value, 'daily');
	}).finally(function () { root._dwAnalyticsUpdating = null; });
	return root._dwAnalyticsUpdating;
}

function loadConfig(root) {
	return read('config').then(function (data) {
		root.querySelector('#dw-engine-config').value = String(data.config || '');
		setText(root.querySelector('#dw-engine-config-state'), 'پیکربندی فعال بارگذاری شد');
	}).catch(function () {
		setText(root.querySelector('#dw-engine-config-state'), 'خواندن پیکربندی ممکن نشد');
	});
}

function saveConfig(root) {
	var button = root.querySelector('#dw-engine-config-save');
	var state = root.querySelector('#dw-engine-config-state');
	var value = root.querySelector('#dw-engine-config').value;
	if (!value || value.length > 65536 || !L.env.token) {
		setText(state, 'پیکربندی یا نشست مدیریتی معتبر نیست');
		return Promise.resolve();
	}
	if (!window.confirm('هستهٔ DNS پس از اعتبارسنجی پیکربندی دوباره راه‌اندازی می‌شود. ادامه می‌دهید؟')) return Promise.resolve();
	button.disabled = true;
	setText(state, 'در حال اعتبارسنجی و اعمال…');
	return fetch(apiBase + 'config-save', {
		method: 'POST', credentials: 'same-origin', cache: 'no-store',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
		body: new URLSearchParams({ token: L.env.token, config: value }).toString()
	}).then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
		.then(function (result) {
			if (result.ok && result.data.saved) {
				setText(state, 'ذخیره شد؛ سرویس دوباره فعال است');
				return update(root);
			}
			var errors = {
				config_validation_failed: 'پیکربندی معتبر نیست؛ هیچ تغییری اعمال نشد',
				restart_failed_rolled_back: 'سرویس بالا نیامد؛ پیکربندی قبلی بازگردانده شد',
				rollback_failed: 'بازگشت خودکار ناموفق بود؛ از SSH و نسخهٔ پشتیبان استفاده کنید',
				backup_failed: 'تهیهٔ نسخهٔ بازگشت ناموفق بود',
				save_in_progress: 'ذخیرهٔ دیگری در جریان است؛ دوباره تلاش کنید',
				staging_failed: 'آماده‌سازی فایل ناموفق بود',
				config_install_failed: 'نصب فایل ناموفق بود'
			};
			setText(state, errors[result.data.error] || 'ذخیره‌سازی ناموفق بود');
		}).catch(function () { setText(state, 'ارتباط هنگام ذخیره‌سازی قطع شد؛ وضعیت سرویس را بررسی کنید'); })
		.finally(function () { button.disabled = false; });
}

function flushCache(root) {
	var button = root.querySelector('#dw-engine-cache-flush');
	var state = root.querySelector('#dw-engine-cache-state');
	if (!L.env.token) {
		setText(state, 'نشست مدیریتی معتبر نیست');
		return Promise.resolve();
	}
	if (!window.confirm('کش DNS پاک شود؟ درخواست بعدی دوباره از سرور بالادستی پاسخ می‌گیرد.')) return Promise.resolve();
	button.disabled = true;
	setText(state, 'در حال پاک‌سازی…');
	return fetch(apiBase + 'cache-flush', {
		method: 'POST', credentials: 'same-origin', cache: 'no-store',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
		body: new URLSearchParams({ token: L.env.token }).toString()
	}).then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
		.then(function (result) {
			if (result.ok && typeof result.data.cleared === 'number') {
				setText(state, number.format(result.data.cleared) + ' ورودی پاک شد');
				return update(root);
			}
			setText(state, 'پاک‌سازی ممکن نشد؛ وضعیت هسته را بررسی کنید');
		}).catch(function () { setText(state, 'ارتباط هنگام پاک‌سازی قطع شد'); })
		.finally(function () { button.disabled = false; });
}

function clearLog(root) {
	var button = root.querySelector('#dw-engine-log-clear');
	var state = root.querySelector('#dw-engine-log-state');
	if (!L.env.token) {
		setText(state, 'نشست مدیریتی معتبر نیست');
		return Promise.resolve();
	}
	if (!window.confirm('رویدادهای موقت هسته پاک شوند؟')) return Promise.resolve();
	button.disabled = true;
	setText(state, 'در حال پاک‌سازی…');
	return fetch(apiBase + 'log-clear', {
		method: 'POST', credentials: 'same-origin', cache: 'no-store',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
		body: new URLSearchParams({ token: L.env.token }).toString()
	}).then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
		.then(function (result) {
			if (result.ok && typeof result.data.cleared === 'number') {
				setText(state, number.format(result.data.cleared) + ' رویداد پاک شد');
				return update(root);
			}
			setText(state, 'پاک‌سازی رویدادها ممکن نشد');
		}).catch(function () { setText(state, 'ارتباط هنگام پاک‌سازی قطع شد'); })
		.finally(function () { button.disabled = false; });
}

function runCommand(root) {
	var button = root.querySelector('#dw-engine-command-run');
	var state = root.querySelector('#dw-engine-command-state');
	var output = root.querySelector('#dw-engine-command-output');
	var command = root.querySelector('#dw-engine-command').value;
	if (!command.trim() || command.length > 2048 || !L.env.token) {
		setText(state, 'فرمان یا نشست مدیریتی معتبر نیست');
		return Promise.resolve();
	}
	button.disabled = true;
	setText(state, 'در حال اجرا…');
	return fetch(apiBase + 'terminal', {
		method: 'POST', credentials: 'same-origin', cache: 'no-store',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
		body: new URLSearchParams({ token: L.env.token, command: command }).toString()
	}).then(function (response) { return response.json().then(function (data) { return { ok: response.ok, data: data }; }); })
		.then(function (result) {
			if (result.ok && typeof result.data.output === 'string') {
				setText(output, result.data.output || 'فرمان خروجی متنی نداشت');
				setText(state, result.data.truncated ? 'خروجی پس از 16 KiB کوتاه شد' : 'اجرا پایان یافت');
				return;
			}
			setText(state, result.data.error === 'command_in_progress' ? 'فرمان دیگری در حال اجراست' : 'اجرای فرمان ممکن نشد');
		}).catch(function () { setText(state, 'ارتباط هنگام اجرای فرمان قطع شد'); })
		.finally(function () { button.disabled = false; });
}

function update(root) {
	if (root._dwUpdating) return root._dwUpdating;
	root._dwUpdating = Promise.allSettled([read('status'), read('metrics'), read('upstreams'), read('queries'), read('log')]).then(function (results) {
		var status = results[0].status === 'fulfilled' ? results[0].value : null;
		var metrics = results[1].status === 'fulfilled' ? results[1].value : null;
		var upstreams = results[2].status === 'fulfilled' ? results[2].value : null;
		var queries = results[3].status === 'fulfilled' ? results[3].value : null;
		var events = results[4].status === 'fulfilled' ? results[4].value : null;
		var state = root.querySelector('#dw-engine-state');
		if (status) {
			setText(state, 'فعال · هستهٔ مستقل');
			state.className = 'dw-state-ok';
			setText(root.querySelector('#dw-engine-version-id'), String(status.version || '—'));
			setText(root.querySelector('#dw-engine-uptime'), number.format(Number(status.uptime_seconds) || 0));
			setText(root.querySelector('#dw-engine-upstream-count'), number.format(Number(status.upstreams) || 0) + ' سرور');
		} else {
			root._dwFailures = (root._dwFailures || 0) + 1;
			if (root._dwFailures >= 2) {
				setText(state, root._dwHealthy ? 'ارتباط موقتاً قطع است' : 'دسترسی به هسته برقرار نیست');
				state.className = 'dw-state-error';
			}
		}
		if (status) {
			root._dwHealthy = true;
			root._dwFailures = 0;
		}
		var cards = root.querySelector('#dw-engine-metrics').children;
		if (status) {
			setText(cards[0].querySelector('.dw-metric-value'), number.format(Number(status.queries) || 0));
			setText(cards[1].querySelector('.dw-metric-note'), number.format(Number(status.cache_entries) || 0) + ' ورودی فعال');
			setText(cards[3].querySelector('.dw-metric-value'), number.format(Number(status.failures) || 0));
		}
		if (metrics) {
			setText(cards[1].querySelector('.dw-metric-value'), number.format((Number(metrics.cache_hit_rate_basis_points) || 0) / 100) + '٪');
			setText(cards[2].querySelector('.dw-metric-value'), number.format(Math.round((Number(metrics.average_duration_us) || 0) / 1000)) + ' ms');
		}
		if (upstreams) updateUpstreams(root.querySelector('#dw-engine-upstreams'), upstreams.upstreams || []);
		if (events) {
			updateEvents(root.querySelector('#dw-engine-events'), events.events || []);
			setText(root.querySelector('#dw-engine-log-note'), 'ظرفیت: ' + number.format(Number(events.capacity) || 0) + ' رویداد');
		}
		if (queries) {
			root._dwQueries = queries.queries || [];
			var term = (root.querySelector('#dw-engine-query-filter').value || '').trim().toLowerCase();
			updateQueries(root.querySelector('#dw-engine-queries'), root._dwQueries.filter(function (item) {
				return !term || String(item.domain || '').toLowerCase().indexOf(term) >= 0 || String(item.client || '').toLowerCase().indexOf(term) >= 0;
			}));
			setText(root.querySelector('#dw-engine-query-note'), 'ظرفیت گزارش: ' + number.format(Number(queries.capacity) || 0) + ' درخواست');
		}
	}).finally(function () {
		root._dwUpdating = null;
	});
	return root._dwUpdating;
}

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var root = E('main', { id: 'digitalwrt-engine-view', dir: 'rtl' }, [
			E('link', { rel: 'stylesheet', href: '/luci-static/resources/view/digitalwrt/digitalwrt-engine-v130.css' }),
			E('header', { class: 'dw-hero' }, [
				E('div', {}, [E('span', { class: 'dw-eyebrow' }, 'DIGITALWRT / DNS'), E('h1', {}, 'کنترل DNS شبکه'), E('p', {}, 'نمای زندهٔ هستهٔ مستقل روی مودم X28 DU')]),
				E('div', { class: 'dw-hero-side' }, [E('span', { id: 'dw-engine-state' }, 'در حال بررسی…'), E('small', { id: 'dw-engine-version' }, [E('span', {}, 'نسخهٔ '), E('bdi', { id: 'dw-engine-version-id', dir: 'ltr' }, '—'), E('span', {}, ' · '), E('bdi', { id: 'dw-engine-uptime', dir: 'ltr' }, '—'), E('span', {}, ' ثانیه فعالیت')])])
			]),
			E('section', { id: 'dw-engine-metrics', class: 'dw-metrics', 'aria-label': 'آمار هسته' }, [
				metric('درخواست‌ها', '—', 'از آخرین راه‌اندازی'),
				metric('پاسخ از کش', '—', '— ورودی فعال'),
				metric('میانگین زمان', '—', 'پاسخ‌های تکمیل‌شده'),
				metric('خطاها', '—', 'از آخرین راه‌اندازی')
			]),
			E('div', { class: 'dw-cache-actions' }, [
				E('button', { id: 'dw-engine-cache-flush', type: 'button' }, 'پاک‌سازی کش'),
				E('span', { id: 'dw-engine-cache-state', role: 'status' }, 'کش محدود هسته')
			]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '01 / شبکه'), E('h2', {}, 'سرورهای بالادستی')]), E('span', { id: 'dw-engine-upstream-count' }, '—')]), E('div', { id: 'dw-engine-upstreams', class: 'dw-upstreams' })]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '02 / فعالیت'), E('h2', {}, 'درخواست‌های اخیر')]), E('span', { id: 'dw-engine-query-note' }, '—')]), E('input', { id: 'dw-engine-query-filter', class: 'dw-query-filter', type: 'search', placeholder: 'جست‌وجوی دامنه یا کلاینت', 'aria-label': 'جست‌وجوی دامنه یا کلاینت' }), E('div', { id: 'dw-engine-queries', class: 'dw-queries' })]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '03 / رویداد'), E('h2', {}, 'لاگ عملیاتی')]), E('span', { id: 'dw-engine-log-note' }, '—')]),
				E('p', { class: 'dw-config-help' }, 'تغییر وضعیت بالادستی‌ها در حافظهٔ محدود ثبت می‌شود؛ دامنه و IP کلاینت در این لاگ نیست.'),
				E('div', { id: 'dw-engine-events', class: 'dw-events', 'aria-live': 'polite' }, renderEvents([])),
				E('div', { class: 'dw-log-actions' }, [E('button', { id: 'dw-engine-log-clear', type: 'button' }, 'پاک‌سازی رویدادها'), E('span', { id: 'dw-engine-log-state', role: 'status' }, 'فقط در حافظهٔ هسته')])
			]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '04 / تحلیل'), E('h2', {}, 'الگوی درخواست‌ها')]), E('span', {}, 'برآورد محدود از داده‌های هسته')]), E('div', { class: 'dw-analytics' }, [
				E('div', {}, [E('h3', {}, 'دامنه‌های پرتکرار'), E('ol', { id: 'dw-engine-top-domains', class: 'dw-leaders' })]),
				E('div', {}, [E('h3', {}, 'کلاینت‌های پرتکرار'), E('ol', { id: 'dw-engine-top-clients', class: 'dw-leaders' })])
			]), E('div', { class: 'dw-analytics' }, [
				E('div', {}, [E('h3', {}, '24 ساعت اخیر'), E('div', { id: 'dw-engine-hourly', class: 'dw-buckets' })]),
				E('div', {}, [E('h3', {}, 'روزهای اخیر'), E('div', { id: 'dw-engine-daily', class: 'dw-buckets' })])
			])]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '05 / مدیریت'), E('h2', {}, 'پیکربندی هسته')]), E('span', {}, 'ذخیره با بررسی و بازگشت خودکار')]),
				E('p', { class: 'dw-config-help' }, 'دستورهای فعال هسته را ویرایش کنید. هنگام ذخیره، فایل پیش از اعمال اعتبارسنجی می‌شود و در صورت شکست راه‌اندازی به نسخهٔ قبلی بازمی‌گردد.'),
				E('textarea', { id: 'dw-engine-config', class: 'dw-config-editor', dir: 'ltr', spellcheck: 'false', 'aria-label': 'پیکربندی هستهٔ DNS' }),
				E('div', { class: 'dw-config-actions' }, [E('button', { id: 'dw-engine-config-save', type: 'button' }, 'اعتبارسنجی و ذخیره'), E('span', { id: 'dw-engine-config-state', role: 'status' }, 'در حال خواندن…')])
			]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '06 / ابزار'), E('h2', {}, 'کنسول فرمان')]), E('span', {}, 'فقط فرمان‌های کوتاه و غیرتعاملی')]),
				E('p', { class: 'dw-config-help' }, 'فرمان با دسترسی مدیر مودم اجرا می‌شود. زمان اجرا حداکثر 15 ثانیه و خروجی حداکثر 16 KiB است؛ تاریخچه ذخیره نمی‌شود.'),
				E('div', { class: 'dw-console' }, [
					E('div', { class: 'dw-console-bar' }, [E('span', { class: 'dw-console-dot' }), E('strong', {}, 'DigitalWRT DNS / shell'), E('span', { id: 'dw-engine-command-state', role: 'status' }, 'آماده')]),
					E('pre', { id: 'dw-engine-command-output', class: 'dw-console-output', dir: 'ltr', 'aria-live': 'polite' }, 'خروجی فرمان اینجا نمایش داده می‌شود'),
					E('div', { class: 'dw-console-input' }, [E('span', { 'aria-hidden': 'true' }, '$'), E('textarea', { id: 'dw-engine-command', rows: 1, maxlength: 2048, dir: 'ltr', spellcheck: 'false', 'aria-label': 'فرمان شل مودم', placeholder: 'id -un' }), E('button', { id: 'dw-engine-command-run', type: 'button' }, 'اجرا')])
				])
			]),
			E('p', { class: 'dw-footnote' }, 'این داده‌ها از API مستقل هسته و با نشست مدیریتی LuCI دریافت می‌شوند')
		]);
		update(root);
		updateAnalytics(root);
		loadConfig(root);
		root.querySelector('#dw-engine-config-save').addEventListener('click', function () { saveConfig(root); });
		root.querySelector('#dw-engine-cache-flush').addEventListener('click', function () { flushCache(root); });
		root.querySelector('#dw-engine-log-clear').addEventListener('click', function () { clearLog(root); });
		root.querySelector('#dw-engine-command-run').addEventListener('click', function () { runCommand(root); });
		root.querySelector('#dw-engine-command').addEventListener('keydown', function (event) {
			if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
				event.preventDefault();
				runCommand(root);
			}
		});
		root.querySelector('#dw-engine-query-filter').addEventListener('input', function (event) {
			var term = event.target.value.trim().toLowerCase();
			updateQueries(root.querySelector('#dw-engine-queries'), (root._dwQueries || []).filter(function (item) {
				return !term || String(item.domain || '').toLowerCase().indexOf(term) >= 0 || String(item.client || '').toLowerCase().indexOf(term) >= 0;
			}));
		});
		poll.add(function () { return update(root); }, 10);
		poll.add(function () { return updateAnalytics(root); }, 60);
		return root;
	}
});
