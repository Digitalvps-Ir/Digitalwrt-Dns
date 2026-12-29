'use strict';
'require view';
'require poll';

var apiBase = '/cgi-bin/luci/admin/services/digitalwrt-dns-api/';
var number = new Intl.NumberFormat('fa-IR');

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
		var state = attempts === 0 ? 'هنوز آزموده نشده' : failures ? 'دارای خطا' : 'پاسخ‌گو';
		var tone = attempts === 0 ? 'idle' : failures ? 'warn' : 'ok';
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

function update(root) {
	return Promise.all([read('status'), read('metrics'), read('upstreams'), read('queries')]).then(function (data) {
		var status = data[0], metrics = data[1], upstreams = data[2], queries = data[3];
		root.querySelector('#dw-engine-state').replaceChildren(E('span', { class: 'dw-state-ok' }, 'فعال · هستهٔ مستقل'));
		root.querySelector('#dw-engine-version').textContent = 'نسخهٔ ' + String(status.version || '—') + ' · ' + number.format(Number(status.uptime_seconds) || 0) + ' ثانیه فعالیت';
		root.querySelector('#dw-engine-metrics').replaceChildren(
			metric('درخواست‌ها', number.format(Number(status.queries) || 0), 'از آخرین راه‌اندازی'),
			metric('پاسخ از کش', number.format((Number(metrics.cache_hit_rate_basis_points) || 0) / 100) + '٪', number.format(Number(status.cache_entries) || 0) + ' ورودی فعال'),
			metric('میانگین زمان', number.format(Math.round((Number(metrics.average_duration_us) || 0) / 1000)) + ' ms', 'پاسخ‌های تکمیل‌شده'),
			metric('خطاها', number.format(Number(status.failures) || 0), 'از آخرین راه‌اندازی')
		);
		root.querySelector('#dw-engine-upstreams').replaceChildren.apply(root.querySelector('#dw-engine-upstreams'), renderUpstreams(upstreams.upstreams));
		root.querySelector('#dw-engine-queries').replaceChildren.apply(root.querySelector('#dw-engine-queries'), renderQueries(queries.queries));
		root.querySelector('#dw-engine-query-note').textContent = 'ظرفیت گزارش: ' + number.format(Number(queries.capacity) || 0) + ' درخواست';
		root.querySelector('#dw-engine-upstream-count').textContent = number.format(Number(status.upstreams) || 0) + ' سرور';
	}).catch(function () {
		root.querySelector('#dw-engine-state').replaceChildren(E('span', { class: 'dw-state-error' }, 'دسترسی به هسته برقرار نیست'));
	});
}

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var root = E('main', { id: 'digitalwrt-engine-view', dir: 'rtl' }, [
			E('link', { rel: 'stylesheet', href: '/luci-static/resources/view/digitalwrt/digitalwrt-engine-v120.css?build=2' }),
			E('header', { class: 'dw-hero' }, [
				E('div', {}, [E('span', { class: 'dw-eyebrow' }, 'DIGITALWRT / DNS'), E('h1', {}, 'کنترل DNS شبکه'), E('p', {}, 'نمای زندهٔ هستهٔ مستقل روی مودم X28 DU')]),
				E('div', { class: 'dw-hero-side' }, [E('span', { id: 'dw-engine-state' }, 'در حال بررسی…'), E('small', { id: 'dw-engine-version' }, '—')])
			]),
			E('section', { id: 'dw-engine-metrics', class: 'dw-metrics', 'aria-label': 'آمار هسته' }),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '01 / شبکه'), E('h2', {}, 'سرورهای بالادستی')]), E('span', { id: 'dw-engine-upstream-count' }, '—')]), E('div', { id: 'dw-engine-upstreams', class: 'dw-upstreams' })]),
			E('section', { class: 'dw-panel' }, [E('div', { class: 'dw-panel-title' }, [E('div', {}, [E('span', { class: 'dw-section-no' }, '02 / فعالیت'), E('h2', {}, 'درخواست‌های اخیر')]), E('span', { id: 'dw-engine-query-note' }, '—')]), E('div', { id: 'dw-engine-queries', class: 'dw-queries' })]),
			E('p', { class: 'dw-footnote' }, 'این داده‌ها از API مستقل هسته و با نشست مدیریتی LuCI دریافت می‌شوند')
		]);
		update(root);
		poll.add(function () { return update(root); }, 10);
		return root;
	}
});
