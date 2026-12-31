'use strict';
'require view';

return view.extend({
	load: function () { return Promise.resolve(); },
	render: function () {
		var tabs = [
			{ key: 'dashboard', title: 'داشبورد' },
			{ key: 'management', title: 'مدیریت DNS', path: 'settings' },
			{ key: 'query-log', title: 'درخواست‌ها' },
			{ key: 'upstream-servers', title: 'بالادستی‌ها' },
			{ key: 'clients', title: 'دستگاه‌ها' },
			{ key: 'log', title: 'لاگ' },
			{ key: 'term', title: 'ترمینال' }
		];
		var segment = window.location.pathname.split('/').filter(Boolean).pop();
		var tab = segment === 'settings' || tabs.some(function (item) { return !item.path && item.key === segment; }) ? segment : 'dashboard';
		var scriptname = L.env.scriptname || '/cgi-bin/luci';
		var tabmenu = E('nav', { id: 'digitalwrt-dns-nav', 'aria-label': 'DigitalWRT DNS' });
		var currentTitle = E('strong');
		var toggle = E('button', {
			type: 'button',
			class: 'dwd-luci-toggle',
			'aria-expanded': 'false',
			'aria-controls': 'dwd-luci-links'
		}, [
			E('span', { class: 'dwd-luci-mark', 'aria-hidden': 'true' }),
			E('span', { class: 'dwd-luci-current' }, [E('small', {}, 'بخش‌های DNS'), currentTitle]),
			E('span', { class: 'dwd-luci-chevron', 'aria-hidden': 'true' })
		]);
		function showLinks(open) {
			toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
		}
		toggle.addEventListener('click', function () {
			showLinks(toggle.getAttribute('aria-expanded') === 'false');
		});
		tabmenu.addEventListener('keydown', function (event) {
			if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
				event.stopPropagation();
				showLinks(false);
				toggle.focus();
			}
		});
		var unsaved = false;
		function warnBeforeLeaving(event) {
			event.preventDefault();
			event.returnValue = '';
		}
		function setUnsaved(dirty) {
			unsaved = dirty;
			if (dirty) window.addEventListener('beforeunload', warnBeforeLeaving);
			else window.removeEventListener('beforeunload', warnBeforeLeaving);
		}
		document.addEventListener('click', function (event) {
			if (!tabmenu.contains(event.target)) showLinks(false);
		});
		function managementSelected() {
			return tab === 'dashboard' && window.location.hash === '#dns-management';
		}
		function showManagement() {
			if (!managementSelected() || !frame.contentDocument) return;
			var target = frame.contentDocument.getElementById('dns-management');
			if (target) target.scrollIntoView({ block: 'start' });
		}
		function updateActive() {
			var selected = tab === 'settings' || managementSelected() ? 'management' : tab;
			currentTitle.textContent = tabs.find(function (item) { return item.key === selected; }).title;
			tabmenu.querySelectorAll('[data-dw-tab]').forEach(function (link) {
				var active = link.dataset.dwTab === selected;
				link.parentElement.classList.toggle('active', active);
				if (active) link.setAttribute('aria-current', 'page');
				else link.removeAttribute('aria-current');
			});
		}
		var list = E('ul', { id: 'dwd-luci-links', class: 'dwd-luci-links', role: 'list' }, tabs.map(function (item) {
			return E('li', { class: 'tabmenu-item-' + item.key }, [
				E('a', {
					href: scriptname + '/admin/services/digitalwrt-dns/' + (item.path || item.key),
					'data-dw-tab': item.key
				}, item.title)
			]);
		}));
		tabmenu.replaceChildren(toggle, list);
		updateActive();
		list.addEventListener('click', function (event) {
			var link = event.target.closest('[data-dw-tab]');
			if (!link) return;
			if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0 && unsaved) {
				if (link.href === window.location.href || !window.confirm('پیش‌نویس ذخیره نشده است. از این صفحه خارج می‌شوید؟')) {
					event.preventDefault();
					return;
				}
				setUnsaved(false);
			}
			showLinks(false);
		});
		window.addEventListener('hashchange', function () { updateActive(); showManagement(); });
		var heightKey = 'digitalwrt-frame-height:' + tab;
		var initialHeight = 640;
		try {
			var saved = JSON.parse(window.sessionStorage.getItem(heightKey));
			if (saved && Math.abs(saved.width - window.innerWidth) <= 24 &&
				Number.isFinite(saved.height) && saved.height >= 260 && saved.height <= 20000)
				initialHeight = saved.height;
		} catch (_) { /* The frame still works when storage is unavailable. */ }
		var frame = E('iframe', {
			id: 'digitalwrt-shell-frame',
			style: 'display:block;width:100%;height:' + initialHeight + 'px;border:0',
			// The HTML route is stable while Next.js assets are content hashed.
			// Bump this with each deployed UI build so the iframe cannot reuse stale HTML.
			src: '/digitalwrt-dns-ui/engine/' + (tab === 'dashboard' ? '' : tab + '/') + '?v=1.3.2',
			title: 'DigitalWRT DNS',
			referrerpolicy: 'same-origin'
		});
		var root = E('main', { id: 'digitalwrt-shell' }, [
			E('link', { rel: 'stylesheet', href: '/luci-static/resources/view/digitalwrt/digitalwrt-shell-v132.css' }),
			tabmenu,
			frame
		]);
		function sendToken() {
			if (frame.contentWindow && L.env.token)
				frame.contentWindow.postMessage({ kind: 'digitalwrt-token', token: L.env.token }, window.location.origin);
		}
		function sendAppearance() {
			if (!frame.contentWindow) return;
			var background = getComputedStyle(document.body).backgroundColor;
			var channels = background.match(/[\d.]+/g) || [];
			var brightness = channels.length >= 3 && !(background.startsWith('rgba') && Number(channels[3]) === 0) ? Number(channels[0]) * .2126 + Number(channels[1]) * .7152 + Number(channels[2]) * .0722 : 255;
			frame.contentWindow.postMessage({ kind: 'digitalwrt-appearance', mode: brightness < 128 ? 'dark' : 'light' }, window.location.origin);
		}
		var initialManagementScroll = managementSelected();
		var currentHeight = initialHeight;
		function onMessage(event) {
			if (event.origin !== window.location.origin || event.source !== frame.contentWindow || !event.data) return;
			if (event.data.kind === 'digitalwrt-ready') {
				sendToken();
				sendAppearance();
			} else if (event.data.kind === 'digitalwrt-draft-state' && typeof event.data.dirty === 'boolean') {
				setUnsaved(event.data.dirty);
			} else if (event.data.kind === 'digitalwrt-height') {
				var height = Number(event.data.height);
				if (!Number.isFinite(height) || height < 260 || height > 20000) return;
				if (Math.abs(currentHeight - height) > 3) {
					currentHeight = Math.ceil(height);
					frame.style.height = currentHeight + 'px';
				}
				try {
					window.sessionStorage.setItem(heightKey, JSON.stringify({ width: window.innerWidth, height: currentHeight }));
				} catch (_) { /* Storage is optional. */ }
				if (initialManagementScroll) {
					initialManagementScroll = false;
					showManagement();
				}
			}
		}
		frame.addEventListener('load', function () {
			sendToken();
			sendAppearance();
			if (frame.contentDocument) frame.contentDocument.addEventListener('click', function () { showLinks(false); });
		});
		window.addEventListener('message', onMessage);
		new MutationObserver(sendAppearance).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
		var appearance = document.getElementById('cb-appearance');
		if (appearance) appearance.addEventListener('click', function () { window.setTimeout(sendAppearance, 120); });
		if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sendAppearance);
		return root;
	}
});
